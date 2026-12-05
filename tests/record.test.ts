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

import { versionCite } from '../server/tools/answerGrounder.ts';

describe('versionCite', () => {
  it('cites bill versions and public laws in the manner of the Bluebook', () => {
    expect(versionCite('H.R. 5376', 117, 'eh', '2021-11-19', null)).toBe('H.R. 5376, 117th Cong. (as passed by House, Nov. 19, 2021)');
    expect(versionCite('H.R. 5376', 117, 'eas', '2022-08-07', null)).toBe('H.R. 5376, 117th Cong. (as amended and passed by Senate, Aug. 7, 2022)');
    expect(versionCite('H.R. 5376', 117, 'publ', '2022-08-16', '117-169')).toBe('Pub. L. No. 117-169 (2022)');
    expect(versionCite('S. 4512', 119, 'is', '2026-05-13', null)).toBe('S. 4512, 119th Cong. (as introduced in Senate, May 13, 2026)');
  });
});
