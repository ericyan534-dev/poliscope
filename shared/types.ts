// The contract between the PoliScope server and its web client.

export type BillType = 'hr' | 's' | 'hjres' | 'sjres' | 'hconres' | 'sconres' | 'hres' | 'sres';

export interface Member {
  bioguideId: string;
  name: string;
  party: string;
  state: string;
  district?: string;
}

export interface Cosponsor extends Member {
  date: string;
  original: boolean;
}

export type BillStatus =
  | 'Introduced'
  | 'Passed House'
  | 'Passed Senate'
  | 'Passed both chambers'
  | 'Became law'
  | 'Vetoed';

/** One row of the search index. */
export interface BillSummary {
  id: string; // "117-hr-5376"
  congress: number;
  type: BillType;
  number: number;
  citation: string; // "H.R. 5376"
  title: string;
  officialTitle: string;
  sponsor: Member | null;
  cosponsorCount: number;
  policyArea: string;
  introduced: string;
  latestAction: { date: string; text: string } | null;
  status: BillStatus;
  law: string | null; // "117-169"
  summary: string;
  url: string; // congress.gov bill page
}

export interface Action {
  date: string;
  text: string;
  chamber: 'House' | 'Senate' | null;
  vote: { chamber: string; roll: number; url: string } | null;
}

export interface TextVersion {
  code: string; // "eh", "eas", "publ"
  label: string; // "Engrossed in House"
  date: string | null;
  xmlUrl: string;
  url: string; // human-readable govinfo page
}

export interface Amendment {
  id: string; // "117-samdt-5488"
  label: string; // "S.Amdt. 5488"
  purpose: string;
  sponsor: string;
  chamber: string;
  date: string;
  latestAction: string;
  url: string;
}

export interface BillDetail extends BillSummary {
  shortTitles: string[];
  subjects: string[];
  cosponsors: Cosponsor[];
  actions: Action[];
  versions: TextVersion[];
  amendments: Amendment[];
  summaryUrl: string;
  actionsUrl: string;
  cosponsorsUrl: string;
  source: { billStatusUrl: string; fetched: string; freshness: string | null };
}

export interface SectionRef {
  key: string;
  num: string;
  heading: string;
  path: string; // "Title I > Subtitle A"
}

export interface ChangedSection extends SectionRef {
  status: 'added' | 'removed' | 'changed';
  fromKey?: string;
  wordsAdded?: number;
  wordsRemoved?: number;
}

export interface VersionChange {
  from: string; // version code
  to: string;
  fromLabel: string;
  toLabel: string;
  counts: { added: number; removed: number; changed: number; unchanged: number };
  sectionsFrom: number;
  sectionsTo: number;
  /** Groups of changed sections by top-level division of the later version. */
  sections: ChangedSection[];
  /** Actions recorded between the two versions: votes, adopted amendments. */
  between: Action[];
  amendmentsAdopted: Amendment[];
}

export interface VersionsReport {
  billId: string;
  versions: TextVersion[];
  changes: VersionChange[];
}

export interface DiffOp {
  op: 'eq' | 'ins' | 'del';
  text: string;
}

export interface SectionDiff {
  billId: string;
  from: string;
  to: string;
  heading: string;
  status: 'added' | 'removed' | 'changed' | 'unchanged';
  ops: DiffOp[];
  fromUrl: string;
  toUrl: string;
}

export interface LobbyingClient {
  client: string;
  registrants: string[];
  filings: { uuid: string; year: number; period: string; filer: string; amount: number | null; url: string }[];
  total: number;
}

export interface FinanceRow {
  member: Member;
  role: 'Sponsor' | 'Cosponsor';
  candidateId: string | null;
  cycle: number;
  receipts: number | null;
  individual: number | null;
  pac: number | null;
  party: number | null;
  self: number | null;
  url: string | null;
  source: 'OpenFEC API' | 'FEC bulk summary' | 'none';
}

export interface InfluenceReport {
  billId: string;
  lobbying: {
    available: boolean;
    note: string | null;
    years: number[];
    filingCount: number;
    /** False when lda.gov was too slow to send every page this time; the cache fills in on the next visit. */
    complete: boolean;
    clients: LobbyingClient[];
  };
  finance: { cycle: number; rows: FinanceRow[] };
}

export type PassageKind =
  | 'summary'
  | 'version'
  | 'change'
  | 'section'
  | 'actions'
  | 'cosponsors'
  | 'lobbying'
  | 'finance'
  | 'bill';

export interface Passage {
  n: number;
  kind: PassageKind;
  label: string;
  url: string;
  text: string;
}

export interface Citation {
  n: number;
  label: string;
  url: string;
}

export type Intent = 'bill' | 'topic' | 'advice' | 'unknown';

export type StepId =
  | 'route'
  | 'resolve'
  | 'record'
  | 'versions'
  | 'influence'
  | 'search'
  | 'retrieve'
  | 'compose'
  | 'verify';

export interface AskContext {
  billId?: string;
  history?: { q: string; a: string }[];
}

export type AskEvent =
  | { type: 'step'; id: StepId; label: string; state: 'start' | 'done'; detail?: string }
  | { type: 'bill'; bill: BillSummary }
  | { type: 'bills'; bills: (BillSummary & { why: string })[] }
  | { type: 'passages'; passages: Passage[] }
  | { type: 'sentence'; text: string; para?: boolean }
  | { type: 'answer'; text: string; citations: Citation[]; mode: 'model' | 'record' | 'declined'; note?: string }
  | { type: 'offer'; options: string[] }
  | { type: 'error'; code: 'rate_limited' | 'budget' | 'off' | 'bad_input' | 'upstream' | 'internal'; message: string }
  | { type: 'done'; intent: Intent; billId?: string };

/** Public status. It names no model or vendor; operational detail stays in the server logs. */
export interface StatusReport {
  name: 'PoliScope';
  version: string;
  ok: boolean;
  corpus: { bills: number; congresses: number[]; byCongress: { congress: number; bills: number }[]; builtAt: string | null };
}

export interface FeaturedRun {
  slug: string;
  title: string;
  turns: { question: string; context?: AskContext; events: AskEvent[] }[];
  recordedAt: string;
}
