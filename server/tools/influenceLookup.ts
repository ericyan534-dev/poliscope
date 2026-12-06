// Influence: lobbying filings that name the bill, and campaign money raised by the people who sponsor it.
import type { BillDetail, FinanceRow, InfluenceReport, Member } from '../../shared/types.ts';
import type { Corpus } from '../corpus/db.ts';
import { financeFor } from '../sources/fec.ts';
import { groupByClient, lobbyingFor, titlesNamed } from '../sources/lda.ts';

export interface InfluenceKeys {
  ldaApiKey?: string;
  fecApiKey: string;
}

const MAX_MEMBERS = 40;
const MEMO_MS = 3600_000;
const memo = new Map<string, { at: number; report: InfluenceReport }>();

/** The finished report for a bill, reused for an hour; the filings and totals underneath have their own caches. */
export async function influenceReport(corpus: Corpus, bill: BillDetail, keys: InfluenceKeys): Promise<InfluenceReport> {
  const hit = memo.get(bill.id);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.report;
  const report = await buildInfluenceReport(corpus, bill, keys);
  if (report.lobbying.available && report.lobbying.complete) {
    memo.set(bill.id, { at: Date.now(), report });
    if (memo.size > 200) memo.delete(memo.keys().next().value as string);
  }
  return report;
}

async function buildInfluenceReport(corpus: Corpus, bill: BillDetail, keys: InfluenceKeys): Promise<InfluenceReport> {
  const members: { member: Member; role: FinanceRow['role'] }[] = [
    ...(bill.sponsor ? [{ member: bill.sponsor, role: 'Sponsor' as const }] : []),
    ...bill.cosponsors.slice(0, MAX_MEMBERS).map((c) => ({ member: c as Member, role: 'Cosponsor' as const })),
  ];

  const [lobbying, finance] = await Promise.all([
    // Nine seconds for lda.gov keeps the whole answer inside the 12-second budget; the cache fills in the rest.
    lobbyingFor(bill, keys.ldaApiKey, new Date(), 9_000)
      .then((r) => ({ ok: true as const, ...r }))
      .catch(() => ({ ok: false as const })),
    // The sponsor is looked up live; the index's FEC bulk summaries answer for everyone else.
    financeFor(corpus, members, bill.congress, { apiKey: keys.fecApiKey, maxCalls: 1 }),
  ]);

  const rows = [...finance.rows].sort(
    (a, b) => (a.role === 'Sponsor' ? -1 : b.role === 'Sponsor' ? 1 : (b.receipts ?? -1) - (a.receipts ?? -1)),
  );

  if (!lobbying.ok) {
    return {
      billId: bill.id,
      lobbying: {
        available: false,
        note: 'The Senate lobbying disclosure service did not answer just now, so lobbying filings are missing from this view.',
        years: [],
        filingCount: 0,
        complete: false,
        clients: [],
        titles: [],
        otherWording: { filings: 0, samples: [] },
      },
      finance: { cycle: finance.cycle, rows },
    };
  }
  const named = titlesNamed(lobbying.filings, bill);
  return {
    billId: bill.id,
    lobbying: {
      available: true,
      note: lobbying.complete
        ? null
        : `lda.gov sent ${lobbying.filings.length} of the reports in time; open this tab again in a minute for the rest.`,
      years: lobbying.years,
      filingCount: lobbying.filings.length,
      complete: lobbying.complete,
      clients: groupByClient(lobbying.filings, bill, named.byFiling),
      titles: named.titles,
      otherWording: named.other,
    },
    finance: { cycle: finance.cycle, rows },
  };
}
