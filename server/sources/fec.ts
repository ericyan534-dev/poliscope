// Campaign finance totals for a bill's sponsor and cosponsors: OpenFEC API, with FEC bulk summaries in the index.
import { z } from 'zod';
import type { FinanceRow, Member } from '../../shared/types.ts';
import type { Corpus } from '../corpus/db.ts';
import { getJson } from '../lib/http.ts';

const Totals = z.object({
  results: z.array(
    z.object({
      candidate_id: z.string(),
      cycle: z.number(),
      receipts: z.number().nullable(),
      individual_contributions: z.number().nullable(),
      other_political_committee_contributions: z.number().nullable(),
      political_party_committee_contributions: z.number().nullable(),
      candidate_contribution: z.number().nullable(),
    }),
  ),
});

/** The election cycle that ends with a Congress: the 118th Congress (2023-24) is the 2024 cycle. */
export function cycleFor(congress: number): number {
  return 1789 + (congress - 1) * 2 + 1;
}

export function candidateUrl(candId: string, cycle: number): string {
  return `https://www.fec.gov/data/candidate/${candId}/?cycle=${cycle}`;
}

/** Senate ids start with S, House ids with H; the member's chamber decides which id applies. */
function pickCandidate(fecIds: string[], member: Member, available: Set<string>): string | null {
  const chamber = member.district !== undefined ? 'H' : 'S';
  const ordered = [...fecIds.filter((id) => id.startsWith(chamber)), ...fecIds.filter((id) => !id.startsWith(chamber))];
  return ordered.find((id) => available.has(id)) ?? ordered[0] ?? null;
}

export async function financeFor(
  corpus: Corpus,
  members: { member: Member; role: FinanceRow['role'] }[],
  congress: number,
  live: { apiKey: string; maxCalls: number } | null,
): Promise<{ cycle: number; rows: FinanceRow[] }> {
  const cycle = cycleFor(congress);
  const rows: FinanceRow[] = [];
  let liveCalls = 0;
  for (const { member, role } of members) {
    const known = corpus.member(member.bioguideId);
    const fecIds = known?.fecIds ?? [];
    // A member who left mid-Congress has no totals for its cycle; the previous cycle stands in, labelled as such.
    let rowCycle = cycle;
    let bulk = corpus.fecTotals(fecIds, cycle);
    if (bulk.length === 0) {
      const earlier = corpus.fecTotals(fecIds, cycle - 2);
      if (earlier.length > 0) {
        bulk = earlier;
        rowCycle = cycle - 2;
      }
    }
    const candId = pickCandidate(fecIds, member, new Set(bulk.map((b) => b.candId)));
    const base: FinanceRow = {
      member,
      role,
      candidateId: candId,
      cycle: rowCycle,
      receipts: null,
      individual: null,
      pac: null,
      party: null,
      self: null,
      url: candId ? candidateUrl(candId, rowCycle) : null,
      source: 'none',
    };
    if (!candId) {
      rows.push(base);
      continue;
    }
    if (live && liveCalls < live.maxCalls) {
      liveCalls += 1;
      try {
        const url = `https://api.open.fec.gov/v1/candidate/${candId}/totals/?cycle=${rowCycle}&api_key=${encodeURIComponent(live.apiKey)}`;
        const data = await getJson(url, Totals, { ttlMs: 24 * 3600_000, timeoutMs: 8000, retries: 0 });
        const t = data.results.find((r) => r.cycle === rowCycle);
        if (t) {
          rows.push({
            ...base,
            receipts: t.receipts,
            individual: t.individual_contributions,
            pac: t.other_political_committee_contributions,
            party: t.political_party_committee_contributions,
            self: t.candidate_contribution,
            source: 'OpenFEC API',
          });
          continue;
        }
      } catch {
        // Rate limits on the shared demo key are expected; the bulk summary answers instead.
      }
    }
    const b = bulk.find((x) => x.candId === candId);
    rows.push(
      b
        ? { ...base, receipts: b.receipts, individual: b.indiv, pac: b.pac, party: b.party, self: b.self, source: 'FEC bulk summary' }
        : base,
    );
  }
  return { cycle, rows };
}
