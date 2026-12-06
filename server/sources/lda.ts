// Senate Lobbying Disclosure Act filings (lda.gov API v1) whose issue descriptions name a bill.
import { z } from 'zod';
import type { BillType, LobbyingClient, Ld203Summary, OrgHit, OrgProfile } from '../../shared/types.ts';
import { getJson } from '../lib/http.ts';

const Filing = z.object({
  filing_uuid: z.string(),
  filing_year: z.number(),
  filing_period_display: z.string().nullable().optional(),
  filing_type_display: z.string().nullable().optional(),
  filing_document_url: z.string(),
  income: z.string().nullable(),
  expenses: z.string().nullable(),
  registrant: z.object({ id: z.number().optional(), name: z.string() }),
  client: z.object({ id: z.number().optional(), name: z.string() }),
  lobbying_activities: z.array(
    z.object({
      description: z.string().nullable(),
      general_issue_code: z.string().nullable().optional(),
      general_issue_code_display: z.string().nullable().optional(),
      lobbyists: z
        .array(
          z.object({
            lobbyist: z.object({ first_name: z.string().nullable(), last_name: z.string().nullable() }).nullable(),
            covered_position: z.string().nullable().optional(),
          }),
        )
        .default([]),
    }),
  ),
});

const Page = z.object({ count: z.number(), next: z.string().nullable(), results: z.array(Filing) });

type FilingT = z.infer<typeof Filing>;

const SPELLINGS: Record<BillType, string> = {
  hr: 'H\\.?\\s?R\\.?',
  s: 'S\\.?',
  hjres: 'H\\.?\\s?J\\.?\\s?Res\\.?',
  sjres: 'S\\.?\\s?J\\.?\\s?Res\\.?',
  hconres: 'H\\.?\\s?Con\\.?\\s?Res\\.?',
  sconres: 'S\\.?\\s?Con\\.?\\s?Res\\.?',
  hres: 'H\\.?\\s?Res\\.?',
  sres: 'S\\.?\\s?Res\\.?',
};

/** True when a filing's issue text names the bill itself, as opposed to a different bill sharing digits. */
export function mentionsBill(description: string, type: BillType, number: number): boolean {
  const re = new RegExp(`(?<![A-Za-z.])${SPELLINGS[type]}\\s?${number}(?!\\d)`, 'i');
  return re.test(description);
}

/** Years in which a Congress sits: the 118th is 2023 and 2024. */
export function congressYears(congress: number): number[] {
  const first = 1789 + (congress - 1) * 2;
  return [first, first + 1];
}

