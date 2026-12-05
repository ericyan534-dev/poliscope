// Fetches the featured bills' lobbying filings into a cache folder that ships in the image, so their money tab
// opens without waiting on lda.gov. Run on a US host (lda.gov refuses some regions):
//   CACHE_DIR=/tmp/seed node dist/scripts/seed-lobbying.mjs
import { resolve } from 'node:path';
import { citationFor, parseBillId } from '../server/lib/bills.ts';
import { setDiskCache } from '../server/lib/http.ts';
import { lobbyingFor } from '../server/sources/lda.ts';

export const FEATURED_BILLS = ['117-hr-5376', '118-hr-7521', '119-s-4512'];

setDiskCache(resolve(process.env.CACHE_DIR ?? 'data/cache'));
for (const id of FEATURED_BILLS) {
  const k = parseBillId(id)!;
  const r = await lobbyingFor({ ...k, citation: citationFor(k.type, k.number) }, process.env.LDA_API_KEY, new Date(), 600_000);
  process.stdout.write(`${id}: ${r.filings.length} filings\n`);
}
