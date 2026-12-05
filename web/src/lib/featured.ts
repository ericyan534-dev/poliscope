// The three filed examples. Their runs are recorded JSON served from the site itself, so they open instantly.
export interface FeaturedEntry {
  slug: string;
  question: string;
  shows: string;
  bill: string;
}

export const FEATURED: FeaturedEntry[] = [
  {
    slug: 'inflation-reduction-act',
    question: 'What changed in the Inflation Reduction Act between the House and the Senate?',
    shows: 'Six text versions, the sections each chamber changed, and a word-level diff',
    bill: 'H.R. 5376 · 117th',
  },
  {
    slug: 'tiktok-bill-money',
    question: 'Who lobbied on this bill, and who funds its sponsors?',
    shows: 'Senate lobbying reports that name the bill, and the sponsors’ FEC totals',
    bill: 'H.R. 7521 · 118th',
  },
  {
    slug: 'insulin-prices',
    question: 'What bills in this Congress deal with insulin prices?',
    shows: 'A topic search, a follow-up from the action history, and a request for advice declined',
    bill: 'Search · 119th',
  },
];
