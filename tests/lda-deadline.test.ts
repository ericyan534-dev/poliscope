import { afterAll, describe, expect, it } from 'vitest';
import { clearHttpCache, setDiskCache, setFetcher } from '../server/lib/http.ts';
import { lobbyingFor } from '../server/sources/lda.ts';

// A fake lda.gov with three pages per year; pages after the first answer slowly.
function fakeLda(slowMs: number) {
  return async (url: string): Promise<Response> => {
    const u = new URL(url);
    const page = Number(u.searchParams.get('page') ?? 1);
    if (page > 1) await new Promise((r) => setTimeout(r, slowMs));
    const year = u.searchParams.get('filing_year');
    const results = Array.from({ length: 25 }, (_, i) => ({
      filing_uuid: `${year}-${page}-${i}`,
      filing_year: Number(year),
      filing_period_display: '1st Quarter',
      filing_document_url: `https://lda.gov/filings/public/filing/${year}-${page}-${i}/print/`,
      income: '1000.00',
      expenses: null,
      registrant: { name: 'FIRM' },
      client: { name: `CLIENT ${i}` },
      lobbying_activities: [{ description: 'H.R. 7521, Protecting Americans Act' }],
    }));
    const next = page < 3 ? `https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=H.R.+7521&filing_year=${year}&page=${page + 1}&page_size=25` : null;
    return new Response(JSON.stringify({ count: 75, next, results }), { status: 200 });
  };
}

const bill = { type: 'hr' as const, number: 7521, congress: 118, citation: 'H.R. 7521' };

describe('lobbyingFor', () => {
  afterAll(() => clearHttpCache());

  it('returns every page when lda.gov keeps up', async () => {
    setDiskCache(null);
    clearHttpCache();
    setFetcher(fakeLda(10));
    const r = await lobbyingFor(bill, undefined, new Date('2026-12-06'), 5000);
    expect(r).toMatchObject({ complete: true, reported: 150 });
    expect(r.filings).toHaveLength(150);
  });

  it('stops at the deadline and says the result is partial', async () => {
    clearHttpCache();
    setFetcher(fakeLda(2000));
    const t = Date.now();
    const r = await lobbyingFor(bill, undefined, new Date('2026-12-06'), 600);
    expect(Date.now() - t).toBeLessThan(1500);
    expect(r.complete).toBe(false);
    expect(r.filings).toHaveLength(50);
    expect(r.reported).toBe(150);
  });
});
