// Builds the bill index from BILLSTATUS documents, the legislators dataset and FEC bulk summaries.
import type Database from 'better-sqlite3';
import { parseBillStatus, type ParsedBill } from '../sources/billstatus.ts';
import { SCHEMA, STATUS_RANK } from './db.ts';
import { quantize, type Embedder } from './embed.ts';

/** "The Inflation Reduction Act of 2022" -> "inflation reduction act". */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(of|for) (19|20)\d\d\b/g, ' ')
    .replace(/^the /, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SUMMARY_LIMIT = 1500;

export function createIndex(db: Database.Database): void {
  db.pragma('journal_mode = OFF');
  db.pragma('synchronous = OFF');
  db.exec(SCHEMA);
}

export function insertBills(db: Database.Database, xmls: Iterable<string>): { inserted: number; failed: number } {
  const insert = db.prepare(`INSERT OR REPLACE INTO bills
    (id, congress, type, number, citation, title, official_title, short_titles, policy_area, subjects, summary,
     sponsor, cosponsor_count, introduced, latest_action_date, latest_action_text, status, status_rank, law)
    VALUES (@id, @congress, @type, @number, @citation, @title, @officialTitle, @shortTitles, @policyArea, @subjects,
     @summary, @sponsor, @cosponsorCount, @introduced, @latestActionDate, @latestActionText, @status, @statusRank, @law)`);
  const insertName = db.prepare('INSERT INTO names (norm, bill) VALUES (?, ?)');
  let inserted = 0;
  let failed = 0;
  const tx = db.transaction((bill: ParsedBill) => {
    const info = insert.run({
      id: bill.id,
      congress: bill.congress,
      type: bill.type,
      number: bill.number,
      citation: bill.citation,
      title: bill.title,
      officialTitle: bill.officialTitle,
      shortTitles: bill.shortTitles.join('\n'),
      policyArea: bill.policyArea,
      subjects: bill.subjects.slice(0, 40).join('; '),
      summary: bill.summary.slice(0, SUMMARY_LIMIT),
      sponsor: bill.sponsor ? JSON.stringify(bill.sponsor) : null,
      cosponsorCount: bill.cosponsorCount,
      introduced: bill.introduced,
      latestActionDate: bill.latestAction?.date ?? null,
      latestActionText: bill.latestAction?.text ?? null,
      status: bill.status,
      statusRank: STATUS_RANK[bill.status],
      law: bill.law,
    });
    const rowid = Number(info.lastInsertRowid);
    const names = new Set(
      [bill.title, ...bill.shortTitles]
        .map(normalizeName)
        .filter((n) => n.split(' ').length >= 2 && n.split(' ').length <= 14 && n.length >= 8),
    );
    for (const n of names) insertName.run(n, rowid);
  });
  for (const xml of xmls) {
    try {
      tx(parseBillStatus(xml));
      inserted += 1;
    } catch {
      failed += 1;
    }
  }
  return { inserted, failed };
}

export function buildFts(db: Database.Database): void {
  db.exec("INSERT INTO bills_fts(bills_fts) VALUES('rebuild')");
}

/** The text a bill is embedded by: its names, subject area and the start of its summary. */
export function embeddingText(r: { title: string; short_titles: string; policy_area: string; summary: string }): string {
  const names = Array.from(new Set([r.title, ...r.short_titles.split('\n')])).filter(Boolean).slice(0, 3);
  return `${names.join('. ')}. ${r.policy_area}. ${r.summary.slice(0, 600)}`;
}

export async function embedBills(
  db: Database.Database,
  embedder: Embedder,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const rows = db
    .prepare('SELECT rowid, title, short_titles, policy_area, summary FROM bills WHERE rowid NOT IN (SELECT rowid FROM vectors)')
    .all() as { rowid: number; title: string; short_titles: string; policy_area: string; summary: string }[];
  const insert = db.prepare('INSERT OR REPLACE INTO vectors (rowid, v) VALUES (?, ?)');
  const batch = 64;
  for (let i = 0; i < rows.length; i += batch) {
    const slice = rows.slice(i, i + batch);
    const vecs = await embedder.embed(slice.map(embeddingText), 'document');
    db.transaction(() => {
      slice.forEach((r, j) => insert.run(r.rowid, Buffer.from(quantize(vecs[j]!).buffer)));
    })();
    onProgress?.(Math.min(i + batch, rows.length), rows.length);
  }
}

interface LegislatorJson {
  id: { bioguide?: string; fec?: string[] };
  name: { official_full?: string; first?: string; last?: string };
  terms: { end: string }[];
}

/** Keeps members who served on or after the given date, with their FEC candidate ids. */
export function insertMembers(db: Database.Database, legislators: LegislatorJson[], since: string): number {
  const insert = db.prepare('INSERT OR REPLACE INTO members (bioguide, name, fec_ids) VALUES (?, ?, ?)');
  let n = 0;
  db.transaction(() => {
    for (const l of legislators) {
      if (!l.id.bioguide || !l.terms.some((t) => t.end >= since)) continue;
      const name = l.name.official_full ?? `${l.name.first ?? ''} ${l.name.last ?? ''}`.trim();
      insert.run(l.id.bioguide, name, JSON.stringify(l.id.fec ?? []));
      n += 1;
    }
  })();
  return n;
}

function money(s: string | undefined): number | null {
  if (s === undefined || s === '') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/** FEC "all candidates" summary file (weball{yy}.txt), pipe-delimited, 30 columns. */
export function insertFecSummary(db: Database.Database, text: string, cycle: number, keep: Set<string>): number {
  const insert = db.prepare(
    'INSERT OR REPLACE INTO fec_totals (cand_id, cycle, receipts, indiv, pac, party, self, coverage_end) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  let n = 0;
  db.transaction(() => {
    for (const line of text.split('\n')) {
      const c = line.split('|');
      if (c.length < 28 || !keep.has(c[0]!)) continue;
      const [m, d, y] = (c[27] ?? '').split('/');
      insert.run(c[0], cycle, money(c[5]), money(c[17]), money(c[25]), money(c[26]), money(c[11]), y ? `${y}-${m}-${d}` : null);
      n += 1;
    }
  })();
  return n;
}

export function setMeta(db: Database.Database, values: Record<string, string>): void {
  const stmt = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(values)) stmt.run(k, v);
}