export function filingAmount(f: Pick<FilingT, 'income' | 'expenses'>): number | null {
  const v = f.income ?? f.expenses;
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Lobbyists named on the activities that mention the bill, with any former government post they disclosed. */
function lobbyistsOn(f: FilingT, bill?: { type: BillType; number: number }): { name: string; coveredPosition: string | null }[] {
  const acts = bill
    ? f.lobbying_activities.filter((a) => a.description && mentionsBill(a.description, bill.type, bill.number))
    : f.lobbying_activities;
  return acts.flatMap((a) =>
    a.lobbyists
      .filter((l) => l.lobbyist)
      .map((l) => ({
        name: titleCase(`${l.lobbyist!.first_name ?? ''} ${l.lobbyist!.last_name ?? ''}`.trim()),
        coveredPosition: l.covered_position && l.covered_position.trim() ? l.covered_position.trim() : null,
      })),
  );
}

export function groupByClient(
  filings: FilingT[],
  bill?: { type: BillType; number: number },
  titlesOf?: Map<string, string[]>,
): LobbyingClient[] {
  const byClient = new Map<string, LobbyingClient>();
  for (const f of filings) {
    const key = f.client.name.trim().toUpperCase();
    const entry =
      byClient.get(key) ??
      ({ client: titleCase(f.client.name), clientId: f.client.id ?? null, registrants: [], registrantIds: [], lobbyists: [], titlesUsed: [], filings: [], total: 0 } as LobbyingClient);
    const registrant = titleCase(f.registrant.name);
    if (!entry.registrants.includes(registrant)) {
      entry.registrants.push(registrant);
      entry.registrantIds.push(f.registrant.id ?? null);
    }
    for (const l of lobbyistsOn(f, bill)) {
      if (!entry.lobbyists.some((x) => x.name === l.name)) entry.lobbyists.push(l);
    }
    for (const t of titlesOf?.get(f.filing_uuid) ?? []) if (!entry.titlesUsed.includes(t)) entry.titlesUsed.push(t);
    const amount = filingAmount(f);
    entry.filings.push({
      uuid: f.filing_uuid,
      year: f.filing_year,
      period: f.filing_period_display ?? f.filing_type_display ?? '',
      filer: registrant,
      amount,
      url: f.filing_document_url,
    });
    entry.total += amount ?? 0;
    byClient.set(key, entry);
  }
  return Array.from(byClient.values()).sort((a, b) => b.total - a.total || b.filings.length - a.filings.length);
}


/**
 * Names arrive in capitals. A one-word name of up to five letters (AARP) and any word without a vowel (NRCC, K&L)
 * keep their capitals, since they are acronyms; every other word takes title case.
 */
export function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s.trim();
  const words = s.trim().split(/\s+/).filter(Boolean);
  const single = words.length === 1;
  return s
    .trim()
    .split(/(\s+|-|\/|\()/)
    .map((w, i) => {
      const bare = w.replace(/[^A-Z&]/g, '');
      if (bare.length >= 2 && ((single && bare.length <= 5) || !/[AEIOU]/.test(bare))) return w;
      const lower = w.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
      return i > 0 && /^(Of|And|The|For|To|In|On|At|By)$/.test(lower) ? lower.toLowerCase() : lower;
    })
    .join('')
    .replace(/\b(Llc|Lp|Llp|Usa|Pac|Ii|Iii|Inc)\b/g, (w) => (w === 'Inc' ? w : w.toUpperCase()));
}

export interface LdaResult {
  filings: FilingT[];
  years: number[];
  /** Reports lda.gov says exist across the years searched, and whether every page arrived before the deadline. */
  reported: number;
  complete: boolean;
}

const MAX_PAGES = 10;
const CONCURRENCY = 2;

/** Runs tasks with at most `limit` in flight. */
async function pooled<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]!();
      }
    }),
  );
  return out;
}

export async function lobbyingFor(
  bill: { type: BillType; number: number; congress: number; citation: string },
  apiKey: string | undefined,
  now: Date = new Date(),
  budgetMs = 12_000,
): Promise<LdaResult> {
  const deadline = Date.now() + budgetMs;
  const years = congressYears(bill.congress);
  const headers: Record<string, string> = apiKey ? { authorization: `Token ${apiKey}` } : {};
  const seen = new Map<string, FilingT>();
  const keep = (data: z.infer<typeof Page>) => {
    for (const f of data.results) {
      if (f.lobbying_activities.some((a) => a.description && mentionsBill(a.description, bill.type, bill.number))) {
        seen.set(f.filing_uuid, f);
      }
    }
  };
  // Filings for a year long past are settled; last year's may still be amended; this year's change daily.
  const DAY = 24 * 3600_000;
  const ttlFor = (year: number) => (year <= now.getUTCFullYear() - 2 ? 365 * DAY : year < now.getUTCFullYear() ? 30 * DAY : DAY);

  // The first page of each year says how many filings there are; the rest are then fetched side by side.
  const firsts = await Promise.all(
    years.map(async (year) => {
      const url = `https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=${encodeURIComponent(bill.citation)}&filing_year=${year}&page_size=25`;
      const data: z.infer<typeof Page> = await getJson(url, Page, { ttlMs: ttlFor(year), timeoutMs: 20_000, headers, retries: 3 });
      return { year, data };
    }),
  );
  const rest: (() => Promise<z.infer<typeof Page> | null>)[] = [];
  for (const { year, data } of firsts) {
    keep(data);
    if (!data.next || new URL(data.next).host !== 'lda.gov') continue;
    const pages = Math.min(MAX_PAGES, Math.ceil(data.count / Math.max(1, data.results.length)));
    for (let k = 2; k <= pages; k += 1) {
      // Built from the server's own next link, so the address is exactly the one it hands out.
      const url = data.next.replace(/([?&])page=\d+/, `$1page=${k}`);
      // A page that cannot arrive before the deadline is left for the next visit, when the cache has more.
      rest.push(async () => {
        const left = deadline - Date.now();
        if (left < 500) return null;
        const timer = new Promise<null>((r) => setTimeout(() => r(null), left));
        return Promise.race([getJson(url, Page, { ttlMs: ttlFor(year), timeoutMs: 20_000, headers, retries: 3 }).catch(() => null), timer]);
      });
    }
  }
  const pages = await pooled(rest, CONCURRENCY);
  for (const data of pages) if (data) keep(data);
  const reported = firsts.reduce((n, f) => n + f.data.count, 0);
  return { filings: Array.from(seen.values()), years, reported, complete: pages.every((p) => p !== null) };
}

