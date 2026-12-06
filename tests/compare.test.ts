import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { clearHttpCache, replayFetcher, setDiskCache, setFetcher } from '../server/lib/http.ts';
import { parseBillStatus } from '../server/sources/billstatus.ts';
import { compareVersions, sectionDiff } from '../server/tools/policyDna.ts';
import type { BillDetail } from '../shared/types.ts';

let ira: BillDetail;
beforeAll(() => {
  setDiskCache(null);
  clearHttpCache();
  setFetcher(replayFetcher('tests/fixtures/http'));
  const { updated: _u, ...rest } = parseBillStatus(readFileSync('tests/fixtures/billstatus/117-hr-5376.xml', 'utf8'));
  ira = { ...rest, source: { billStatusUrl: '', fetched: '', freshness: null } };
});

describe('compareVersions', () => {
  it('compares any two stops, in either order, with the votes in between', async () => {
    const c = await compareVersions(ira, 'publ', 'eh');
    expect(c).toMatchObject({ from: 'eh', to: 'publ', fromLabel: 'Engrossed in House', toLabel: 'Public Law' });
    expect(c!.counts.removed).toBeGreaterThan(400);
    expect(c!.between.some((a) => /51 - 50/.test(a.text))).toBe(true);
    expect(await compareVersions(ira, 'eh', 'eh')).toBeNull();
    expect(await compareVersions(ira, 'eh', 'zz')).toBeNull();
  });

  it('diffs a section between non-adjacent stops', async () => {
    const d = await sectionDiff(ira, 'rh', 'publ', '10101|corporate alternative minimum tax');
    expect(d?.status).toMatch(/changed|added/);
    expect(d!.ops.length).toBeGreaterThan(0);
  });
});
