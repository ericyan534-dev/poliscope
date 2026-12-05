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
}

export async function lobbyingFor(
  bill: { type: BillType; number: number; congress: number; citation: string },
  apiKey: string | undefined,
): Promise<LdaResult> {
  const years = congressYears(bill.congress);
  const headers: Record<string, string> = apiKey ? { authorization: `Token ${apiKey}` } : {};
  const seen = new Map<string, FilingT>();
  for (const year of years) {
    let url: string | null =
      `https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=${encodeURIComponent(bill.citation)}&filing_year=${year}&page_size=25`;
    for (let page = 0; url && page < 10; page += 1) {
      const data: z.infer<typeof Page> = await getJson(url, Page, { ttlMs: 24 * 3600_000, timeoutMs: 20_000, headers });
      for (const f of data.results) {
        if (f.lobbying_activities.some((a) => a.description && mentionsBill(a.description, bill.type, bill.number))) {
          seen.set(f.filing_uuid, f);
        }
      }
      url = data.next && new URL(data.next).host === 'lda.gov' ? data.next : null;
    }
  }
  return { filings: Array.from(seen.values()), years };
}
