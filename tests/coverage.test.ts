import { describe, expect, it } from 'vitest';
import { crsCoverage, meetingsCoverage } from '../server/app.ts';
import { fixtureCorpus } from './helpers.ts';

describe('coverage while loads run newest first', () => {
  it('names the first year of the oldest Congress whose hearings are all in', async () => {
    const { corpus } = await fixtureCorpus();
    const set = (k: string, v: unknown) => corpus.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(k, JSON.stringify(v));
    set('meetings_coverage', { 119: { listed: 10, fetched: 10 }, 118: { listed: 8, fetched: 8 }, 117: { listed: 9, fetched: 3 }, 116: { listed: 5, fetched: 5 } });
    expect(meetingsCoverage(corpus)).toEqual({ fromYear: 2023, complete: false });
    set('meetings_coverage', { 119: { listed: 10, fetched: 10 }, 118: { listed: 8, fetched: 8 } });
    expect(meetingsCoverage(corpus)).toEqual({ fromYear: 2023, complete: true });
    set('crs_coverage', { listed: 100, fetched: 40, completeAfter: '2025-03-01' });
    expect(crsCoverage(corpus)).toEqual({ completeAfter: '2025-03-01', complete: false, listed: 100, fetched: 40 });
  });
});
