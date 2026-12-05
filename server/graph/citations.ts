// Server-side citation validation. The model may cite only the numbered passages it was given;
// any other number is removed, and a substantive sentence left without a valid citation is withheld.
import { adviceInProse } from './guardrail.ts';

const ABBREVIATIONS = new Set(
  [
    'h.r', 'u.s', 'u.s.c', 'sen', 'rep', 'reps', 'sens', 'no', 'nos', 'res', 'con', 'amdt', 'pub', 'stat', 'sec', 'secs',
    'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'mr', 'ms', 'mrs', 'dr', 'st',
    'inc', 'co', 'corp', 'jr', 'sr', 'vs', 'e.g', 'i.e', 'etc', 'approx', 'h.j.res', 's.j.res', 'h.con.res', 's.con.res',
    'h.res', 's.res', 'h.amdt', 's.amdt', 'cong', 'gov',
  ],
);

function isAbbreviation(buffer: string, dot: number): boolean {
  let j = dot - 1;
  while (j >= 0 && !/[\s(“"]/.test(buffer[j]!)) j -= 1;
  const word = buffer.slice(j + 1, dot).toLowerCase();
  if (!word) return false;
  if (/^[a-z]$/.test(word)) return true; // "S. 82", "J."
  return ABBREVIATIONS.has(word);
}

const TRAILING_CITES = /^(\s*\[\d+(?:\s*,\s*\d+)*\])+/;

/** Splits streamed text into finished sentences; the unfinished tail is returned as `rest`. */
export function splitSentences(buffer: string): { complete: string[]; rest: string } {
  const complete: string[] = [];
  let start = 0;
  let prefix = '';
  let i = 0;
  while (i < buffer.length) {
    if (buffer.startsWith('\n\n', i)) {
      const seg = buffer.slice(start, i).trim();
      if (seg) complete.push(prefix + seg);
      let j = i;
      while (j < buffer.length && /\s/.test(buffer[j]!)) j += 1;
      if (j >= buffer.length) {
        return { complete, rest: '\n\n' };
      }
      prefix = '\n\n';
      start = j;
      i = j;
      continue;
    }
    const ch = buffer[i]!;
    if ((ch === '.' || ch === '!' || ch === '?') && !(ch === '.' && isAbbreviation(buffer, i))) {
      let k = i + 1;
      while (k < buffer.length && /[”"')\]]/.test(buffer[k]!) && buffer[k] !== '[') {
        if (buffer[k] === ']') break;
        k += 1;
      }
      const cites = TRAILING_CITES.exec(buffer.slice(k));
      if (cites) k += cites[0].length;
      const tail = buffer.slice(k);
      const ws = /^\s+/.exec(tail);
      if (!ws) {
        if (tail.length === 0) break; // the sentence may continue, or a citation may follow
        i += 1;
        continue;
      }
      if (ws[0].length === tail.length) break;
      if (tail[ws[0].length] === '[') {
        i += 1;
        continue;
      }
      if (!ws[0].includes('\n\n')) {
        const seg = buffer.slice(start, k).trim();
        if (seg) complete.push(prefix + seg);
        prefix = '';
        start = k + ws[0].length;
        i = start;
        continue;
      }
      i = k;
      continue;
    }
    i += 1;
  }
  return { complete, rest: (prefix + buffer.slice(start)).replace(/^\s+$/, '') };
}

export interface GatedSentence {
  text: string;
  para: boolean;
  cites: number[];
}

export interface GateReport {
  accepted: number;
  uncited: number;
  advice: string[];
  invalidCitations: number[];
}

export type Verdict = 'ok' | 'advice' | 'uncited' | 'empty';

const MIN_WORDS_NEEDING_CITATION = 7;

export class AnswerGate {
  private buffer = '';
  private readonly accepted: GatedSentence[] = [];
  private uncited = 0;
  private readonly advice: string[] = [];
  private readonly invalid = new Set<number>();

  constructor(private readonly valid: ReadonlySet<number>) {}

  push(chunk: string): GatedSentence[] {
    this.buffer += chunk;
    const { complete, rest } = splitSentences(this.buffer);
    this.buffer = rest;
    return complete.map((s) => this.check(s)).filter((s): s is GatedSentence => s !== null);
  }

  finish(): GatedSentence[] {
    const tail = this.buffer;
    this.buffer = '';
    // A closing paragraph break flushes the last sentence, finished or not.
    const { complete, rest } = splitSentences(`${tail}\n\n`);
    const pieces = [...complete, rest].filter((s) => s.trim());
    return pieces.map((s) => this.check(s)).filter((s): s is GatedSentence => s !== null);
  }

  private check(raw: string): GatedSentence | null {
    const para = raw.startsWith('\n\n');
    let s = raw.trim();
    if (!s) return null;
    // "It became law. [1]" reads better, and validates the same, as "It became law [1]."
    const after = /^(.*?)([.!?])((?:\s*\[\d+(?:\s*,\s*\d+)*\])+)\s*$/s.exec(s);
    if (after) s = `${after[1]}${after[3]}${after[2]}`;

    const cites: number[] = [];
    s = s.replace(/\s*\[(\d+(?:\s*,\s*\d+)*)\]/g, (_m, group: string) => {
      const nums = group.split(',').map((x) => Number(x.trim()));
      const ok = nums.filter((n) => this.valid.has(n));
      for (const n of nums) if (!this.valid.has(n)) this.invalid.add(n);
      for (const n of ok) if (!cites.includes(n)) cites.push(n);
      return ok.length ? ` ${ok.map((n) => `[${n}]`).join('')}` : '';
    });
    s = s.replace(/\]\s+\[/g, '][').replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();

    const advocacy = adviceInProse(s);
    if (advocacy) {
      this.advice.push(advocacy);
      return null;
    }
    const words = s.replace(/\[\d+\]/g, '').split(/\s+/).filter(Boolean).length;
    if (cites.length === 0 && words >= MIN_WORDS_NEEDING_CITATION) {
      this.uncited += 1;
      return null;
    }
    const out = { text: s, para: para && this.accepted.length > 0, cites };
    this.accepted.push(out);
    return out;
  }

  report(): GateReport {
    return {
      accepted: this.accepted.length,
      uncited: this.uncited,
      advice: [...this.advice],
      invalidCitations: Array.from(this.invalid).sort((a, b) => a - b),
    };
  }

  citationsUsed(): number[] {
    return Array.from(new Set(this.accepted.flatMap((s) => s.cites))).sort((a, b) => a - b);
  }

  verdict(): Verdict {
    if (this.advice.length > 0) return 'advice';
    if (this.accepted.length === 0) return 'empty';
    if (this.uncited > this.accepted.length * 0.5 || this.citationsUsed().length === 0) return 'uncited';
    return 'ok';
  }

  text(): string {
    return this.accepted
      .map((s, i) => (i === 0 ? s.text : s.para ? `\n\n${s.text}` : ` ${s.text}`))
      .join('');
  }
}
