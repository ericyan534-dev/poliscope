// The read-only bill index: SQLite with FTS5 for BM25, plus 8-bit embeddings held in memory.
import { stateCode } from '../../shared/states.ts';
import Database from 'better-sqlite3';
import type { BillStatus, BillSummary, BillType, Member } from '../../shared/types.ts';
import { billPageUrl, nameCase } from '../lib/bills.ts';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS bills (
  rowid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  congress INTEGER NOT NULL,
  type TEXT NOT NULL,
  number INTEGER NOT NULL,
  citation TEXT NOT NULL,
  title TEXT NOT NULL,
  official_title TEXT NOT NULL,
  short_titles TEXT NOT NULL,
  policy_area TEXT NOT NULL,
  subjects TEXT NOT NULL,
  summary TEXT NOT NULL,
  sponsor TEXT,
  cosponsor_count INTEGER NOT NULL,
  introduced TEXT NOT NULL,
  latest_action_date TEXT,
  latest_action_text TEXT,
  status TEXT NOT NULL,
  status_rank INTEGER NOT NULL,
  law TEXT
);
CREATE INDEX IF NOT EXISTS bills_by_number ON bills(type, number);
CREATE VIRTUAL TABLE IF NOT EXISTS bills_fts USING fts5(
  title, short_titles, official_title, subjects, summary,
  content='bills', content_rowid='rowid', tokenize='porter unicode61'
);
CREATE TABLE IF NOT EXISTS names (norm TEXT NOT NULL, bill INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS names_by_norm ON names(norm);
CREATE TABLE IF NOT EXISTS vectors (rowid INTEGER PRIMARY KEY, v BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS members (bioguide TEXT PRIMARY KEY, name TEXT NOT NULL, fec_ids TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fec_totals (
  cand_id TEXT NOT NULL, cycle INTEGER NOT NULL, receipts REAL, indiv REAL, pac REAL, party REAL, self REAL,
  coverage_end TEXT, PRIMARY KEY (cand_id, cycle)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export const STATUS_RANK: Record<BillStatus, number> = {
  Introduced: 1,
  'Passed House': 3,
  'Passed Senate': 3,
  'Passed both chambers': 4,
  Vetoed: 4,
  'Became law': 5,
};

interface BillRow {
  rowid: number;
  id: string;
  congress: number;
  type: string;
  number: number;
  citation: string;
  title: string;
  official_title: string;
  policy_area: string;
  summary: string;
  sponsor: string | null;
  cosponsor_count: number;
  introduced: string;
  latest_action_date: string | null;
  latest_action_text: string | null;
  status: string;
  law: string | null;
  short_titles: string;
  subjects: string;
}

export interface IndexedBill extends BillSummary {
  rowid: number;
  shortTitles: string[];
  subjects: string;
}

/** Index rows built before names were normalised keep capitals such as "TIM RYAN"; fix them on read. */
function withNameCase(m: Member): Member {
  return { ...m, name: m.name.split(' ').map(nameCase).join(' ') };
}

function toBill(r: BillRow): IndexedBill {
  const type = r.type as BillType;
  return {
    rowid: r.rowid,
    id: r.id,
    congress: r.congress,
    type,
    number: r.number,
    citation: r.citation,
    title: r.title,
    officialTitle: r.official_title,
    sponsor: r.sponsor ? withNameCase(JSON.parse(r.sponsor) as Member) : null,
    cosponsorCount: r.cosponsor_count,
    policyArea: r.policy_area,
    introduced: r.introduced,
    latestAction: r.latest_action_date ? { date: r.latest_action_date, text: r.latest_action_text ?? '' } : null,
    status: r.status as BillStatus,
    law: r.law,
    summary: r.summary,
    url: billPageUrl(r.congress, type, r.number),
    shortTitles: r.short_titles ? r.short_titles.split('\n') : [],
    subjects: r.subjects,
  };
}

export interface MeetingRow {
  eventId: string;
  chamber: string;
  congress: number;
  date: string | null;
  type: string | null;
  status: string | null;
  title: string;
  committees: string | null;
  url: string;
  via: 'related' | 'title';
}

export interface CrsReport {
  id: string;
  title: string;
  published: string | null;
  updated: string | null;
  status: string | null;
  kind: string | null;
  authors: string | null;
  summary: string | null;
  url: string;
  pdf: string | null;
  via: 'bill' | 'law';
  /** How many indexed bills the report names; a report naming few bills is more likely about this one. */
  refs?: number;
}

export interface MemberVoteRow {
  chamber: 'House' | 'Senate';
  congress: number;
  session: number | null;
  roll: number;
  date: string;
  billId: string;
  question: string;
  result: string | null;
  yea: number;
  nay: number;
  cast: 1 | 2 | 3 | 4;
  citation: string | null;
  title: string | null;
}

export interface PersonRow {
  bioguide: string;
  name: string;
  party: string | null;
  state: string | null;
  district: string | null;
  chamber: string | null;
  lis: string | null;
  fec_ids: string;
  terms: string;
  current: number;
}

export interface FecTotals {
  candId: string;
  cycle: number;
  receipts: number | null;
  indiv: number | null;
  pac: number | null;
  party: number | null;
  self: number | null;
  coverageEnd: string | null;
}

export class Corpus {
  private vectors: Int8Array = new Int8Array(0);
  private vectorRowids: Int32Array = new Int32Array(0);
  private vectorCongress: Int16Array = new Int16Array(0);
  dims = 0;

  constructor(
    readonly db: Database.Database,
    vectors: 'now' | 'later' = 'now',
  ) {
    if (vectors === 'now') this.loadVectors();
  }

  /** With `vectors: 'later'`, the caller loads them with loadVectors(); until then search is lexical only. */
  static open(path: string, readonly = true, vectors: 'now' | 'later' = 'now'): Corpus {
    const db = new Database(path, { readonly, fileMustExist: readonly });
    if (!readonly) db.exec(SCHEMA);
    return new Corpus(db, vectors);
  }

  loadVectors(): void {
    const rows = this.db
      .prepare('SELECT v.rowid AS rowid, v.v AS v, b.congress AS congress FROM vectors v JOIN bills b ON b.rowid = v.rowid')
      .all() as { rowid: number; v: Buffer; congress: number }[];
    if (rows.length === 0) return;
    this.dims = rows[0]!.v.length;
    this.vectors = new Int8Array(rows.length * this.dims);
    this.vectorRowids = new Int32Array(rows.length);
    this.vectorCongress = new Int16Array(rows.length);
    rows.forEach((r, i) => {
      this.vectors.set(new Int8Array(r.v.buffer, r.v.byteOffset, r.v.length), i * this.dims);
      this.vectorRowids[i] = r.rowid;
      this.vectorCongress[i] = r.congress;
    });
  }

  /** Loads the vectors in slices, yielding between them, so requests keep being answered while they load. */
  async loadVectorsGradually(slice = 4000): Promise<void> {
    const n = (this.db.prepare('SELECT count(*) AS n FROM vectors').get() as { n: number }).n;
    if (n === 0) return;
    const stmt = this.db.prepare(
      'SELECT v.rowid AS rowid, v.v AS v, b.congress AS congress FROM vectors v JOIN bills b ON b.rowid = v.rowid WHERE v.rowid > ? ORDER BY v.rowid LIMIT ?',
    );
    let vectors: Int8Array | null = null;
    const rowids = new Int32Array(n);
    const congress = new Int16Array(n);
    let dims = 0;
    let i = 0;
    let after = -1;
    for (;;) {
      const rows = stmt.all(after, slice) as { rowid: number; v: Buffer; congress: number }[];
      if (rows.length === 0) break;
      if (!vectors) {
        dims = rows[0]!.v.length;
        vectors = new Int8Array(n * dims);
      }
      for (const r of rows) {
        if (i >= n) break;
        vectors.set(new Int8Array(r.v.buffer, r.v.byteOffset, r.v.length), i * dims);
        rowids[i] = r.rowid;
        congress[i] = r.congress;
        i += 1;
      }
      after = rows.at(-1)!.rowid;
      await new Promise((r) => setImmediate(r));
    }
    if (!vectors) return;
    this.vectors = vectors.subarray(0, i * dims);
    this.vectorRowids = rowids.subarray(0, i);
    this.vectorCongress = congress.subarray(0, i);
    this.dims = dims;
  }

  meta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM bills').get() as { n: number }).n;
  }

  congresses(): number[] {
    return (this.db.prepare('SELECT DISTINCT congress FROM bills ORDER BY congress').all() as { congress: number }[]).map(
      (r) => r.congress,
    );
  }

  countsByCongress(): { congress: number; bills: number }[] {
    return this.db
      .prepare('SELECT congress, count(*) AS bills FROM bills GROUP BY congress ORDER BY congress')
      .all() as { congress: number; bills: number }[];
  }

  byId(id: string): IndexedBill | null {
    const r = this.db.prepare('SELECT * FROM bills WHERE id = ?').get(id) as BillRow | undefined;
    return r ? toBill(r) : null;
  }

  byRowids(rowids: number[]): Map<number, IndexedBill> {
    const out = new Map<number, IndexedBill>();
    if (rowids.length === 0) return out;
    const rows = this.db
      .prepare(`SELECT * FROM bills WHERE rowid IN (${rowids.map(() => '?').join(',')})`)
      .all(...rowids) as BillRow[];
    for (const r of rows) out.set(r.rowid, toBill(r));
    return out;
  }

  byNumber(type: BillType, number: number, congress?: number): IndexedBill[] {
    const rows = (
      congress
        ? this.db.prepare('SELECT * FROM bills WHERE type = ? AND number = ? AND congress = ?').all(type, number, congress)
        : this.db.prepare('SELECT * FROM bills WHERE type = ? AND number = ?').all(type, number)
    ) as BillRow[];
    return rows.map(toBill);
  }

  /** Bills whose short or display title, normalised, equals one of the given phrases. */
  byNames(norms: string[]): { norm: string; bill: IndexedBill }[] {
    if (norms.length === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT n.norm AS norm, b.* FROM names n JOIN bills b ON b.rowid = n.bill WHERE n.norm IN (${norms.map(() => '?').join(',')})`,
      )
      .all(...norms) as (BillRow & { norm: string })[];
    return rows.map((r) => ({ norm: r.norm, bill: toBill(r) }));
  }

  /** BM25 over titles, subjects and summaries. Lower bm25() is better; returned scores are negated. */
  bm25(match: string, opts: { congress?: number; limit?: number } = {}): { rowid: number; score: number }[] {
    const { congress, limit = 60 } = opts;
    const sql = `SELECT b.rowid AS rowid, -bm25(bills_fts, 8.0, 8.0, 3.0, 2.0, 1.0) AS score
      FROM bills_fts JOIN bills b ON b.rowid = bills_fts.rowid
      WHERE bills_fts MATCH ? ${congress ? 'AND b.congress = ?' : ''}
      ORDER BY bm25(bills_fts, 8.0, 8.0, 3.0, 2.0, 1.0) LIMIT ?`;
    const args: (string | number)[] = congress ? [match, congress, limit] : [match, limit];
    return this.db.prepare(sql).all(...args) as { rowid: number; score: number }[];
  }

  /** Brute-force cosine similarity over all bill vectors; fast at this size. */
  nearest(q: Float32Array, opts: { congress?: number; limit?: number } = {}): { rowid: number; score: number }[] {
    const { congress, limit = 60 } = opts;
    const n = this.vectorRowids.length;
    if (n === 0 || q.length !== this.dims) return [];
    const scored: { rowid: number; score: number }[] = [];
    for (let i = 0; i < n; i += 1) {
      if (congress && this.vectorCongress[i] !== congress) continue;
      let dot = 0;
      const base = i * this.dims;
      for (let d = 0; d < this.dims; d += 1) dot += q[d]! * this.vectors[base + d]!;
      scored.push({ rowid: this.vectorRowids[i]!, score: dot / 127 });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  hasTable(name: string): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
  }

  person(bioguide: string): PersonRow | null {
    if (!this.hasTable('people')) return null;
    return (this.db.prepare('SELECT * FROM people WHERE bioguide = ?').get(bioguide) as PersonRow | undefined) ?? null;
  }

  /** Senate roll calls name senators by LIS id; this maps them to Bioguide ids. */
  bioguideByLis(lis: string[]): Map<string, string> {
    const out = new Map<string, string>();
    if (!this.hasTable('people') || lis.length === 0) return out;
    const rows = this.db
      .prepare(`SELECT lis, bioguide FROM people WHERE lis IN (${lis.map(() => '?').join(',')})`)
      .all(...lis) as { lis: string; bioguide: string }[];
    for (const r of rows) out.set(r.lis, r.bioguide);
    return out;
  }

  namesByBioguide(ids: string[]): Map<string, string> {
    const out = new Map<string, string>();
    if (!this.hasTable('people') || ids.length === 0) return out;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = this.db
        .prepare(`SELECT bioguide, name FROM people WHERE bioguide IN (${chunk.map(() => '?').join(',')})`)
        .all(...chunk) as { bioguide: string; name: string }[];
      for (const r of rows) out.set(r.bioguide, r.name);
    }
    return out;
  }

  /** The sitting senators for a state and the representative for one of its districts. */
  delegationFor(state: string, district: string): PersonRow[] {
    if (!this.hasTable('people')) return [];
    return this.db
      .prepare(
        "SELECT * FROM people WHERE current = 1 AND state = ? AND (chamber = 'Senate' OR district = ?) ORDER BY chamber DESC, name",
      )
      .all(state, district) as PersonRow[];
  }

  /** Members whose full name appears in a piece of text, such as an LD-203 honoree line. */
  membersNamedIn(text: string): { bioguide: string; name: string }[] {
    if (!this.hasTable('people')) return [];
    this.peopleNames ??= this.db.prepare('SELECT bioguide, name FROM people').all() as { bioguide: string; name: string }[];
    const t = text.toLowerCase();
    return this.peopleNames.filter((p) => p.name.length > 6 && t.includes(p.name.toLowerCase()));
  }

  private peopleNames: { bioguide: string; name: string }[] | null = null;

  searchPeople(q: string, limit = 12): PersonRow[] {
    if (!this.hasTable('people')) return [];
    const state = stateCode(q);
    if (state) {
      return this.db
        .prepare(
          "SELECT * FROM people WHERE state = ? AND current = 1 ORDER BY chamber DESC, CAST(district AS INTEGER), name",
        )
        .all(state) as PersonRow[];
    }
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 4);
    if (words.length === 0) return [];
    const where = words.map(() => 'lower(name) LIKE ?').join(' AND ');
    return this.db
      .prepare(`SELECT * FROM people WHERE ${where} ORDER BY current DESC, name LIMIT ?`)
      .all(...words.map((w) => `%${w}%`), limit) as PersonRow[];
  }

  committeesOf(bioguide: string): { code: string; name: string; chamber: string; parent: string | null; title: string | null }[] {
    if (!this.hasTable('committee_members')) return [];
    return this.db
      .prepare(
        'SELECT c.code, c.name, c.chamber, c.parent, m.title FROM committee_members m JOIN committees c ON c.code = m.code WHERE m.bioguide = ? ORDER BY c.parent IS NOT NULL, c.name',
      )
      .all(bioguide) as { code: string; name: string; chamber: string; parent: string | null; title: string | null }[];
  }

  sponsored(bioguide: string, limit = 30): { count: number; laws: number; passed: number; bills: IndexedBill[] } {
    const counts = this.db
      .prepare(
        "SELECT count(*) AS n, sum(status = 'Became law') AS laws, sum(status_rank >= 3) AS passed FROM bills WHERE json_extract(sponsor, '$.bioguideId') = ?",
      )
      .get(bioguide) as { n: number; laws: number | null; passed: number | null };
    const rows = this.db
      .prepare(
        "SELECT * FROM bills WHERE json_extract(sponsor, '$.bioguideId') = ? ORDER BY status_rank DESC, type IN ('hres', 'sres', 'hconres', 'sconres'), latest_action_date DESC LIMIT ?",
      )
      .all(bioguide, limit) as BillRow[];
    return { count: counts.n, laws: counts.laws ?? 0, passed: counts.passed ?? 0, bills: rows.map(toBill) };
  }

  /** Committee hearings and markups that took up the bill, oldest first. */
  meetingsFor(billId: string): MeetingRow[] {
    if (!this.hasTable('meeting_bills')) return [];
    return this.db
      .prepare(
        `SELECT m.event_id AS eventId, m.chamber, m.congress, m.date, m.type, m.status, m.title, m.committees, m.url, b.via
         FROM meeting_bills b JOIN meetings m ON m.event_id = b.event_id WHERE b.bill_id = ? ORDER BY m.date LIMIT 40`,
      )
      .all(billId) as MeetingRow[];
  }

  /** CRS reports that name the bill or the public law it became. */
  crsFor(billId: string, titleWords: string[] = []): CrsReport[] {
    if (!this.hasTable('crs_bills')) return [];
    const rows = this.db
      .prepare(
        `SELECT r.id, r.title, r.published, r.updated, r.status, r.kind, r.authors, r.summary, r.url, r.pdf, c.via,
                (SELECT count(*) FROM crs_bills x WHERE x.report_id = r.id) AS refs
         FROM crs_bills c JOIN crs_reports r ON r.id = c.report_id WHERE c.bill_id = ?`,
      )
      .all(billId) as (CrsReport & { refs: number })[];
    // Reports about this bill first: those whose title shares the bill's words, then those that name fewest bills.
    const score = (r: CrsReport) => titleWords.filter((w) => `${r.title} ${r.summary ?? ''}`.toLowerCase().includes(w)).length;
    return rows
      .sort((a, b) => score(b) - score(a) || a.refs - b.refs || (b.updated ?? '').localeCompare(a.updated ?? ''))
      .slice(0, 40);
  }

  /** A member's votes on passing bills and resolutions, with counts by how they voted. */
  memberVotes(
    bioguide: string,
    opts: { cast: 0 | 1 | 2 | 3 | 4; offset: number; limit: number },
  ): { counts: { all: number; yea: number; nay: number; present: number; missed: number }; rows: MemberVoteRow[] } | null {
    if (!this.hasTable('member_votes')) return null;
    const c = this.db
      .prepare(
        `SELECT count(*) AS n, sum("cast" = 1) AS yea, sum("cast" = 2) AS nay, sum("cast" = 3) AS present, sum("cast" = 4) AS missed
         FROM member_votes WHERE bioguide = ?`,
      )
      .get(bioguide) as { n: number; yea: number | null; nay: number | null; present: number | null; missed: number | null };
    const rows = this.db
      .prepare(
        `SELECT r.chamber, r.congress, r.session, r.roll, r.date, r.bill_id AS billId, r.question, r.result, r.yea, r.nay, v."cast" AS "cast",
                b.citation, b.title
         FROM member_votes v JOIN roll_calls r ON r.key = v.roll_key LEFT JOIN bills b ON b.id = r.bill_id
         WHERE v.bioguide = ? ${opts.cast ? 'AND v."cast" = ?' : ''}
         ORDER BY r.date DESC, r.roll DESC LIMIT ? OFFSET ?`,
      )
      .all(...(opts.cast ? [bioguide, opts.cast] : [bioguide]), opts.limit, opts.offset) as MemberVoteRow[];
    return { counts: { all: c.n, yea: c.yea ?? 0, nay: c.nay ?? 0, present: c.present ?? 0, missed: c.missed ?? 0 }, rows };
  }

  /** One page of a member's sponsored bills, filtered by kind and policy area, with counts by area. */
  sponsoredPage(
    bioguide: string,
    opts: { kind: 'all' | 'bills' | 'resolutions'; area: string | null; offset: number; limit: number },
  ): { total: number; areas: { area: string; count: number }[]; bills: IndexedBill[] } {
    const RES = "type IN ('hres', 'sres', 'hconres', 'sconres')";
    const kindSql = opts.kind === 'bills' ? `AND NOT ${RES}` : opts.kind === 'resolutions' ? `AND ${RES}` : '';
    const base = `FROM bills WHERE json_extract(sponsor, '$.bioguideId') = ? ${kindSql}`;
    const areas = this.db
      .prepare(`SELECT policy_area AS area, count(*) AS count ${base} GROUP BY policy_area ORDER BY count DESC`)
      .all(bioguide) as { area: string; count: number }[];
    const areaSql = opts.area !== null ? 'AND policy_area = ?' : '';
    const args = opts.area !== null ? [bioguide, opts.area] : [bioguide];
    const total = (this.db.prepare(`SELECT count(*) AS n ${base} ${areaSql}`).get(...args) as { n: number }).n;
    const rows = this.db
      .prepare(`SELECT * ${base} ${areaSql} ORDER BY status_rank DESC, ${RES}, latest_action_date DESC LIMIT ? OFFSET ?`)
      .all(...args, opts.limit, opts.offset) as BillRow[];
    return { total, areas: areas.map((a) => ({ area: a.area || 'No policy area assigned', count: a.count })), bills: rows.map(toBill) };
  }

  /** Committees and PACs that gave directly to a candidate's campaign committee in one cycle (FEC 24K). */
  committeeGifts(candIds: string[], cycle: number, limit = 15): { cmteId: string; name: string; connectedOrg: string | null; total: number; count: number }[] {
    if (!this.hasTable('member_pacs') || candIds.length === 0) return [];
    return (
      this.db
        .prepare(
          `SELECT p.cmte_id AS cmteId, coalesce(f.name, p.cmte_id) AS name, f.connected_org AS connectedOrg, sum(p.total) AS total, sum(p.n) AS count
           FROM member_pacs p LEFT JOIN fec_committees f ON f.cmte_id = p.cmte_id
           WHERE p.cycle = ? AND p.cand_id IN (${candIds.map(() => '?').join(',')})
           GROUP BY p.cmte_id HAVING sum(p.total) > 0 ORDER BY total DESC LIMIT ?`,
        )
        .all(cycle, ...candIds, limit) as { cmteId: string; name: string; connectedOrg: string | null; total: number; count: number }[]
    );
  }

  memberCount(): number {
    if (!this.hasTable('people')) return 0;
    return (this.db.prepare('SELECT count(*) AS n FROM people').get() as { n: number }).n;
  }

  fecCycles(): number[] {
    return (this.db.prepare('SELECT DISTINCT cycle FROM fec_totals ORDER BY cycle DESC').all() as { cycle: number }[]).map((r) => r.cycle);
  }

  member(bioguide: string): { name: string; fecIds: string[] } | null {
    const r = this.db.prepare('SELECT name, fec_ids FROM members WHERE bioguide = ?').get(bioguide) as
      | { name: string; fec_ids: string }
      | undefined;
    return r ? { name: r.name, fecIds: JSON.parse(r.fec_ids) as string[] } : null;
  }

  fecTotals(candIds: string[], cycle: number): FecTotals[] {
    if (candIds.length === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM fec_totals WHERE cycle = ? AND cand_id IN (${candIds.map(() => '?').join(',')})`,
      )
      .all(cycle, ...candIds) as {
      cand_id: string;
      cycle: number;
      receipts: number | null;
      indiv: number | null;
      pac: number | null;
      party: number | null;
      self: number | null;
      coverage_end: string | null;
    }[];
    return rows.map((r) => ({
      candId: r.cand_id,
      cycle: r.cycle,
      receipts: r.receipts,
      indiv: r.indiv,
      pac: r.pac,
      party: r.party,
      self: r.self,
      coverageEnd: r.coverage_end,
    }));
  }
}
