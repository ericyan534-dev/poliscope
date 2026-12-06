// HTTP surface: the streamed question endpoint, bill endpoints for the bill page, status and health.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AskEvent, BillDetail, OrgProfile, StatusReport } from '../shared/types.ts';
import type { Corpus } from './corpus/db.ts';
import type { Embedder } from './corpus/embed.ts';
import { congressIn } from './corpus/resolve.ts';
import { hybridSearch } from './corpus/search.ts';
import { buildGraph, runGraph } from './graph/graph.ts';
import { parseBillId } from './lib/bills.ts';
import { UpstreamError } from './lib/http.ts';
import type { TextModel } from './llm/gemini.ts';
import { AnswerCache, clientAddress, DailyBudget, edgeGuard, LIMITS, RateLimiter } from './safety.ts';
import { freshen } from './sources/congress.ts';
import { fetchBill } from './sources/govinfo.ts';
import { influenceReport } from './tools/influenceLookup.ts';
import { compareVersions, sectionDiff, versionsReport } from './tools/policyDna.ts';
import { memberProfile } from './tools/memberProfile.ts';
import { decisiveVotes } from './sources/votes.ts';
import { rulesForLaw } from './sources/fedreg.ts';
import { districtFor } from './sources/census.ts';
import { contributionsFor, contributionYears, orgProfile, searchClients, summariseOrg } from './sources/lda.ts';

export interface AppConfig {
  corpus: Corpus;
  embedder: Embedder | null;
  model: TextModel | null;
  modelId: string;
  edgeSecret?: string;
  killSwitch: boolean;
  dailyBudget: number;
  askPer10Min: number;
  askPerDay: number;
  keys: { congress: string; fec: string; lda?: string };
  webDir?: string;
  version: string;
  log?: (line: Record<string, unknown>) => void;
}

const AskBody = z.object({
  question: z.string().trim().min(2).max(LIMITS.questionChars),
  context: z
    .object({
      billId: z.string().max(24).optional(),
      history: z
        .array(z.object({ q: z.string().max(LIMITS.historyChars), a: z.string().max(LIMITS.historyChars * 2) }))
        .max(LIMITS.historyItems)
        .optional(),
    })
    .optional(),
});

function fail(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } });
}

