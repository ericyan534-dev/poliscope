// The three filed examples. Their runs are recorded JSON served from the site itself, so they open instantly.
export interface FeaturedEntry {
  slug: string;
  question: string;
  shows: string;
  bill: string;
  line: 'house' | 'senate' | 'pres';
  badge: string;
}

export const FEATURED: FeaturedEntry[] = [
  {
    slug: 'inflation-reduction-act',
    question: 'What changed in the Inflation Reduction Act between the House and the Senate?',
    shows: 'Follow H.R. 5376 from the House to the Senate to law, and read what the Senate rewrote.',
    bill: 'H.R. 5376',
    line: 'pres',
    badge: 'A',
  },
  {
    slug: 'tiktok-bill-money',
    question: 'Who lobbied on this bill, and who funds its sponsors?',
    shows: 'Lobbying reports that name H.R. 7521, the TikTok bill, and the money behind its sponsors.',
    bill: 'H.R. 7521',
    line: 'house',
    badge: 'B',
  },
  {
    slug: 'insulin-prices',
    question: 'What bills in this Congress deal with insulin prices?',
    shows: 'Search by topic, ask whether a bill has moved, and see how PoliScope answers a request for advice.',
    bill: '119th Congress',
    line: 'senate',
    badge: 'C',
  },
];
