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

export interface RollCallMember {
  /** Bioguide id in the House; LIS id in the Senate, replaced by the Bioguide id where known. */
  id: string;
  name: string;
  party: string;
  state: string;
  vote: string;
}

export interface RollCall {
  chamber: 'House' | 'Senate';
  congress: number;
  session: string;
  roll: number;
  date: string;
  question: string;
  result: string;
  description: string;
  byParty: { party: string; yea: number; nay: number; present: number; notVoting: number }[];
  overall: { yea: number; nay: number; present: number; notVoting: number };
  tieBreaker: string | null;
  members: RollCallMember[];
  /** The chamber's own page for the vote. */
  url: string;
  source: string;
}

export interface MemberProfile {
  bioguide: string;
  name: string;
  party: string | null;
  state: string | null;
  district: string | null;
  chamber: string | null;
  current: boolean;
  terms: { type: 'rep' | 'sen'; start: string; end: string; state: string; district: number | null; party: string | null }[];
  servedSince: string | null;
  servedUntil: string | null;
  committees: { code: string; name: string; chamber: string; parent: string | null; title: string | null }[];
  sponsored: { count: number; laws: number; passed: number; bills: BillSummary[] };
  money: {
    totals: { cycle: number; candId: string; receipts: number | null; individual: number | null; pac: number | null; party: number | null; self: number | null; url: string }[];
    cycle: number | null;
    /** Direct contributions from committees to the campaign (FEC 24K), per committee; joint fundraising transfers included. */
    gifts: { cmteId: string; name: string; connectedOrg: string | null; total: number; count: number }[];
  };
  links: { bioguide: string; fec: string | null };
}

export interface Ld203Summary {
  registrant: string;
  year: number;
  /** LD-203 reports filed (by the firm and by each of its lobbyists). */
  reports: number;
  reportsWithContributions: number;
  contributions: number;
  /** Contributions are separate payments, so this is a real sum. */
  total: number;
  payees: { payee: string; honorees: string[]; total: number; count: number; reportUrl: string; members?: { bioguide: string; name: string }[] }[];
  /** Who in the firm made the contributions: the firm's own report and each lobbyist's. */
  filers: { filer: string; isFirm: boolean; total: number; count: number; reportUrl: string }[];
  complete: boolean;
}

export interface OrgHit {
  name: string;
  /** lda.gov keeps one client record per lobbying firm relationship. */
  ids: number[];
  description: string | null;
  state: string | null;
}

export interface OrgProfile {
  name: string;
  years: number[];
  complete: boolean;
  filingCount: number;
  /** Sums as filed per year; a firm's income and the client's own expenses can overlap. */
  byYear: { year: number; filings: number; total: number }[];
  issues: { issue: string; count: number }[];
  /** `matched` is false when the report gives a number only and no words of the bill's title. */
  bills: { id: string; filings: number; years: number[]; title?: string; citation?: string; matched?: boolean; context?: string }[];
  registrants: { name: string; filings: number }[];
  recent: { year: number; period: string; registrant: string; amount: number | null; url: string }[];
}

export interface RulesReport {
  law: string;
  /** Every Federal Register document that cites the law: rules, proposed rules and notices. */
  mentions: number;
  finalRules: number;
  proposedRules: number;
  rules: { title: string; type: string; date: string; agency: string; url: string; number: string }[];
  searchUrl: string;
}

export interface CommitteeActivity {
  name: string;
  chamber: string;
  code: string;
  activities: { name: string; date: string }[];
}

export interface CommitteeReport {
  citation: string;
  url: string;
}

export interface CostEstimate {
  title: string;
  date: string;
  description: string;
  url: string;
}

export interface BillDetail extends BillSummary {
  committees: CommitteeActivity[];
  reports: CommitteeReport[];
  costEstimates: CostEstimate[];
  /** Companion, identical and related bills as BILLSTATUS records them, with who identified the link. */
  /** Set on the page's copy of the record: how many summary paragraphs and amendments the full record holds. */
  summaryParagraphs?: number;
  amendmentCount?: number;
  relatedCount?: number;
  relatedBills: { id: string; congress: number; citation: string; title: string; relationships: string[]; latestAction: { date: string; text: string } }[];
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
  /** lda.gov's id for this client, for its organisation page. */
  clientId: number | null;
  registrants: string[];
  /** lda.gov's registrant ids, in the same order as `registrants`. */
  registrantIds: (number | null)[];
  /** The bill's titles that this client's filings use. */
  titlesUsed: string[];
  /** Lobbyists named on the filings' activities that mention the bill; a covered position is a former government post. */
  lobbyists: { name: string; coveredPosition: string | null }[];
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
    /** How the filings named the bill: which of its own titles their issue text uses. Counts are filings. */
    titles: { title: string; filings: number }[];
    /** Filings that give the number without any of the bill's titles, with samples of their wording. */
    otherWording: { filings: number; samples: { text: string; filings: number }[] };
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
  corpus: {
    bills: number;
    congresses: number[];
    byCongress: { congress: number; bills: number }[];
    builtAt: string | null;
    members: number;
    fecCycles: number[];
  };
}

export interface FeaturedRun {
  slug: string;
  title: string;
  turns: { question: string; context?: AskContext; events: AskEvent[] }[];
  recordedAt: string;
}
