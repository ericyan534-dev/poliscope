// Finds which bill a question is about: by citation ("H.R. 5376", "hr5376", "S. 82"), by name, or from context.
import type { BillType } from '../../shared/types.ts';
import type { Corpus, IndexedBill } from './db.ts';
import { normalizeName } from './ingest.ts';

export const CURRENT_CONGRESS = 119;

export interface CitationRef {
  type: BillType;
  number: number;
  congress?: number;
}

// Longest forms first so "H.J.Res." is never read as "H." + "J".
const TYPE_PATTERNS: [BillType, string][] = [
  ['hconres', 'h\\.?\\s?con\\.?\\s?res\\.?'],
  ['sconres', 's\\.?\\s?con\\.?\\s?res\\.?'],
  ['hjres', 'h\\.?\\s?j\\.?\\s?res\\.?'],
  ['sjres', 's\\.?\\s?j\\.?\\s?res\\.?'],
  ['hres', 'h\\.?\\s?res\\.?'],
  ['sres', 's\\.?\\s?res\\.?'],
  ['hr', 'h\\.?\\s?r\\.?|house bill'],
  ['s', 's\\.|s(?=\\s?\\d)|senate bill'],
];

const CITATION_RE = new RegExp(
  `(?<![a-z0-9.])(${TYPE_PATTERNS.map(([, p]) => `(?:${p})`).join('|')})\\s?(?:no\\.?\\s?)?(\\d{1,5})\\b`,
  'gi',
);

function typeOf(token: string): BillType | null {
  if (/^s\.?$/i.test(token.trim())) return 's';
  for (const [type, pattern] of TYPE_PATTERNS) {
    if (new RegExp(`^(?:${pattern})$`, 'i').test(token.trim())) return type;
  }
  return null;
}

/** Reads "117th Congress", "the 118th", "this Congress", "last Congress". */
export function congressIn(text: string): number | undefined {
  const explicit = /\b(1[01]\d)(?:st|nd|rd|th)\b(?:\s+congress)?/i.exec(text);
  if (explicit) return Number(explicit[1]);
  if (/\b(this|the current|current) congress\b/i.test(text)) return CURRENT_CONGRESS;
  if (/\b(last|previous|the prior) congress\b/i.test(text)) return CURRENT_CONGRESS - 1;
  return undefined;
}

export function parseCitations(text: string): CitationRef[] {
  const congress = congressIn(text);
  const out: CitationRef[] = [];
  for (const m of text.matchAll(CITATION_RE)) {
    const type = typeOf(m[1]!);
    if (!type) continue;
    const number = Number(m[2]);
    if (!number) continue;
    out.push({ type, number, ...(congress ? { congress } : {}) });
  }
  return out;
}

/** Questions that ask for a list of bills on a topic, rather than about one bill. */
export function isTopicQuestion(text: string): boolean {
  return /\b(what|which|any|find|list|show)\b[^?]*\bbills?\b|\bbills?\b[^?]*\b(about|on|that|deal|dealing|address|addressing|regarding|related)\b/i.test(
    text,
  );
}

/** Words that point back at the bill already in view. */
export function refersToContext(text: string): boolean {
  return /\b(it|its|this bill|the bill|this law|this one|that bill|this measure|the measure|they|its sponsors?)\b/i.test(text);
}

function preference(a: IndexedBill, b: IndexedBill): number {
  const rank = (x: IndexedBill) =>
    x.status === 'Became law' ? 5 : x.status === 'Passed both chambers' ? 4 : x.status.startsWith('Passed') ? 3 : 1;
  return rank(b) - rank(a) || b.congress - a.congress || b.cosponsorCount - a.cosponsorCount;
}

export interface Resolution {
  bill: IndexedBill;
  how: 'citation' | 'name' | 'context';
  /** Other bills the question could have meant, such as the same number in another Congress. */
  alternatives: IndexedBill[];
}

export function resolveBill(corpus: Corpus, question: string, contextBillId?: string): Resolution | null {
  const citations = parseCitations(question);
  for (const c of citations) {
    const candidates = corpus.byNumber(c.type, c.number, c.congress).sort(preference);
    if (candidates.length > 0) {
      return { bill: candidates[0]!, how: 'citation', alternatives: candidates.slice(1) };
    }
  }

  if (!isTopicQuestion(question)) {
    const words = normalizeName(question).split(' ').filter(Boolean);
    const grams = new Set<string>();
    for (let n = Math.min(14, words.length); n >= 2; n -= 1) {
      for (let i = 0; i + n <= words.length; i += 1) grams.add(words.slice(i, i + n).join(' '));
    }
    const hits = corpus.byNames(Array.from(grams));
    if (hits.length > 0) {
      const congress = congressIn(question);
      const longest = Math.max(...hits.map((h) => h.norm.length));
      const best = hits
        .filter((h) => h.norm.length === longest)
        .map((h) => h.bill)
        .filter((b) => !congress || b.congress === congress)
        .sort(preference);
      if (best.length > 0) {
        return { bill: best[0]!, how: 'name', alternatives: best.slice(1, 4) };
      }
    }
  }

  if (contextBillId && (refersToContext(question) || citations.length === 0)) {
    const bill = corpus.byId(contextBillId);
    if (bill && !isTopicQuestion(question)) return { bill, how: 'context', alternatives: [] };
  }
  return null;
}
