// Influence: lobbying filings that name the bill, and campaign money raised by the people who sponsor it.
import type { BillDetail, FinanceRow, InfluenceReport, Member } from '../../shared/types.ts';
import type { Corpus } from '../corpus/db.ts';
import { financeFor } from '../sources/fec.ts';
import { groupByClient, lobbyingFor } from '../sources/lda.ts';

export interface InfluenceKeys {
  ldaApiKey?: string;
  fecApiKey: string;
}

const MAX_MEMBERS = 40;

export async function influenceReport(corpus: Corpus, bill: BillDetail, keys: InfluenceKeys): Promise<InfluenceReport> {
  const members: { member: Member; role: FinanceRow['role'] }[] = [
    ...(bill.sponsor ? [{ member: bill.sponsor, role: 'Sponsor' as const }] : []),
    ...bill.cosponsors.slice(0, MAX_MEMBERS).map((c) => ({ member: c as Member, role: 'Cosponsor' as const })),
  ];

  const [lobbying, finance] = await Promise.all([
    lobbyingFor(bill, keys.ldaApiKey)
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
        clients: [],
      },
      finance: { cycle: finance.cycle, rows },
    };
  }
  return {
    billId: bill.id,
    lobbying: {
      available: true,
      note: null,
      years: lobbying.years,
      filingCount: lobbying.filings.length,
      clients: groupByClient(lobbying.filings),
    },
    finance: { cycle: finance.cycle, rows },
  };
}
