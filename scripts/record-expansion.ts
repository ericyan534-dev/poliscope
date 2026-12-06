// Records every upstream response the expansion endpoints need, for tests/fixtures/http-expansion.
// Run on the production host (lda.gov and senate.gov refuse some regions) with HTTP_RECORD_DIR set.
import { fetchBill } from '../server/sources/govinfo.ts';
import { parseBillId } from '../server/lib/bills.ts';
import { decisiveVotes } from '../server/sources/votes.ts';
import { rulesForLaw } from '../server/sources/fedreg.ts';
import { contributionsFor, contributionYears, orgProfile, searchClients } from '../server/sources/lda.ts';

const key = process.env.LDA_API_KEY || undefined;
for (const id of ['117-hr-5376', '118-hr-7521', '117-hr-4346']) {
  const bill = await fetchBill(parseBillId(id)!);
  const { votes } = await decisiveVotes(bill.actions, 60_000);
  process.stdout.write(`${id}: ${votes.length} roll calls\n`);
  if (bill.law) process.stdout.write(`  rules: ${(await rulesForLaw(bill.law)).mentions}\n`);
}
process.stdout.write(`clients: ${(await searchClients('bytedance', key)).length}\n`);
process.stdout.write(`org filings: ${(await orgProfile('BYTEDANCE INC.', [2024, 2023], key, 60_000)).filings.length}\n`);
process.stdout.write(`ld203 items: ${(await contributionsFor(32098, 2024, key, 60_000)).contributions}\n`);
process.stdout.write(`ld203 years: ${JSON.stringify(await contributionYears(32098, key, new Date('2026-12-06T12:00:00Z')))}\n`);
// The two-part question about the CHIPS Act reads its lobbying reports and campaign totals.
{
  const { Corpus } = await import('../server/corpus/db.ts');
  const { influenceReport } = await import('../server/tools/influenceLookup.ts');
  const corpus = Corpus.open(process.env.CORPUS ?? 'data/corpus.sqlite');
  const chips = await fetchBill(parseBillId('117-hr-4346')!);
  const r = await influenceReport(corpus, chips, { ldaApiKey: key, fecApiKey: process.env.DATA_GOV_API_KEY || 'DEMO_KEY' });
  process.stdout.write(`chips lobbying: ${r.lobbying.filingCount} reports, complete ${r.lobbying.complete}\n`);
}
