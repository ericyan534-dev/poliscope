import { describe, expect, it } from 'vitest';
import { alignSections, wordDiff } from '../server/dna/align.ts';
import { parseSections, type Section } from '../server/dna/sections.ts';
import { fixtureText } from './fixtures.ts';

function sec(num: string, heading: string, text: string): Section {
  return { key: `${num}|${heading.toLowerCase()}`, num, heading, path: '', text };
}

describe('alignSections', () => {
  it('matches by heading even when the number moved, and by number when the heading was renamed', () => {
    const a = [
      sec('1', 'Short title', 'This Act may be cited as the A Act.'),
      sec('2', 'Grants', 'The Secretary shall award grants to States for roads.'),
      sec('3', 'Repeal', 'Section 5 of the Highway Act is repealed.'),
      sec('4', 'Old report', 'A report on tolls is due in 2020.'),
    ];
    const b = [
      sec('1', 'Short title', 'This Act may be cited as the A Act.'),
      sec('7', 'Grants', 'The Secretary shall award grants to States for roads and bridges.'),
      sec('3', 'Repeal of section 5', 'Section 5 of the Highway Act is repealed.'),
      sec('9', 'Study', 'The Comptroller General shall study ferries.'),
    ];
    const r = alignSections(a, b);
    expect(r.counts).toEqual({ added: 1, removed: 1, changed: 2, unchanged: 1 });
    const grants = r.sections.find((s) => s.heading === 'Grants');
    expect(grants).toMatchObject({ status: 'changed', fromKey: a[1]!.key, wordsAdded: 2, wordsRemoved: 0 });
    expect(r.sections.find((s) => s.heading === 'Repeal of section 5')).toMatchObject({ status: 'changed', fromKey: a[2]!.key });
    expect(r.sections.find((s) => s.status === 'removed')?.heading).toBe('Old report');
    expect(r.sections.find((s) => s.status === 'added')?.heading).toBe('Study');
  });

  it('treats punctuation and case differences between schemas as unchanged', () => {
    const a = [sec('10101', 'Corporate alternative minimum tax', '(a) Imposition of tax (1) In general Paragraph (2)')];
    const b = [sec('10101', 'CORPORATE ALTERNATIVE MINIMUM TAX', '(a) Imposition of Tax .— (1) In general .— Paragraph (2)')];
    expect(alignSections(a, b).counts.unchanged).toBe(1);
  });

  it('finds that the Senate replaced the House text of the Inflation Reduction Act', () => {
    const eh = parseSections(fixtureText('BILLS-117hr5376eh'));
    const eas = parseSections(fixtureText('BILLS-117hr5376eas'));
    const r = alignSections(eh, eas);
    expect(r.counts.removed).toBeGreaterThan(400);
    expect(r.counts.added + r.counts.changed + r.counts.unchanged).toBe(eas.length);
    expect(r.counts.removed + r.counts.changed + r.counts.unchanged).toBe(eh.length);
    const publ = parseSections(fixtureText('PLAW-117publ169'));
    const law = alignSections(eas, publ);
    expect(law.counts.unchanged).toBeGreaterThan(publ.length * 0.9);
  });
});

describe('wordDiff', () => {
  it('produces word-level insertions and deletions that rebuild both texts', () => {
    const ops = wordDiff('the cap is 35 dollars per month', 'the cap is 35 dollars per month for Medicare enrollees');
    expect(ops.filter((o) => o.op === 'ins').map((o) => o.text.trim())).toEqual(['for Medicare enrollees']);
    const a = 'Section 5 applies to plans beginning in 2023.';
    const b = 'Section 5 applies to plans beginning in 2026.';
    const d = wordDiff(a, b);
    expect(d.filter((o) => o.op !== 'ins').map((o) => o.text).join('')).toBe(a);
    expect(d.filter((o) => o.op !== 'del').map((o) => o.text).join('')).toBe(b);
  });

  it('ignores schema punctuation when comparing', () => {
    const d = wordDiff('(a) In general Paragraph (2)', '(a) In general .— Paragraph (2)');
    expect(d.every((o) => o.op === 'eq')).toBe(true);
  });
});