export function createApp(cfg: AppConfig) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  const budget = new DailyBudget(cfg.dailyBudget);
  const graph = buildGraph({
    corpus: cfg.corpus,
    embedder: cfg.embedder,
    model: cfg.model,
    budget,
    keys: cfg.keys,
    maxOutputTokens: 600,
  });
  const askLimiter = new RateLimiter([
    { ms: 10 * 60_000, max: cfg.askPer10Min },
    { ms: 24 * 3600_000, max: cfg.askPerDay },
  ]);
  const readLimiter = new RateLimiter([{ ms: 10 * 60_000, max: 240 }]);
  const cache = new AnswerCache();
  const log = cfg.log ?? ((line) => process.stdout.write(`${JSON.stringify(line)}\n`));

  // Request log: id, method, path, status, duration. Never the question, the query string or a body.
  app.use((req, res, next) => {
    const id = randomUUID().slice(0, 8);
    const start = Date.now();
    res.setHeader('x-request-id', id);
    res.on('finish', () =>
      log({ t: new Date().toISOString(), id, m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - start }),
    );
    next();
  });
  app.use((_req, res, next) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/status', (_req, res) => {
    const report: StatusReport = {
      name: 'PoliScope',
      version: cfg.version,
      ok: cfg.corpus.count() > 0 && !cfg.killSwitch,
      corpus: {
        bills: cfg.corpus.count(),
        congresses: cfg.corpus.congresses(),
        byCongress: cfg.corpus.countsByCongress(),
        builtAt: cfg.corpus.meta('built_at'),
        members: cfg.corpus.memberCount(),
        fecCycles: cfg.corpus.fecCycles(),
      },
    };
    res.json(report);
  });

  app.use(edgeGuard(cfg.edgeSecret));
  app.use(express.json({ limit: '8kb' }));

  app.use('/api', (req, res, next) => {
    if (cfg.killSwitch) {
      fail(res, 503, 'off', 'PoliScope is paused right now. The featured examples on the home page still work.');
      return;
    }
    if (req.method === 'GET') {
      const wait = readLimiter.check(clientAddress(req, Boolean(cfg.edgeSecret)));
      if (wait > 0) {
        res.setHeader('retry-after', String(wait));
        fail(res, 429, 'rate_limited', `Too many requests from your address. Try again in ${Math.ceil(wait / 60)} minutes.`);
        return;
      }
    }
    next();
  });

  app.post('/api/ask', async (req, res) => {
    const parsed = AskBody.safeParse(req.body);
    if (!parsed.success) {
      fail(res, 400, 'bad_input', `Questions can be up to ${LIMITS.questionChars} characters.`);
      return;
    }
    const { question } = parsed.data;
    const context = parsed.data.context ?? {};
    if (context.billId && !parseBillId(context.billId)) {
      fail(res, 400, 'bad_input', 'That bill id is not one PoliScope recognises.');
      return;
    }
    const wait = askLimiter.check(clientAddress(req, Boolean(cfg.edgeSecret)));
    if (wait > 0) {
      res.setHeader('retry-after', String(wait));
      const minutes = Math.ceil(wait / 60);
      fail(
        res,
        429,
        'rate_limited',
        minutes > 60
          ? `You have asked today’s share of questions for this demo. Try again in ${Math.ceil(minutes / 60)} hours, or open a featured example.`
          : `You have asked ${cfg.askPer10Min} questions in ten minutes, the most this demo allows. Try again in ${minutes} minutes, or open a featured example.`,
      );
      return;
    }

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });
    const send = (e: AskEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const controller = new AbortController();
    res.on('close', () => controller.abort());

    const firstQuestion = !context.history || context.history.length === 0;
    const key = AnswerCache.key(question, context.billId);
    const cached = firstQuestion ? cache.get(key) : null;
    if (cached) {
      for (const e of cached) send(e);
      res.end();
      return;
    }
    const events: AskEvent[] = [];
    try {
      for await (const e of runGraph(graph, question, context, controller.signal)) {
        events.push(e);
        send(e);
      }
      const answer = events.find((e) => e.type === 'answer');
      if (firstQuestion && answer && answer.type === 'answer' && answer.mode === 'model') cache.set(key, events);
    } catch (err) {
      if (!controller.signal.aborted) {
        log({ t: new Date().toISOString(), error: err instanceof Error ? err.name : 'unknown' });
        send({ type: 'error', code: 'internal', message: 'Something went wrong while answering. Please try again.' });
      }
    }
    res.end();
  });

  app.get('/api/search', async (req, res, next) => {
    try {
      const q = String(req.query.q ?? '').slice(0, LIMITS.questionChars);
      if (q.trim().length < 2) {
        fail(res, 400, 'bad_input', 'Type at least two characters to search.');
        return;
      }
      const hits = await hybridSearch(cfg.corpus, cfg.embedder, q, { congress: congressIn(q), limit: 10 });
      res.json({ hits: hits.map((h) => ({ ...h.bill, why: h.why })) });
    } catch (err) {
      next(err);
    }
  });

  const withBill =
    (handler: (req: Request, res: Response, bill: Awaited<ReturnType<typeof fetchBill>>) => Promise<void>) =>
    async (req: Request, res: Response, next: NextFunction) => {
      const key = parseBillId(String(req.params.id));
      if (!key) {
        fail(res, 404, 'not_found', 'That bill id is not one PoliScope recognises.');
        return;
      }
      try {
        let bill = await fetchBill(key);
        if (bill.congress >= 119) bill = await freshen(bill, cfg.keys.congress);
        await handler(req, res, bill);
      } catch (err) {
        next(err);
      }
    };

  // Statuses for the bills a visitor follows: the index for past Congresses, Congress.gov's latest action for the current one.
  app.get('/api/bills/status', async (req, res, next) => {
    const ids = String(req.query.ids ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 50);
    try {
      const one = async (id: string) => {
          const hit = parseBillId(id) ? cfg.corpus.byId(id) : null;
          if (!hit) return { id, found: false as const };
          let latestAction = hit.latestAction;
          if (hit.congress >= 119) {
            const fresh = await freshen({ ...hit, source: {} } as unknown as BillDetail, cfg.keys.congress);
            latestAction = fresh.latestAction ?? latestAction;
          }
          return { id, found: true as const, citation: hit.citation, title: hit.title, status: hit.status, latestAction };
      };
      // Five at a time, so a long list stays polite to Congress.gov.
      const out = [];
      for (let i = 0; i < ids.length; i += 5) out.push(...(await Promise.all(ids.slice(i, i + 5).map(one))));
      res.json({ bills: out });
    } catch (err) {
      next(err);
    }
  });

  // The first screen of a bill page, from the index alone, so it shows at once even when GovInfo is slow.
  app.get('/api/bills/:id/brief', (req, res) => {
    const id = String(req.params.id);
    const hit = parseBillId(id) ? cfg.corpus.byId(id) : null;
    if (!hit) {
      fail(res, 404, 'not_found', 'That bill is outside PoliScope’s index.');
      return;
    }
    const { rowid: _r, subjects: _s, summary, ...rest } = hit;
    res.json({ ...rest, summary: summary.split('\n').slice(0, 3).join('\n') });
  });

  // A bill's record without its longest lists: the summary's opening paragraphs, and no amendment list (the
  // comparisons use it on the server). The full summary loads on request.
  app.get(
    '/api/bills/:id',
    withBill(async (_req, res, bill) => {
      const paras = bill.summary ? bill.summary.split('\n') : [];
      const { amendments, subjects: _subjects, relatedBills, ...rest } = bill;
      const related = rankRelated(relatedBills);
      storeFor(res, bill.congress < 119 ? 30 * DAY_S : 6 * 3600);
      res.json({
        ...rest,
        subjects: [],
        amendments: [],
        amendmentCount: amendments.length,
        summary: paras.slice(0, 6).join('\n'),
        summaryParagraphs: paras.length,
        relatedBills: related.slice(0, 12),
        relatedCount: related.length,
      });
    }),
  );
  app.get(
    '/api/bills/:id/related',
    withBill(async (_req, res, bill) => {
      storeFor(res, bill.congress < 119 ? 30 * DAY_S : 6 * 3600);
      res.json({ billId: bill.id, relatedBills: rankRelated(bill.relatedBills) });
    }),
  );
  app.get(
    '/api/bills/:id/summary',
    withBill(async (_req, res, bill) => {
      storeFor(res, bill.congress < 119 ? 30 * DAY_S : 6 * 3600);
      res.json({ billId: bill.id, summary: bill.summary });
    }),
  );
  app.get(
    '/api/bills/:id/versions',
    withBill(async (_req, res, bill) => {
      res.json(await versionsReport(bill));
    }),
  );
  app.get(
    '/api/bills/:id/compare',
    withBill(async (req, res, bill) => {
      const change = await compareVersions(bill, String(req.query.from ?? ''), String(req.query.to ?? ''));
      if (!change) {
        fail(res, 404, 'not_found', 'Pick two different published versions of this bill.');
        return;
      }
      res.json(change);
    }),
  );
  app.get(
    '/api/bills/:id/diff',
    withBill(async (req, res, bill) => {
      const from = String(req.query.from ?? '');
      const to = String(req.query.to ?? '');
      const key = String(req.query.key ?? '').slice(0, 300);
      const diff = await sectionDiff(bill, from, to, key);
      if (!diff) {
        fail(res, 404, 'not_found', 'That section is in neither version.');
        return;
      }
      res.json(diff);
    }),
  );
  app.get(
    '/api/bills/:id/influence',
    withBill(async (_req, res, bill) => {
      const report = await influenceReport(cfg.corpus, bill, { ldaApiKey: cfg.keys.lda, fecApiKey: cfg.keys.fec });
      // Lobbying on a finished Congress's bill still changes as late reports arrive, so a day at most.
      if (report.lobbying.available && report.lobbying.complete) storeFor(res, DAY_S);
      res.json(report);
    }),
  );

  app.get(
    '/api/bills/:id/votes',
    withBill(async (_req, res, bill) => {
      const { votes, complete } = await decisiveVotes(bill.actions);
      // A finished Congress's roll calls never change.
      if (complete) storeFor(res, bill.congress < 119 ? 90 * DAY_S : DAY_S);
      // Senate roll calls name senators by LIS id; link them to Bioguide ids where the index knows them.
      const lis = votes.filter((v) => v.chamber === 'Senate').flatMap((v) => v.members.map((m) => m.id));
      const map = cfg.corpus.bioguideByLis(Array.from(new Set(lis)));
      const mapped = votes.map((v) => (v.chamber === 'Senate' ? { ...v, members: v.members.map((m) => ({ ...m, id: map.get(m.id) ?? m.id })) } : v));
      // The House Clerk names members by surname only; the members table has their full names.
      const names = cfg.corpus.namesByBioguide(Array.from(new Set(mapped.flatMap((v) => v.members.map((m) => m.id)))));
      res.json({
        billId: bill.id,
        votes: mapped.map((v) => ({ ...v, members: v.members.map((m) => ({ ...m, name: names.get(m.id) ?? m.name })) })),
        complete,
      });
    }),
  );
  app.get('/api/bills/:id/meetings', (req, res) => {
    const id = String(req.params.id);
    if (!parseBillId(id)) {
      fail(res, 404, 'not_found', 'That bill id is not one PoliScope recognises.');
      return;
    }
    res.json({ billId: id, available: cfg.corpus.hasTable('meeting_bills'), meetings: cfg.corpus.meetingsFor(id), coverage: meetingsCoverage(cfg.corpus) });
  });

  app.get('/api/bills/:id/crs', (req, res) => {
    const id = String(req.params.id);
    if (!parseBillId(id)) {
      fail(res, 404, 'not_found', 'That bill id is not one PoliScope recognises.');
      return;
    }
    res.json({ billId: id, available: cfg.corpus.hasTable('crs_bills'), reports: cfg.corpus.crsFor(id, crsWords(cfg.corpus, id)), coverage: crsCoverage(cfg.corpus) });
  });

  app.get(
    '/api/bills/:id/rules',
    withBill(async (_req, res, bill) => {
      if (!bill.law) {
        res.json({ billId: bill.id, rules: null });
        return;
      }
      res.json({ billId: bill.id, rules: await rulesForLaw(bill.law) });
    }),
  );

  app.get('/api/registrants/:id/years', async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      fail(res, 400, 'bad_input', 'That is not a lobbying firm’s id.');
      return;
    }
    try {
      const years = await contributionYears(id, cfg.keys.lda);
      storeFor(res, DAY_S);
      res.json({ years });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/registrants/:id/contributions', async (req, res, next) => {
    const id = Number(req.params.id);
    const year = Number(req.query.year);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(year) || year < 2008 || year > new Date().getUTCFullYear()) {
      fail(res, 400, 'bad_input', 'Pick a lobbying firm and a year from 2008 on.');
      return;
    }
    try {
      const s = await contributionsFor(id, year, cfg.keys.lda);
      if (s.complete) storeFor(res, year < new Date().getUTCFullYear() ? 30 * DAY_S : DAY_S);
      // Link an honoree to the member's page when the filing names the member in full.
      res.json({
        ...s,
        payees: s.payees.map((p) => ({ ...p, members: p.honorees.flatMap((h) => cfg.corpus.membersNamedIn(h)) })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orgs', async (req, res, next) => {
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    if (q.length < 2) {
      fail(res, 400, 'bad_input', 'Type at least two letters of an organisation’s name.');
      return;
    }
    try {
      res.json({ hits: await searchClients(q, cfg.keys.lda) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orgs/profile', async (req, res, next) => {
    const name = String(req.query.name ?? '').trim().slice(0, 120);
    const thisYear = new Date().getUTCFullYear();
    const to = Math.max(1999, Math.min(thisYear, Number(req.query.to) || thisYear));
    const from = Math.max(1999, Math.min(to, Number(req.query.from) || to - 3));
    if (name.length < 2) {
      fail(res, 400, 'bad_input', 'That organisation name is too short.');
      return;
    }
    try {
      const years = Array.from({ length: Math.min(6, to - from + 1) }, (_, i) => to - i);
      const profile = summariseOrg(await orgProfile(name, years, cfg.keys.lda, 8_000));
      // Name each bill the filings mention when the index holds it.
      const bills = mergeBills(profile.bills.map((b) => resolveMention(cfg.corpus, b)));
      if (profile.complete) storeFor(res, 7 * DAY_S);
      res.json({ ...profile, bills });
    } catch (err) {
      next(err);
    }
  });

  // An address goes in the request body, so it never appears in a URL or a log line; it is used once and dropped.
  app.post('/api/district', async (req, res, next) => {
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 200) : '';
    if (address.length < 6 || !/\d/.test(address)) {
      fail(res, 400, 'bad_input', 'Type a street address with a house number, city and state.');
      return;
    }
    try {
      const d = await districtFor(address);
      if (!d) {
        res.json({ found: false });
        return;
      }
      res.json({
        found: true,
        matchedAddress: d.matchedAddress,
        state: d.state,
        district: d.district,
        members: cfg.corpus.delegationFor(d.state, d.district).map((p) => ({
          bioguide: p.bioguide,
          name: p.name,
          party: p.party,
          state: p.state,
          district: p.district,
          chamber: p.chamber,
          current: p.current === 1,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/members', (req, res) => {
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    if (q.length < 2) {
      fail(res, 400, 'bad_input', 'Type at least two letters of a name.');
      return;
    }
    res.json({
      hits: cfg.corpus.searchPeople(q).map((p) => ({
        bioguide: p.bioguide,
        name: p.name,
        party: p.party,
        state: p.state,
        district: p.district,
        chamber: p.chamber,
        current: p.current === 1,
      })),
    });
  });

  app.get('/api/members/:bioguide/votes', (req, res) => {
    const id = String(req.params.bioguide);
    if (!/^[A-Z]\d{6}$/.test(id) || !cfg.corpus.person(id)) {
      fail(res, 404, 'not_found', 'PoliScope has no member with that id for the Congresses it covers.');
      return;
    }
    const CASTS = { all: 0, yea: 1, nay: 2, present: 3, missed: 4 } as const;
    const which = (String(req.query.cast) in CASTS ? String(req.query.cast) : 'all') as keyof typeof CASTS;
    const page = Math.max(0, Math.min(400, Number(req.query.page) || 0));
    const r = cfg.corpus.memberVotes(id, { cast: CASTS[which], offset: page * 25, limit: 25 });
    if (!r) {
      res.json({ available: false });
      return;
    }
    const CAST_NAME = ['', 'Yea', 'Nay', 'Present', 'Not voting'] as const;
    res.json({
      available: true,
      counts: r.counts,
      page,
      pageSize: 25,
      votes: r.rows.map((v) => ({
        ...v,
        vote: CAST_NAME[v.cast],
        url: rollCallUrl(v),
      })),
    });
  });

  app.get('/api/members/:bioguide/sponsored', (req, res) => {
    const id = String(req.params.bioguide);
    if (!/^[A-Z]\d{6}$/.test(id) || !cfg.corpus.person(id)) {
      fail(res, 404, 'not_found', 'PoliScope has no member with that id for the Congresses it covers.');
      return;
    }
    const kind = ['bills', 'resolutions'].includes(String(req.query.kind)) ? (String(req.query.kind) as 'bills' | 'resolutions') : 'all';
    const areaRaw = typeof req.query.area === 'string' ? req.query.area.slice(0, 80) : null;
    const area = areaRaw === 'No policy area assigned' ? '' : areaRaw;
    const page = Math.max(0, Math.min(200, Number(req.query.page) || 0));
    const r = cfg.corpus.sponsoredPage(id, { kind, area, offset: page * 25, limit: 25 });
    res.json({
      total: r.total,
      areas: r.areas,
      page,
      pageSize: 25,
      bills: r.bills.map(({ rowid: _r, shortTitles: _s, subjects: _j, ...rest }) => ({ ...rest, summary: rest.summary.slice(0, 300) })),
    });
  });

  app.get('/api/members/:bioguide', (req, res) => {
    const id = String(req.params.bioguide);
    if (!/^[A-Z]\d{6}$/.test(id)) {
      fail(res, 404, 'not_found', 'That is not a Bioguide id.');
      return;
    }
    const profile = memberProfile(cfg.corpus, id, Number(req.query.cycle) || undefined);
    if (!profile) {
      fail(res, 404, 'not_found', 'PoliScope has no member with that id for the Congresses it covers.');
      return;
    }
    res.json(profile);
  });

  app.use('/api', (_req, res) => fail(res, 404, 'not_found', 'There is nothing at this address.'));

  if (cfg.webDir && existsSync(join(cfg.webDir, 'index.html'))) {
    app.use(express.static(cfg.webDir, { index: 'index.html', maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: cfg.webDir! }));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof UpstreamError) {
      const source = err.host.includes('govinfo')
        ? 'GovInfo'
        : err.host.includes('lda')
          ? 'the Senate lobbying database'
          : err.host.includes('fec')
            ? 'the FEC'
            : err.host.includes('federalregister')
              ? 'the Federal Register'
              : err.host.includes('census')
                ? 'the Census Bureau’s address lookup'
              : err.host.includes('senate.gov') || err.host.includes('clerk.house')
                ? 'the chamber’s vote records'
                : 'Congress.gov';
      fail(res, 502, 'upstream', `${source} did not answer just now. Please try again in a minute.`);
      return;
    }
    log({ t: new Date().toISOString(), error: err instanceof Error ? err.name : 'unknown' });
    fail(res, 500, 'internal', 'Something went wrong on the PoliScope server. Please try again.');
  });

  return app;
}

/** Marks a complete answer from a slow public source so the edge may keep it for this many seconds. */
function storeFor(res: Response, seconds: number): void {
  res.setHeader('x-store-ttl', String(Math.round(seconds)));
}

const DAY_S = 24 * 3600;

const TITLE_STOP = new Set(['act', 'acts', 'bill', 'the', 'and', 'for', 'from', 'with', 'other', 'purposes', 'united', 'states', 'year', 'fiscal', 'national', 'american', 'americans', 'this', 'that', 'such']);

function titleWords(title: string): string[] {
  return Array.from(new Set(title.toLowerCase().match(/[a-z]{4,}/g) ?? [])).filter((w) => !TITLE_STOP.has(w));
}

/**
 * A report filed in a Congress's first months often names a bill by its number in the Congress before. Checks the
 * report's words against the titles of both bills with that number and keeps the one it describes.
 */
export function resolveMention(corpus: Corpus, b: OrgProfile['bills'][number]): OrgProfile['bills'][number] {
  const [congress, type, number] = b.id.split('-');
  const text = (b.context ?? '').toLowerCase();
  const candidates = [b.id, `${Number(congress) - 1}-${type}-${number}`]
    .map((id) => corpus.byId(id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .map((hit) => {
      const words = titleWords(`${hit.title} ${hit.shortTitles.join(' ')}`);
      return { hit, score: words.filter((w) => text.includes(w)).length };
    })
    .sort((x, y) => y.score - x.score);
  const { context: _c, ...rest } = b;
  const best = candidates[0];
  if (!best) return { ...rest, matched: false };
  if (best.score === 0) {
    const own = corpus.byId(b.id);
    return own ? { ...rest, title: own.title, citation: own.citation, matched: false } : { ...rest, matched: false };
  }
  return { ...rest, id: best.hit.id, title: best.hit.title, citation: best.hit.citation, matched: true };
}

function mergeBills(list: OrgProfile['bills']): OrgProfile['bills'] {
  const out = new Map<string, OrgProfile['bills'][number]>();
  for (const b of list) {
    const prev = out.get(b.id);
    if (!prev) out.set(b.id, b);
    else out.set(b.id, { ...prev, filings: prev.filings + b.filings, years: Array.from(new Set([...prev.years, ...b.years])).sort() });
  }
  return Array.from(out.values()).sort((a, b) => b.filings - a.filings);
}

/** The chamber's own page for a roll call. */
export function rollCallUrl(v: { chamber: 'House' | 'Senate'; congress: number; session: number | null; roll: number; date: string }): string {
  if (v.chamber === 'House') return `https://clerk.house.gov/Votes/${v.date.slice(0, 4)}${v.roll}`;
  const s = v.session ?? 1;
  return `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${v.congress}${s}/vote_${v.congress}_${s}_${String(v.roll).padStart(5, '0')}.htm`;
}

/**
 * What the hearings data covers while it loads newest first: the first year of the oldest Congress whose meetings
 * are all in, counting back from the newest without a gap. Complete is true when every listed Congress is in.
 */
export function meetingsCoverage(corpus: Corpus): { fromYear: number | null; complete: boolean } {
  const raw = corpus.meta('meetings_coverage');
  if (!raw) return { fromYear: null, complete: false };
  const c = JSON.parse(raw) as Record<string, { listed: number; fetched: number }>;
  const congresses = Object.keys(c).map(Number).sort((a, b) => b - a);
  let oldest: number | null = null;
  for (const n of congresses) {
    const x = c[n]!;
    if (x.listed > 0 && x.fetched >= x.listed) oldest = n;
    else break;
  }
  const complete = congresses.every((n) => c[n]!.fetched >= c[n]!.listed);
  return { fromYear: oldest === null ? null : 1789 + (oldest - 1) * 2, complete };
}

/** What the CRS data covers while it loads newest first: every report updated after this date is in. */
export function crsCoverage(corpus: Corpus): { completeAfter: string | null; complete: boolean; listed: number; fetched: number } {
  const raw = corpus.meta('crs_coverage');
  if (!raw) return { completeAfter: null, complete: false, listed: 0, fetched: 0 };
  const c = JSON.parse(raw) as { listed: number; fetched: number; completeAfter: string | null };
  return { completeAfter: c.completeAfter, complete: c.completeAfter === null, listed: c.listed, fetched: c.fetched };
}

/** Distinctive words of a bill's titles, to rank the CRS reports most about it first. */
function crsWords(corpus: Corpus, id: string): string[] {
  const b = corpus.byId(id);
  return b ? titleWords(`${b.title} ${b.shortTitles.join(' ')}`).slice(0, 12) : [];
}

const RELATION_ORDER = ['Identical bill', 'Procedurally-related', 'Related bill'];

/** Related bills, those that became law first, then identical companions, then the rest by latest action. */
export function rankRelated(list: BillDetail['relatedBills']): BillDetail['relatedBills'] {
  const rank = (r: BillDetail['relatedBills'][number]) =>
    (/Became Public Law/i.test(r.latestAction.text) ? -10 : 0) +
    Math.min(3, ...r.relationships.map((x) => (RELATION_ORDER.includes(x) ? RELATION_ORDER.indexOf(x) : 3)));
  return [...list].sort((x, y) => rank(x) - rank(y) || y.latestAction.date.localeCompare(x.latestAction.date));
}
