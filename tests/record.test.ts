import { describe, expect, it } from 'vitest';
import { firstSentence } from '../server/tools/recordAnswer.ts';

describe('firstSentence', () => {
  it('skips CRS heading lines and returns the first sentence of prose', () => {
    const summary =
      'TITLE I--COMMITTEE ON FINANCE Subtitle A--Deficit Reduction Part 1--Corporate Tax Reform (Sec. 10101)\nThis bill provides funding, establishes programs, and otherwise modifies provisions relating to a broad array of areas. It also does more.';
    expect(firstSentence(summary)).toBe(
      'This bill provides funding, establishes programs, and otherwise modifies provisions relating to a broad array of areas.',
    );
  });
});
