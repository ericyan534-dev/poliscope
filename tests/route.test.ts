import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBillStatus } from '../server/sources/billstatus.ts';
import { routeOf } from '../web/src/lib/route.ts';
import type { BillDetail } from '../shared/types.ts';

function bill(file: string): BillDetail {
  const { updated: _u, ...rest } = parseBillStatus(readFileSync(`tests/fixtures/billstatus/${file}.xml`, 'utf8'));
  return { ...rest, source: { billStatusUrl: '', fetched: '', freshness: null } };
}

describe('routeOf', () => {
  it('draws the Inflation Reduction Act as a complete route from the House to law', () => {
    const r = routeOf(bill('117-hr-5376'));
    expect(r.map((s) => s.id)).toEqual(['introduced', 'committee', 'passed-origin', 'other-chamber', 'passed-other', 'resolving', 'president', 'law']);
    expect(r.every((s) => s.reached)).toBe(true);
    expect(r.find((s) => s.id === 'passed-origin')).toMatchObject({ line: 'house', label: 'Passed the House', date: '2021-11-19' });
    expect(r.find((s) => s.id === 'passed-other')).toMatchObject({ line: 'senate', label: 'Passed the Senate', date: '2022-08-07' });
    expect(r.find((s) => s.id === 'law')).toMatchObject({ line: 'president', label: 'Became law', date: '2022-08-16' });
    expect(r.find((s) => s.id === 'passed-other')!.versions.map((v) => v.code)).toEqual(['eas']);
    expect(r.find((s) => s.id === 'law')!.versions.map((v) => v.code)).toEqual(['publ']);
    expect(r.flatMap((s) => s.versions).length).toBe(6);
  });

  it('stops the TikTok bill in the Senate and marks the rest of the route as not yet travelled', () => {
    const r = routeOf(bill('118-hr-7521'));
    const reached = r.filter((s) => s.reached).map((s) => s.id);
    expect(reached).toEqual(['introduced', 'committee', 'passed-origin', 'other-chamber']);
    expect(r.find((s) => s.id === 'passed-origin')!.actions.some((a) => /352 - 65/.test(a.text))).toBe(true);
    expect(r.find((s) => s.id === 'law')).toMatchObject({ reached: false, date: null });
    expect(r.find((s) => s.id === 'other-chamber')).toMatchObject({ line: 'senate', label: 'In the Senate' });
  });
});
