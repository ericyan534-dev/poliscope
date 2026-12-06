// The api.data.gov key goes in a header and never in a URL, where it could reach a log or a cache key.
import { afterAll, describe, expect, it } from 'vitest';
import type { BillDetail } from '../shared/types.ts';
import { clearHttpCache, setDiskCache, setFetcher } from '../server/lib/http.ts';
import { freshen } from '../server/sources/congress.ts';

const seen: { url: string; key: string | null }[] = [];
setDiskCache(null);
clearHttpCache();
setFetcher(async (url, init) => {
  const h = new Headers(init.headers);
  seen.push({ url, key: h.get('x-api-key') });
  return new Response(JSON.stringify({ bill: { latestAction: { actionDate: '2026-12-01', text: 'Referred.' } } }), { status: 200 });
});
afterAll(() => setFetcher((url, init) => fetch(url, init)));

describe('api.data.gov key', () => {
  it('sends the key as X-Api-Key and keeps it out of the URL', async () => {
    const bill = { congress: 119, type: 'hr', number: 1, latestAction: null, source: {} } as unknown as BillDetail;
    const out = await freshen(bill, 'secret-test-key');
    expect(out.latestAction?.date).toBe('2026-12-01');
    expect(seen[0]?.key).toBe('secret-test-key');
    expect(seen[0]?.url).not.toMatch(/api_key|secret-test-key/);
  });
});
