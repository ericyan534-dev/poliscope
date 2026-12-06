// Hybrid search: BM25 through SQLite FTS5 and embedding similarity, fused by reciprocal rank.
import type { Corpus, IndexedBill } from './db.ts';
import type { Embedder } from './embed.ts';

const STOP = new Set(
  `a about above after again against all am an and any are as at be because been before being below between both but by
  can could did do does doing down during each few for from further had has have having he her here hers him his how i if
  in into is it its itself just me more most my no nor of off on once only or other our out over own same she should so some
  such than that the their them then there these they this those through to too under until up very was we were what when
  where which while who whom why will with would you your bill bills act acts congress congressional legislation law laws
  deal deals dealing related relating regarding concerning current currently propose proposed proposes introduced
  any there show find list tell me please federal us u.s house senate
  lobbied lobby lobbies funds fund funded funds funders sponsor sponsors sponsored cosponsor cosponsors changed change
  changes passed pass version versions vote voted happened status`
    .split(/\s+/)
    .filter(Boolean),
);

/** Content words of a question, for FTS5. Returns null when nothing searchable remains. */
export function ftsQuery(question: string): string | null {
  const words = (question.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? [])
    .map((w) => w.replace(/'s$/, '').replace(/'/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d{1,2}$/.test(w) && !/^\d+(st|nd|rd|th)$/.test(w));
  const unique = Array.from(new Set(words)).slice(0, 12);
  if (unique.length === 0) return null;
  return unique.map((w) => `"${w.replace(/"/g, '')}"`).join(' OR ');
}

/** Reciprocal rank fusion of several ranked lists of ids. */
export function rrf(lists: number[][], k = 60): { id: number; score: number }[] {
  const scores = new Map<number, number>();
  for (const list of lists) {
    list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)));
  }
  return Array.from(scores, ([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id - b.id);
}

export interface SearchHit {
  bill: IndexedBill;
  score: number;
  why: string;
  lexicalRank: number | null;
  semanticRank: number | null;
}

function stem(w: string): string {
  return w.replace(/(ies|es|s|ing|ed)$/, '');
}

/** Says in plain words why a bill came back: which of its fields carry the question's words. */
export function matchReason(bill: IndexedBill, question: string, lexical: boolean): string {
  const words = (ftsQuery(question) ?? '')
    .split(' OR ')
    .map((w) => w.replace(/"/g, ''))
    .filter(Boolean);
  const has = (field: string) =>
    words.filter((w) => new RegExp(`\\b${stem(w).replace(/[^a-z0-9]/g, '')}`, 'i').test(field));
  const inTitle = has(`${bill.title} ${bill.shortTitles.join(' ')} ${bill.officialTitle}`);
  if (inTitle.length > 0) return `Title mentions ${inTitle.slice(0, 3).join(', ')}`;
  const inSummary = has(bill.summary);
  if (inSummary.length > 0) return `Summary mentions ${inSummary.slice(0, 3).join(', ')}`;
  const inSubjects = has(bill.subjects);
  if (inSubjects.length > 0) return `Indexed under ${inSubjects.slice(0, 2).join(', ')}`;
  return lexical ? 'Matches the question’s terms' : 'Close in meaning to the question';
}

export async function hybridSearch(
  corpus: Corpus,
  embedder: Embedder | null,
  question: string,
  opts: { congress?: number; limit?: number } = {},
): Promise<SearchHit[]> {
  const { congress, limit = 8 } = opts;
  const match = ftsQuery(question);
  const lexical = match ? corpus.bm25(match, { congress, limit: 60 }).map((r) => r.rowid) : [];
  let semantic: number[] = [];
  if (embedder) {
    const [q] = await embedder.embed([question], 'query');
    if (q) semantic = corpus.nearest(q, { congress, limit: 60 }).map((r) => r.rowid);
  }
  const fused = rrf([lexical, semantic]).slice(0, limit);
  const bills = corpus.byRowids(fused.map((f) => f.id));
  return fused
    .map((f) => {
      const bill = bills.get(f.id);
      if (!bill) return null;
      const lr = lexical.indexOf(f.id);
      const sr = semantic.indexOf(f.id);
      return {
        bill,
        score: f.score,
        why: matchReason(bill, question, lr >= 0),
        lexicalRank: lr >= 0 ? lr + 1 : null,
        semanticRank: sr >= 0 ? sr + 1 : null,
      };
    })
    .filter((h): h is SearchHit => h !== null);
}
