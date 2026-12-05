// Fetches the featured bills' records and text versions into the HTTP cache at image build time,
// so their versions and diffs open instantly on a cold machine.
import { resolve } from 'node:path';
import { parseBillId } from '../server/lib/bills.ts';
import { setDiskCache } from '../server/lib/http.ts';
import { fetchBill } from '../server/sources/govinfo.ts';
import { versionsReport } from '../server/tools/policyDna.ts';

setDiskCache(resolve(process.env.CACHE_DIR ?? 'data/cache'));
for (const id of ['117-hr-5376', '118-hr-7521', '119-s-4512']) {
  const bill = await fetchBill(parseBillId(id)!);
  const report = await versionsReport(bill);
  process.stdout.write(`${id}: ${report.versions.length} versions cached\n`);
}
