// Adds Congressional Research Service reports, and the bills and laws each one names, to a built index.
// Reads the Congress.gov API with DATA_GOV_API_KEY, sent as a header. Each report's detail is kept on disk,
// so a second run fetches only reports that are new or updated.
//
//   npm run ingest:crs -- [--corpus data/corpus.sqlite] [--bulk data/bulk] [--concurrency 3]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { CRS_SCHEMA } from '../server/corpus/extras.ts';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}
const corpusPath = arg('corpus', 'data/corpus.sqlite');
const dir = join(arg('bulk', 'data/bulk'), 'crs');
const concurrency = Number(arg('concurrency', '3'));
// --link-only writes the tables from what is already on disk, so a partial load can ship while the rest fills in.
const linkOnly = process.argv.includes('--link-only');
const key = process.env.DATA_GOV_API_KEY;
const log = (msg: string) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${msg}\n`);

interface ListItem {
  id: string;
  updateDate: string;
  title: string;
}
interface Detail {
  id: string;
  title: string;
  publishDate?: string;
  updateDate?: string;
  status?: string;
  contentType?: string;
  summary?: string;
  url?: string;
  authors?: { author: string }[];
  formats?: { format: string; url: string }[];
  relatedMaterials?: { congress?: number; number?: string; type?: string; title?: string | null }[];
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
  throw new Error(`Gave up on ${url.replace(/api_key=[^&]+/, 'api_key=KEY')}`);
}

const TYPE: Record<string, string> = {
  HR: 'hr',
  S: 's',
  HJRES: 'hjres',
  SJRES: 'sjres',
  HCONRES: 'hconres',
  SCONRES: 'sconres',
  HRES: 'hres',
  SRES: 'sres',
};

/** A related-material entry to a bill id ("118-hr-7521") or a public law number ("117-169"). */
export function materialRef(m: NonNullable<Detail['relatedMaterials']>[number]): { bill?: string; law?: string } | null {
  const type = (m.type ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (type === 'PUB' || type === 'PUBLICLAW' || type === 'PL') return m.number ? { law: String(m.number) } : null;
  const t = TYPE[type];
  if (!t || !m.congress || !m.number) return null;
  return { bill: `${m.congress}-${t}-${Number(m.number)}` };
}

async function main(): Promise<void> {
  if (!key) throw new Error('DATA_GOV_API_KEY is not set.');
  mkdirSync(dir, { recursive: true });
  const listPath = join(dir, '_list.json');
  const list: ListItem[] = linkOnly && existsSync(listPath) ? (JSON.parse(readFileSync(listPath, 'utf8')) as ListItem[]) : [];
  for (let offset = 0; !linkOnly; offset += 250) {
    const page = (await get(`https://api.congress.gov/v3/crsreport?format=json&limit=250&offset=${offset}`)) as {
      CRSReports: ListItem[];
    } | null;
    const items = page?.CRSReports ?? [];
    list.push(...items);
    if (offset % 2500 === 0) log(`listed ${list.length}`);
    if (items.length < 250) break;
  }
  log(`${list.length} reports listed`);
  if (!linkOnly) writeFileSync(listPath, JSON.stringify(list));

  const todo = list.filter((r) => {
    const p = join(dir, `${r.id}.json`);
    if (!existsSync(p)) return true;
    const had = JSON.parse(readFileSync(p, 'utf8')) as Detail;
    return (had.updateDate ?? '') < r.updateDate;
  });
  // Newest first, so the reports a visitor is most likely to want arrive first and coverage grows back in time.
  todo.sort((a, b) => b.updateDate.localeCompare(a.updateDate));
  if (linkOnly) todo.length = 0;
  log(`${todo.length} to fetch`);
  let done = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    for (;;) {
      const r = todo.shift();
      if (!r) return;
      const d = (await get(`https://api.congress.gov/v3/crsreport/${r.id}?format=json`)) as { CRSReport: Detail } | null;
      if (d?.CRSReport) writeFileSync(join(dir, `${r.id}.json`), JSON.stringify(d.CRSReport));
      done += 1;
      if (done % 200 === 0) log(`fetched ${done}`);
    }
  });
  await Promise.all(workers);

  const db = new Database(corpusPath);
  db.exec(CRS_SCHEMA);
  db.exec('DELETE FROM crs_reports; DELETE FROM crs_bills;');
  const lawToBill = new Map(
    (db.prepare('SELECT law, id FROM bills WHERE law IS NOT NULL').all() as { law: string; id: string }[]).map((r) => [r.law, r.id]),
  );
  const hasBill = db.prepare('SELECT 1 FROM bills WHERE id = ?');
  const insReport = db.prepare(
    'INSERT OR REPLACE INTO crs_reports (id, title, published, updated, status, kind, authors, summary, url, pdf) VALUES (?,?,?,?,?,?,?,?,?,?)',
  );
  const insLink = db.prepare('INSERT OR IGNORE INTO crs_bills (report_id, bill_id, via) VALUES (?,?,?)');
  let reports = 0;
  let links = 0;
  db.transaction(() => {
    for (const r of list) {
      const p = join(dir, `${r.id}.json`);
      if (!existsSync(p)) continue;
      const d = JSON.parse(readFileSync(p, 'utf8')) as Detail;
      const refs = (d.relatedMaterials ?? []).map(materialRef).filter((x): x is NonNullable<typeof x> => x !== null);
      const ids = new Map<string, string>();
      for (const ref of refs) {
        if (ref.bill && hasBill.get(ref.bill)) ids.set(ref.bill, 'bill');
        if (ref.law && lawToBill.has(ref.law)) ids.set(lawToBill.get(ref.law)!, 'law');
      }
      if (ids.size === 0) continue;
      const summary = (d.summary ?? '').replace(/\s+/g, ' ').trim();
      insReport.run(
        d.id,
        d.title,
        (d.publishDate ?? '').slice(0, 10),
        (d.updateDate ?? '').slice(0, 10),
        d.status ?? null,
        d.contentType ?? null,
        (d.authors ?? []).map((a) => a.author).join('; '),
        summary.length > 420 ? `${summary.slice(0, 417)}…` : summary,
        d.url ? `https://${d.url.replace(/^https?:\/\//, '')}` : `https://www.congress.gov/crs-report/${d.id}`,
        d.formats?.find((f) => f.format === 'PDF')?.url ?? null,
      );
      reports += 1;
      for (const [bill, via] of ids) {
        insLink.run(d.id, bill, via);
        links += 1;
      }
    }
  })();
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('crs_built_at', new Date().toISOString());
  // Coverage: every report updated after the newest one still missing is in; null when nothing is missing.
  const missing = list.filter((r) => !existsSync(join(dir, `${r.id}.json`))).map((r) => r.updateDate).sort().reverse();
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
    'crs_coverage',
    JSON.stringify({ listed: list.length, fetched: list.length - missing.length, completeAfter: missing[0]?.slice(0, 10) ?? null }),
  );
  db.exec('ANALYZE');
  db.close();
  log(`done: ${reports} reports name ${links} indexed bills`);
}

if (process.argv[1]?.endsWith('ingest-crs.ts')) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
