// Senate Lobbying Disclosure Act filings (lda.gov API v1) whose issue descriptions name a bill.
import { z } from 'zod';
import type { BillType, LobbyingClient } from '../../shared/types.ts';
import { getJson } from '../lib/http.ts';

const Filing = z.object({
  filing_uuid: z.string(),
  filing_year: z.number(),
  filing_period_display: z.string().nullable().optional(),
  filing_type_display: z.string().nullable().optional(),
  filing_document_url: z.string(),
  income: z.string().nullable(),
  expenses: z.string().nullable(),
  registrant: z.object({ name: z.string() }),
  client: z.object({ name: z.string() }),
  lobbying_activities: z.array(z.object({ description: z.string().nullable() })),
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

export function groupByClient(filings: FilingT[]): LobbyingClient[] {
  const byClient = new Map<string, LobbyingClient>();
  for (const f of filings) {
    const key = f.client.name.trim().toUpperCase();
    const entry = byClient.get(key) ?? { client: titleCase(f.client.name), registrants: [], filings: [], total: 0 };
    const registrant = titleCase(f.registrant.name);
    if (!entry.registrants.includes(registrant)) entry.registrants.push(registrant);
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

function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s.trim();
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\b(Llc|Lp|Llp|Usa|Pac|Ii|Iii)\b/g, (w) => w.toUpperCase())
    .trim();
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
