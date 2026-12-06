// A member of Congress: who they are, their committees, the bills they sponsored, and the money behind their campaigns.
import type { BillSummary, MemberProfile } from '../../shared/types.ts';
import type { Corpus, IndexedBill } from '../corpus/db.ts';
import { candidateUrl } from '../sources/fec.ts';

function summary(b: IndexedBill): BillSummary {
  const { rowid: _r, shortTitles: _s, subjects: _j, ...rest } = b;
  return { ...rest, summary: rest.summary.slice(0, 300) };
}

export function memberProfile(corpus: Corpus, bioguide: string, cycleAsked?: number): MemberProfile | null {
  const p = corpus.person(bioguide);
  if (!p) return null;
  const fecIds = JSON.parse(p.fec_ids) as string[];
  const terms = JSON.parse(p.terms) as MemberProfile['terms'];
  const cycles = corpus.fecCycles();
  const totals = cycles
    .map((cycle) => {
      const rows = corpus.fecTotals(fecIds, cycle).filter((r) => r.receipts !== null);
      const t = rows.sort((a, b) => (b.receipts ?? 0) - (a.receipts ?? 0))[0];
      return t
        ? { cycle, candId: t.candId, receipts: t.receipts, individual: t.indiv, pac: t.pac, party: t.party, self: t.self, url: candidateUrl(t.candId, cycle) }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const cycle = cycleAsked && totals.some((t) => t.cycle === cycleAsked) ? cycleAsked : totals[0]?.cycle ?? null;
  const sponsored = corpus.sponsored(bioguide, 30);
  const first = terms[0];
  const last = terms.at(-1);
  return {
    bioguide: p.bioguide,
    name: p.name,
    party: p.party,
    state: p.state,
    district: p.district,
    chamber: p.chamber,
    current: p.current === 1,
    terms,
    servedSince: first?.start.slice(0, 4) ?? null,
    servedUntil: p.current === 1 ? null : last?.end.slice(0, 4) ?? null,
    committees: corpus.committeesOf(bioguide),
    sponsored: { count: sponsored.count, laws: sponsored.laws, passed: sponsored.passed, bills: sponsored.bills.map(summary) },
    money: {
      totals,
      cycle,
      gifts: cycle ? corpus.committeeGifts(fecIds, cycle, 15) : [],
    },
    links: {
      bioguide: `https://bioguide.congress.gov/search/bio/${p.bioguide}`,
      fec: totals[0] ? candidateUrl(totals[0].candId, totals[0].cycle) : null,
    },
  };
}
