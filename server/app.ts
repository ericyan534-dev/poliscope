// HTTP surface: the streamed question endpoint, bill endpoints for the bill page, status and health.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AskEvent, StatusReport } from '../shared/types.ts';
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
import { sectionDiff, versionsReport } from './tools/policyDna.ts';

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
      ok: cfg.corpus.count() > 0,
      corpus: {
        bills: cfg.corpus.count(),
        congresses: cfg.corpus.congresses(),
        byCongress: cfg.corpus.countsByCongress(),
        builtAt: cfg.corpus.meta('built_at'),
      },
      model: {
        configured: cfg.model !== null,
        id: cfg.modelId,
        budgetLeftToday: budget.left(),
        budgetPerDay: budget.perDay,
      },
      sources: {
        govinfo: 'GovInfo bulk BILLSTATUS and bill text (keyless)',
        congress: cfg.keys.congress === 'DEMO_KEY' ? 'Congress.gov API with the shared DEMO_KEY' : 'Congress.gov API with a key',
        lda: cfg.keys.lda ? 'lda.gov API with a key' : 'lda.gov API, anonymous',
        fec: cfg.keys.fec === 'DEMO_KEY' ? 'OpenFEC API with the shared DEMO_KEY, plus FEC bulk summaries' : 'OpenFEC API with a key, plus FEC bulk summaries',
        embeddings: cfg.embedder ? `${cfg.embedder.id}, run locally` : 'off (keyword search only)',
      },
      killSwitch: cfg.killSwitch,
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

  app.get(
    '/api/bills/:id',
    withBill(async (_req, res, bill) => {
      res.json(bill);
    }),
  );
  app.get(
    '/api/bills/:id/versions',
    withBill(async (_req, res, bill) => {
      res.json(await versionsReport(bill));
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
      res.json(await influenceReport(cfg.corpus, bill, { ldaApiKey: cfg.keys.lda, fecApiKey: cfg.keys.fec }));
    }),
  );

  app.use('/api', (_req, res) => fail(res, 404, 'not_found', 'There is nothing at this address.'));

  if (cfg.webDir && existsSync(join(cfg.webDir, 'index.html'))) {
    app.use(express.static(cfg.webDir, { index: 'index.html', maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: cfg.webDir! }));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof UpstreamError) {
      const source =
        err.host.includes('govinfo') ? 'GovInfo' : err.host.includes('lda') ? 'the Senate lobbying database' : err.host.includes('fec') ? 'the FEC' : 'Congress.gov';
      fail(res, 502, 'upstream', `${source} did not answer just now. Please try again in a minute.`);
      return;
    }
    log({ t: new Date().toISOString(), error: err instanceof Error ? err.name : 'unknown' });
    fail(res, 500, 'internal', 'Something went wrong on the PoliScope server. Please try again.');
  });

  return app;
}