// ---------- Time budgets ----------

export const LATE = Symbol('late');

/** Resolves with the value, or with LATE once the deadline passes; the work itself carries on and fills the cache. */
export function within<T>(work: Promise<T>, deadline: number): Promise<T | typeof LATE> {
  const left = deadline - Date.now();
  if (left <= 0) {
    work.catch(() => undefined);
    return Promise.resolve(LATE);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(LATE), left);
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

// ---------- LD-203 contribution reports ----------

const ContributionReport = z.object({
  filing_uuid: z.string(),
  filing_year: z.number(),
  filing_period_display: z.string().nullable().optional(),
  filing_document_url: z.string(),
  no_contributions: z.boolean().nullable().optional(),
  lobbyist: z.object({ first_name: z.string().nullable(), last_name: z.string().nullable() }).nullable().optional(),
  registrant: z.object({ id: z.number(), name: z.string() }),
  contribution_items: z
    .array(
      z.object({
        contribution_type_display: z.string().nullable().optional(),
        contributor_name: z.string().nullable().optional(),
        payee_name: z.string().nullable().optional(),
        honoree_name: z.string().nullable().optional(),
        amount: z.string().nullable().optional(),
        date: z.string().nullable().optional(),
      }),
    )
    .default([]),
});
const ContributionPage = z.object({ count: z.number(), next: z.string().nullable(), results: z.array(ContributionReport) });

/** Folds LD-203 reports into contributions by payee. Each item is a separate contribution, so totals are real sums. */
export function summariseContributions(registrant: string, year: number, reports: z.infer<typeof ContributionReport>[], complete: boolean): Ld203Summary {
  const byPayee = new Map<string, Ld203Summary['payees'][number]>();
  const byFiler = new Map<string, Ld203Summary['filers'][number]>();
  let items = 0;
  for (const r of reports) {
    const filer = r.lobbyist ? titleCase(`${r.lobbyist.first_name ?? ''} ${r.lobbyist.last_name ?? ''}`.trim()) : 'The firm itself';
    const fr = byFiler.get(filer) ?? { filer, isFirm: !r.lobbyist, total: 0, count: 0, reportUrl: r.filing_document_url };
    for (const it of r.contribution_items) {
      fr.total += Number(it.amount ?? 0) || 0;
      fr.count += 1;
    }
    if (r.contribution_items.length > 0) byFiler.set(filer, fr);
    for (const it of r.contribution_items) {
      const payee = titleCase((it.payee_name ?? '').trim() || 'Unnamed payee');
      const amount = Number(it.amount ?? 0) || 0;
      items += 1;
      const row = byPayee.get(payee) ?? { payee, honorees: [], total: 0, count: 0, reportUrl: r.filing_document_url };
      row.total += amount;
      row.count += 1;
      const honoree = (it.honoree_name ?? '').trim();
      if (honoree && !row.honorees.includes(honoree) && row.honorees.length < 4) row.honorees.push(honoree);
      byPayee.set(payee, row);
    }
  }
  const payees = Array.from(byPayee.values()).sort((a, b) => b.total - a.total);
  return {
    registrant: titleCase(registrant),
    year,
    reports: reports.length,
    reportsWithContributions: reports.filter((r) => r.contribution_items.length > 0).length,
    contributions: items,
    total: payees.reduce((n, p) => n + p.total, 0),
    payees: payees.slice(0, 25),
    filers: Array.from(byFiler.values()).sort((a, b) => b.total - a.total).slice(0, 40),
    complete,
  };
}

/** The years from 2008 on in which a registrant filed LD-203 reports, checked at two requests at a time. */
export async function contributionYears(registrantId: number, apiKey: string | undefined, now = new Date()): Promise<{ year: number; reports: number }[]> {
  const headers: Record<string, string> = apiKey ? { authorization: `Token ${apiKey}` } : {};
  const thisYear = now.getUTCFullYear();
  const years = Array.from({ length: 8 }, (_, i) => thisYear - i).filter((y) => y >= 2008);
  const counted = await pooled(
    years.map((year) => async () => {
      const ttl = year < thisYear ? 30 * 24 * 3600_000 : 24 * 3600_000;
      const url = `https://lda.gov/api/v1/contributions/?registrant_id=${registrantId}&filing_year=${year}&page_size=1`;
      const data = await getJson(url, z.object({ count: z.number() }), { ttlMs: ttl, timeoutMs: 10_000, headers, retries: 3 });
      return { year, reports: data.count };
    }),
    2,
  );
  return counted.filter((c) => c.reports > 0);
}

/** A registrant's LD-203 reports for one year (the firm's and each of its lobbyists'), within the time budget. */
export async function contributionsFor(registrantId: number, year: number, apiKey: string | undefined, budgetMs = 8_000): Promise<Ld203Summary> {
  const deadline = Date.now() + budgetMs;
  const headers: Record<string, string> = apiKey ? { authorization: `Token ${apiKey}` } : {};
  const ttl = year < new Date().getUTCFullYear() ? 30 * 24 * 3600_000 : 24 * 3600_000;
  const reports: z.infer<typeof ContributionReport>[] = [];
  let url: string | null = `https://lda.gov/api/v1/contributions/?registrant_id=${registrantId}&filing_year=${year}&page_size=25`;
  let name = '';
  let complete = true;
  for (let page = 0; url && page < 8; page += 1) {
    if (Date.now() > deadline) {
      complete = false;
      break;
    }
    // A page still on its way when time runs out keeps loading into the cache for the next visit.
    const data: z.infer<typeof ContributionPage> | typeof LATE = await within(getJson(url, ContributionPage, { ttlMs: ttl, timeoutMs: 15_000, headers, retries: 3 }), deadline);
    if (data === LATE) {
      complete = false;
      break;
    }
    reports.push(...data.results);
    name ||= data.results[0]?.registrant.name ?? '';
    url = data.next && new URL(data.next).host === 'lda.gov' ? data.next : null;
  }
  if (url) complete = false;
  return summariseContributions(name, year, reports, complete);
}

// ---------- Organisations (lobbying clients) ----------

const ClientPage = z.object({
  count: z.number(),
  results: z.array(z.object({ id: z.number(), name: z.string(), state_display: z.string().nullable().optional(), general_description: z.string().nullable().optional() })),
});

export async function searchClients(name: string, apiKey: string | undefined): Promise<OrgHit[]> {
  const headers: Record<string, string> = apiKey ? { authorization: `Token ${apiKey}` } : {};
  const url = `https://lda.gov/api/v1/clients/?client_name=${encodeURIComponent(name)}&page_size=25`;
  const data = await getJson(url, ClientPage, { ttlMs: 7 * 24 * 3600_000, timeoutMs: 10_000, headers, retries: 2 });
  // lda.gov keeps one client record per registrant relationship; the same name appears many times.
  const byName = new Map<string, OrgHit>();
  for (const c of data.results) {
    const key = c.name.trim().toUpperCase();
    const hit = byName.get(key) ?? { name: titleCase(c.name), ids: [], description: c.general_description ?? null, state: c.state_display ?? null };
    hit.ids.push(c.id);
    byName.set(key, hit);
  }
  return Array.from(byName.values()).slice(0, 10);
}

const BILL_MENTION = /\b(H\.?\s?R\.?|S\.|H\.?\s?J\.?\s?Res\.?|S\.?\s?J\.?\s?Res\.?|H\.?\s?Res\.?|S\.?\s?Res\.?|H\.?\s?Con\.?\s?Res\.?|S\.?\s?Con\.?\s?Res\.?)\s?(\d{1,5})\b/gi;

const TYPE_OF: [RegExp, BillType][] = [
  [/^H\.?\s?Con/i, 'hconres'],
  [/^S\.?\s?Con/i, 'sconres'],
  [/^H\.?\s?J/i, 'hjres'],
  [/^S\.?\s?J/i, 'sjres'],
  [/^H\.?\s?Res/i, 'hres'],
  [/^S\.?\s?Res/i, 'sres'],
  [/^H\.?\s?R/i, 'hr'],
  [/^S/i, 's'],
];

/** Bill numbers written in lobbying issue text, as "117-hr-5376" ids for the Congress sitting that year. */
export function billsMentioned(text: string, year: number): string[] {
  const congress = Math.floor((year - 1789) / 2) + 1;
  const out = new Set<string>();
  for (const m of text.matchAll(BILL_MENTION)) {
    const type = TYPE_OF.find(([re]) => re.test(m[1]!))?.[1];
    if (type) out.add(`${congress}-${type}-${Number(m[2])}`);
  }
  return Array.from(out);
}

/** What one organisation lobbied on: filings across the years asked, by year, issue and bill named. */
export async function orgProfile(name: string, years: number[], apiKey: string | undefined, budgetMs = 12_000): Promise<OrgProfileRaw> {
  const deadline = Date.now() + budgetMs;
  const headers: Record<string, string> = apiKey ? { authorization: `Token ${apiKey}` } : {};
  const filings: FilingT[] = [];
  let complete = true;
  await Promise.all(
    years.map(async (year) => {
      const ttl = year < new Date().getUTCFullYear() ? 30 * 24 * 3600_000 : 24 * 3600_000;
      let url: string | null = `https://lda.gov/api/v1/filings/?client_name=${encodeURIComponent(name)}&filing_year=${year}&page_size=25`;
      for (let page = 0; url && page < 4; page += 1) {
        if (Date.now() > deadline) {
          complete = false;
          return;
        }
        const data: z.infer<typeof Page> | typeof LATE = await within(getJson(url, Page, { ttlMs: ttl, timeoutMs: 15_000, headers, retries: 3 }), deadline);
        if (data === LATE) {
          complete = false;
          return;
        }
        filings.push(...data.results.filter((f) => f.client.name.trim().toUpperCase() === name.trim().toUpperCase()));
        url = data.next && new URL(data.next).host === 'lda.gov' ? data.next : null;
      }
      if (url) complete = false;
    }),
  );
  return { name, years, filings, complete };
}

export interface OrgProfileRaw {
  name: string;
  years: number[];
  filings: FilingT[];
  complete: boolean;
}

export function summariseOrg(raw: OrgProfileRaw): OrgProfile {
  const byYear = new Map<number, { year: number; filings: number; total: number }>();
  const issues = new Map<string, number>();
  const bills = new Map<string, { id: string; filings: number; years: Set<number>; context: string }>();
  const registrants = new Map<string, number>();
  for (const f of raw.filings) {
    const y = byYear.get(f.filing_year) ?? { year: f.filing_year, filings: 0, total: 0 };
    y.filings += 1;
    y.total += filingAmount(f) ?? 0;
    byYear.set(f.filing_year, y);
    const reg = titleCase(f.registrant.name);
    registrants.set(reg, (registrants.get(reg) ?? 0) + 1);
    for (const a of f.lobbying_activities) {
      const issue = a.general_issue_code_display ?? a.general_issue_code ?? null;
      if (issue) issues.set(issue, (issues.get(issue) ?? 0) + 1);
      for (const id of billsMentioned(a.description ?? '', f.filing_year)) {
        const b = bills.get(id) ?? { id, filings: 0, years: new Set<number>(), context: '' };
        if (b.context.length < 2000) b.context += ` ${a.description ?? ''}`;
        b.filings += 1;
        b.years.add(f.filing_year);
        bills.set(id, b);
      }
    }
  }
  return {
    name: titleCase(raw.name),
    years: raw.years,
    complete: raw.complete,
    filingCount: raw.filings.length,
    byYear: Array.from(byYear.values()).sort((a, b) => b.year - a.year),
    issues: Array.from(issues, ([issue, count]) => ({ issue, count })).sort((a, b) => b.count - a.count).slice(0, 12),
    bills: Array.from(bills.values())
      .map((b) => ({ id: b.id, filings: b.filings, years: Array.from(b.years).sort(), context: b.context.slice(0, 2000) }))
      .sort((a, b) => b.filings - a.filings)
      .slice(0, 40),
    registrants: Array.from(registrants, ([name, filings]) => ({ name, filings })).sort((a, b) => b.filings - a.filings).slice(0, 12),
    recent: raw.filings
      .slice()
      .sort((a, b) => b.filing_year - a.filing_year)
      .slice(0, 12)
      .map((f) => ({ year: f.filing_year, period: f.filing_period_display ?? '', registrant: titleCase(f.registrant.name), amount: filingAmount(f), url: f.filing_document_url })),
  };
}

// ---------- Which title the filings use ----------

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+of\s+(19|20)\d\d\b/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The words a filing puts right after the bill number, as a sample of how it named the bill. */
function wordingAfter(description: string, type: BillType, number: number): string | null {
  const re = new RegExp(`${SPELLINGS[type]}\\s?${number}(?!\\d)\\s*[,:\\-–—(]*\\s*([^;\\n()]{4,90})`, 'i');
  const m = re.exec(description);
  if (!m) return null;
  // Cut at a sentence end ("credits. The"), never at an abbreviation such as "S. Con. Res."
  const phrase = m[1]!.split(/\.\s(?=[A-Z][a-z]{2,})(?!(?:Con|Res|Rept|Doc)\b)|,\s(?:and\s)?(?=H\.|S\.)/)[0]!.trim();
  return /[a-z]{3}/i.test(phrase) ? phrase.replace(/\s+/g, ' ') : null;
}

export interface TitleBreakdown {
  titles: { title: string; filings: number }[];
  other: { filings: number; samples: { text: string; filings: number }[] };
  byFiling: Map<string, string[]>;
}

/**
 * Sorts the filings by which of the bill's own titles their issue text uses. A bill number covers every version of
 * the bill, so a number that carried several titles (Build Back Better, then the Inflation Reduction Act) mixes them.
 */
export function titlesNamed(filings: FilingT[], bill: { type: BillType; number: number; title: string; shortTitles: string[] }): TitleBreakdown {
  const own = Array.from(new Map([bill.title, ...bill.shortTitles].filter(Boolean).map((t) => [norm(t), t])).entries()).filter(
    ([n]) => n.split(' ').length >= 2,
  );
  const counts = new Map<string, number>();
  const otherCounts = new Map<string, number>();
  const byFiling = new Map<string, string[]>();
  let other = 0;
  for (const f of filings) {
    const texts = f.lobbying_activities
      .map((a) => a.description ?? '')
      .filter((d) => d && mentionsBill(d, bill.type, bill.number));
    const joined = norm(texts.join(' '));
    const named = own.filter(([n]) => joined.includes(n)).map(([, t]) => t);
    byFiling.set(f.filing_uuid, named);
    if (named.length > 0) {
      for (const t of named) counts.set(t, (counts.get(t) ?? 0) + 1);
    } else {
      other += 1;
      const w = texts.map((d) => wordingAfter(d, bill.type, bill.number)).find(Boolean);
      if (w) otherCounts.set(w, (otherCounts.get(w) ?? 0) + 1);
    }
  }
  return {
    titles: Array.from(counts, ([title, n]) => ({ title, filings: n })).sort((a, b) => b.filings - a.filings),
    other: {
      filings: other,
      samples: Array.from(otherCounts, ([text, n]) => ({ text, filings: n }))
        .sort((a, b) => b.filings - a.filings)
        .slice(0, 4),
    },
    byFiling,
  };
}
