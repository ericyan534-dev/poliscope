import { describe, expect, it } from 'vitest';
import { normalizeHeading, normalizeNum, parseSections } from '../server/dna/sections.ts';
import { fixtureText } from './fixtures.ts';

describe('parseSections', () => {
  const eas = parseSections(fixtureText('BILLS-117hr5376eas'));
  const eh = parseSections(fixtureText('BILLS-117hr5376eh'));
  const publ = parseSections(fixtureText('PLAW-117publ169'));

  it('reads the Senate amendment as the bill DTD, without quoted sections', () => {
    const nums = eas.map((s) => s.num);
    expect(nums).toContain('10101');
    expect(nums).not.toContain('56A'); // quoted into the Internal Revenue Code by section 10101
    const amt = eas.find((s) => s.num === '10101');
    expect(amt?.heading).toBe('Corporate alternative minimum tax');
    expect(amt?.text).toMatch(/adjusted financial statement income/i);
    expect(amt?.path).toMatch(/^Title I: Committee on Finance/);
  });

  it('reads the House-passed text with its larger structure', () => {
    expect(eh.length).toBeGreaterThan(400);
    expect(eh.length).toBeGreaterThan(eas.length * 2);
    expect(eh.find((s) => s.num === '10001')?.heading).toBe('Definitions');
  });

  it('reads the public law in USLM with the same sections as the Senate text', () => {
    const lawNums = new Set(publ.map((s) => s.num));
    expect(lawNums.has('10101')).toBe(true);
    expect(publ.find((s) => s.num === '10101')?.heading).toBe('Corporate alternative minimum tax');
    expect(Math.abs(publ.length - eas.length)).toBeLessThanOrEqual(3);
  });

  it('gives every section a unique key', () => {
    for (const list of [eas, eh, publ]) {
      expect(new Set(list.map((s) => s.key)).size).toBe(list.length);
    }
  });
});

describe('normalizers', () => {
  it('normalizes section numbers from both schemas', () => {
    expect(normalizeNum('SEC. 10101.')).toBe('10101');
    expect(normalizeNum('“SEC. 56A.')).toBe('56A');
    expect(normalizeNum('SECTION 1.')).toBe('1');
    expect(normalizeNum('10001.')).toBe('10001');
  });
  it('normalizes headings across case and punctuation', () => {
    expect(normalizeHeading('CORPORATE ALTERNATIVE MINIMUM TAX.')).toBe(normalizeHeading('Corporate alternative minimum tax'));
  });
});
