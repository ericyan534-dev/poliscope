// Aligns the sections of two versions of a bill and diffs section text word by word.
import DiffMatchPatch from 'diff-match-patch';
import type { ChangedSection, DiffOp, VersionChange } from '../../shared/types.ts';
import { normalizeHeading, type Section } from './sections.ts';

export type Alignment = Pick<VersionChange, 'counts' | 'sections'> & {
  pairs: { from: Section | null; to: Section | null; status: ChangedSection['status'] | 'unchanged' }[];
};

function tokenKey(token: string): string {
  return token.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Words with trailing space; pure punctuation joins the preceding word so schema artefacts never count. */
function tokenize(text: string): string[] {
  const raw = text.match(/\S+\s*/g) ?? [];
  const out: string[] = [];
  for (const t of raw) {
    if (!tokenKey(t) && out.length > 0) out[out.length - 1] += t;
    else out.push(t);
  }
  return out;
}

function comparable(text: string): string {
  return tokenize(text).map(tokenKey).filter(Boolean).join(' ');
}

function jaccard(a: string, b: string): number {
  const sa = new Set(comparable(a).split(' '));
  const sb = new Set(comparable(b).split(' '));
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter += 1;
  const union = sa.size + sb.size - inter;
  return union === 0 ? 1 : inter / union;
}

const dmp = new DiffMatchPatch();

/** Word-level diff. Equal runs carry the later text's words. */
export function wordDiff(a: string, b: string): DiffOp[] {
  const ta = tokenize(a);
  const tb = tokenize(b);
  const dict = new Map<string, string>();
  const encode = (tokens: string[]): string =>
    tokens
      .map((t) => {
        const k = tokenKey(t);
        let c = dict.get(k);
        if (c === undefined) {
          c = String.fromCharCode(dict.size + 1);
          dict.set(k, c);
        }
        return c;
      })
      .join('');
  const ea = encode(ta);
  const eb = encode(tb);
  const diffs = dmp.diff_main(ea, eb, false);
  dmp.diff_cleanupSemantic(diffs);
  const ops: DiffOp[] = [];
  let ia = 0;
  let ib = 0;
  for (const [kind, chunk] of diffs) {
    const n = chunk.length;
    let text: string;
    let op: DiffOp['op'];
    if (kind === 0) {
      text = tb.slice(ib, ib + n).join('');
      ia += n;
      ib += n;
      op = 'eq';
    } else if (kind === -1) {
      text = ta.slice(ia, ia + n).join('');
      ia += n;
      op = 'del';
    } else {
      text = tb.slice(ib, ib + n).join('');
      ib += n;
      op = 'ins';
    }
    const last = ops.at(-1);
    if (last && last.op === op) last.text += text;
    else ops.push({ op, text });
  }
  return ops;
}

function countWords(ops: DiffOp[], op: 'ins' | 'del'): number {
  return ops.filter((o) => o.op === op).reduce((n, o) => n + tokenize(o.text).length, 0);
}

export function alignSections(from: Section[], to: Section[]): Alignment {
  const usedFrom = new Set<number>();
  const match = new Map<number, number>(); // to index -> from index

  const byHeading = new Map<string, number[]>();
  from.forEach((s, i) => {
    const h = normalizeHeading(s.heading);
    if (!h) return;
    byHeading.set(h, [...(byHeading.get(h) ?? []), i]);
  });
  to.forEach((s, j) => {
    const candidates = (byHeading.get(normalizeHeading(s.heading)) ?? []).filter((i) => !usedFrom.has(i));
    if (candidates.length === 0) return;
    const pick = candidates.find((i) => from[i]!.num === s.num) ?? candidates[0]!;
    usedFrom.add(pick);
    match.set(j, pick);
  });

  // A renamed section keeps its number and most of its words.
  const byNum = new Map<string, number>();
  from.forEach((s, i) => {
    if (!usedFrom.has(i) && s.num && !byNum.has(s.num)) byNum.set(s.num, i);
  });
  to.forEach((s, j) => {
    if (match.has(j) || !s.num) return;
    const i = byNum.get(s.num);
    if (i === undefined || usedFrom.has(i)) return;
    if (jaccard(from[i]!.text, s.text) >= 0.5) {
      usedFrom.add(i);
      match.set(j, i);
    }
  });

  const pairs: Alignment['pairs'] = [];
  const sections: ChangedSection[] = [];
  const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };

  to.forEach((s, j) => {
    const i = match.get(j);
    const ref = { key: s.key, num: s.num, heading: s.heading, path: s.path };
    if (i === undefined) {
      counts.added += 1;
      pairs.push({ from: null, to: s, status: 'added' });
      sections.push({ ...ref, status: 'added', wordsAdded: tokenize(s.text).length, wordsRemoved: 0 });
      return;
    }
    const f = from[i]!;
    // Spacing is a typesetting choice ("1395w–112(b)" against "1395w – 112(b)"); compare without it.
    const sameText = comparable(f.text).replace(/ /g, '') === comparable(s.text).replace(/ /g, '');
    const sameHeading = normalizeHeading(f.heading) === normalizeHeading(s.heading);
    if (sameText && sameHeading) {
      counts.unchanged += 1;
      pairs.push({ from: f, to: s, status: 'unchanged' });
      return;
    }
    counts.changed += 1;
    pairs.push({ from: f, to: s, status: 'changed' });
    const ops = sameText ? [] : wordDiff(f.text, s.text);
    sections.push({
      ...ref,
      status: 'changed',
      fromKey: f.key,
      wordsAdded: countWords(ops, 'ins'),
      wordsRemoved: countWords(ops, 'del'),
    });
  });

  from.forEach((f, i) => {
    if (usedFrom.has(i)) return;
    counts.removed += 1;
    pairs.push({ from: f, to: null, status: 'removed' });
    sections.push({
      key: f.key,
      num: f.num,
      heading: f.heading,
      path: f.path,
      status: 'removed',
      wordsAdded: 0,
      wordsRemoved: tokenize(f.text).length,
    });
  });

  return { counts, sections, pairs };
}
