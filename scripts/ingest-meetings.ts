// Adds committee hearings and markups, and the bills each one took up, to a built index. Reads the Congress.gov API
// with DATA_GOV_API_KEY, sent as a header. A meeting is tied to a bill when Congress.gov lists the bill among its
// related items, or when the meeting's title names the bill by number. Details are kept on disk, so a second run
// fetches only meetings that are new or updated.
//
//   npm run ingest:meetings -- [--corpus data/corpus.sqlite] [--bulk data/bulk] [--concurrency 3]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { MEETINGS_SCHEMA } from '../server/corpus/extras.ts';
import { billsMentioned } from '../server/sources/lda.ts';
import { ordinal } from '../server/lib/bills.ts';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}
const corpusPath = arg('corpus', 'data/corpus.sqlite');
const dir = join(arg('bulk', 'data/bulk'), 'meetings');
const concurrency = Number(arg('concurrency', '3'));
// --link-only writes the tables from what is already on disk, so a partial load can ship while the rest fills in.
const linkOnly = process.argv.includes('--link-only');
const key = process.env.DATA_GOV_API_KEY;
const log = (msg: string) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${msg}\n`);

interface ListItem {
  chamber: string;
  congress: number;
  eventId: string;
  updateDate: string;
  url: string;
}
interface Detail {
  eventId: string;
  chamber: string;
  congress: number;
  date?: string;
  title?: string;
  type?: string;
  meetingStatus?: string;
  committees?: { name: string; systemCode?: string }[];
  relatedItems?: { bills?: { congress: number; number: string | number; type: string }[] } | null;
  updateDate?: string;
}

async function get(url: string): Promise<unknown> {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'x-api-key': key!, 'user-agent': 'PoliScope ingest', accept: 'application/json' },
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      // A request that hangs or drops is tried again.
      await new Promise((r) => setTimeout(r, 3000 * attempt));
      continue;
    }
    if (res.ok) {
      const body = await res.json().catch(() => undefined);
      if (body !== undefined) return body;
      continue;
    }
    if (res.status === 404) return null;
    const wait = res.status === 429 ? Math.min(60, Number(res.headers.get('retry-after')) || 30) : 3 * attempt;
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  throw new Error(`Gave up on ${url}`);
}

/** The bills a meeting took up: Congress.gov's related items, then bill numbers in its title. */
export function meetingBills(d: Detail): { id: string; via: 'related' | 'title' }[] {
  const out = new Map<string, 'related' | 'title'>();
  for (const b of d.relatedItems?.bills ?? []) {
    const t = String(b.type).toLowerCase().replace(/[^a-z]/g, '');
    out.set(`${b.congress}-${t}-${Number(b.number)}`, 'related');
  }
  // Titles are written in the meeting's Congress; billsMentioned takes a year, so use the Congress's first year.
  const year = 1789 + (d.congress - 1) * 2;
  for (const id of billsMentioned(d.title ?? '', year)) if (!out.has(id)) out.set(id, 'title');
  return Array.from(out, ([id, via]) => ({ id, via }));
}

async function main(): Promise<void> {
  if (!key) throw new Error('DATA_GOV_API_KEY is not set.');
  mkdirSync(dir, { recursive: true });
  const db = new Database(corpusPath);
  const congresses = (db.prepare('SELECT DISTINCT congress FROM bills ORDER BY congress').all() as { congress: number }[]).map((r) => r.congress);
  const listPath = join(dir, '_list.json');
  const list: ListItem[] = linkOnly && existsSync(listPath) ? (JSON.parse(readFileSync(listPath, 'utf8')) as ListItem[]) : [];
  for (const congress of linkOnly ? [] : congresses) {
    let n = 0;
    for (let offset = 0; ; offset += 250) {
      const page = (await get(`https://api.congress.gov/v3/committee-meeting/${congress}?format=json&limit=250&offset=${offset}`)) as {
        committeeMeetings: ListItem[];
      } | null;
      const items = page?.committeeMeetings ?? [];
      list.push(...items);
      n += items.length;
      if (items.length < 250) break;
    }
    log(`${congress}: ${n} meetings listed`);
  }
  if (!linkOnly) writeFileSync(listPath, JSON.stringify(list));
  const fileOf = (m: { congress: number; chamber: string; eventId: string }) => join(dir, `${m.congress}-${m.chamber.toLowerCase()}-${m.eventId}.json`);
  const todo = list.filter((m) => {
    const p = fileOf(m);
    if (!existsSync(p)) return true;
    return ((JSON.parse(readFileSync(p, 'utf8')) as Detail).updateDate ?? '') < m.updateDate;
  });
  // Newest Congress first, so recent hearings arrive first and coverage grows back in time.
  todo.sort((a, b) => b.congress - a.congress || b.updateDate.localeCompare(a.updateDate));
  if (linkOnly) todo.length = 0;
  log(`${todo.length} to fetch`);
  let done = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (;;) {
        const m = todo.shift();
        if (!m) return;
        const d = (await get(`https://api.congress.gov/v3/committee-meeting/${m.congress}/${m.chamber.toLowerCase()}/${m.eventId}?format=json`)) as {
          committeeMeeting: Detail;
        } | null;
        if (d?.committeeMeeting) writeFileSync(fileOf(m), JSON.stringify(d.committeeMeeting));
        done += 1;
        if (done % 1000 === 0) log(`fetched ${done}`);
      }
    }),
  );

  db.exec(MEETINGS_SCHEMA);
  db.exec('DELETE FROM meetings; DELETE FROM meeting_bills;');
  const hasBill = db.prepare('SELECT 1 FROM bills WHERE id = ?');
  const insMeeting = db.prepare('INSERT OR REPLACE INTO meetings (event_id, chamber, congress, date, type, status, title, committees, url) VALUES (?,?,?,?,?,?,?,?,?)');
  const insLink = db.prepare('INSERT OR IGNORE INTO meeting_bills (event_id, bill_id, via) VALUES (?,?,?)');
  let meetings = 0;
  let links = 0;
  db.transaction(() => {
    for (const m of list) {
      const p = fileOf(m);
      if (!existsSync(p)) continue;
      const d = JSON.parse(readFileSync(p, 'utf8')) as Detail;
      const bills = meetingBills(d).filter((b) => hasBill.get(b.id));
      if (bills.length === 0) continue;
      const chamber = d.chamber.toLowerCase();
      insMeeting.run(
        `${d.congress}-${chamber}-${d.eventId}`,
        d.chamber,
        d.congress,
        (d.date ?? '').slice(0, 10),
        d.type ?? null,
        d.meetingStatus ?? null,
        (d.title ?? '').replace(/\s+/g, ' ').trim(),
        (d.committees ?? []).map((c) => c.name).join('; '),
        `https://www.congress.gov/event/${ordinal(d.congress)}-congress/${chamber}-event/${d.eventId}`,
      );
      meetings += 1;
      for (const b of bills) {
        insLink.run(`${d.congress}-${chamber}-${d.eventId}`, b.id, b.via);
        links += 1;
      }
    }
  })();
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('meetings_built_at', new Date().toISOString());
  // Coverage per Congress: meetings listed and meetings whose details are in.
  const coverage: Record<number, { listed: number; fetched: number }> = {};
  for (const m of list) {
    const c = (coverage[m.congress] ??= { listed: 0, fetched: 0 });
    c.listed += 1;
    if (existsSync(fileOf(m))) c.fetched += 1;
  }
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('meetings_coverage', JSON.stringify(coverage));
  db.exec('ANALYZE');
  db.close();
  log(`done: ${meetings} meetings took up ${links} indexed bills`);
}

if (process.argv[1]?.endsWith('ingest-meetings.ts')) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
