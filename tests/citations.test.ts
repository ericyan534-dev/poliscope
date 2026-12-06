import { describe, expect, it } from 'vitest';
import { AnswerGate, splitSentences } from '../server/graph/citations.ts';

const passages = new Set([1, 2, 3]);

describe('splitSentences', () => {
  it('keeps citations, abbreviations and bill numbers inside their sentence', () => {
    const { complete, rest } = splitSentences(
      'H.R. 5376 passed the Senate on Aug. 7, 2022 [2]. The vote was 51 to 50 [3]. Then the U.S. House agreed',
    );
    expect(complete).toEqual(['H.R. 5376 passed the Senate on Aug. 7, 2022 [2].', 'The vote was 51 to 50 [3].']);
    expect(rest).toBe('Then the U.S. House agreed');
  });

  it('waits when a citation may still follow the period', () => {
    expect(splitSentences('It became law. ').complete).toEqual([]);
    const r = splitSentences('It became law. [1] Next');
    expect(r.complete).toEqual(['It became law. [1]']);
  });

  it('treats a blank line as a paragraph break', () => {
    const r = splitSentences('First point [1].\n\nSecond point [2]. More');
    expect(r.complete).toEqual(['First point [1].', '\n\nSecond point [2].']);
  });
});

describe('AnswerGate', () => {
  it('passes cited sentences and strips citations to passages that do not exist', () => {
    const gate = new AnswerGate(passages);
    const out = [
      ...gate.push('The Senate replaced the House text [2][7]. It passed 51 to 50 [3, 9]. '),
      ...gate.push('Afterward the House agreed [1].'),
      ...gate.finish(),
    ];
    expect(out.map((s) => s.text)).toEqual([
      'The Senate replaced the House text [2].',
      'It passed 51 to 50 [3].',
      'Afterward the House agreed [1].',
    ]);
    expect(gate.report()).toMatchObject({ invalidCitations: [7, 9], accepted: 3, uncited: 0, advice: [] });
    expect(gate.verdict()).toBe('ok');
    expect(gate.citationsUsed()).toEqual([1, 2, 3]);
  });

  it('withholds substantive sentences that cite nothing valid', () => {
    const gate = new AnswerGate(passages);
    gate.push('The bill caps insulin at $35 a month for Medicare enrollees [1]. ');
    gate.push('It will save families billions of dollars every single year [8]. ');
    gate.push('In short, yes.');
    const out = [...gate.finish()];
    expect(out.map((s) => s.text)).toEqual(['In short, yes.']);
    expect(gate.report().uncited).toBe(1);
  });

  it('fails the answer when it advocates or when most sentences are uncited', () => {
    const advocacy = new AnswerGate(passages);
    advocacy.push('The bill caps insulin prices [1]. You should support it because it helps [2].');
    advocacy.finish();
    expect(advocacy.report().advice).toEqual(['You should']);
    expect(advocacy.verdict()).toBe('advice');

    const thin = new AnswerGate(passages);
    thin.push('The bill does many things for many people. It changes a great number of programs. It was passed [1].');
    thin.finish();
    expect(thin.verdict()).toBe('uncited');

    const empty = new AnswerGate(passages);
    empty.finish();
    expect(empty.verdict()).toBe('empty');
  });

  it('builds the final text with paragraphs', () => {
    const gate = new AnswerGate(passages);
    gate.push('One [1].\n\nTwo [2].');
    gate.finish();
    expect(gate.text()).toBe('One [1].\n\nTwo [2].');
  });
});

import { renumber } from '../server/graph/graph.ts';

describe('renumber', () => {
  it('numbers sources by first citation, keeps uncited ones after, and drops unknown marks', () => {
    const p = (n: number) => ({ n, kind: 'bill' as const, label: `p${n}`, url: `https://www.congress.gov/${n}`, text: '' });
    const r = renumber('A [12]. B [3][12]. C [99].', [p(1), p(3), p(12)]);
    expect(r.text).toBe('A [1]. B [2][1]. C.');
    expect(r.passages.map((x) => [x.n, x.label])).toEqual([[1, 'p12'], [2, 'p3'], [3, 'p1']]);
  });
});
