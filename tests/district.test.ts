import { readFileSync } from 'node:fs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import type { Corpus } from '../server/corpus/db.ts';
import { clearHttpCache, setDiskCache, setFetcher } from '../server/lib/http.ts';
import { districtOf } from '../server/sources/census.ts';
import { fixtureCorpus } from './helpers.ts';

const answer = readFileSync('tests/fixtures/census/24-beacon-st.json', 'utf8');
let corpus: Corpus;
const asked: string[] = [];
beforeAll(async () => {
  ({ corpus } = await fixtureCorpus());
  setDiskCache(null);
  clearHttpCache();
  setFetcher(async (url) => {
    asked.push(url);
    return new Response(answer, { status: 200 });
  });
});
const app = () =>
  createApp({
    corpus,
    embedder: null,
    model: null,
    modelId: 'test',
    killSwitch: false,
    dailyBudget: 5,
    askPer10Min: 8,
    askPerDay: 40,
    keys: { congress: 'DEMO_KEY', fec: 'DEMO_KEY' },
    version: 'test',
    log: () => {},
  });

describe('finding members by address', () => {
  it('reads the 119th Congress district from the Census answer', () => {
    expect(districtOf(JSON.parse(answer))).toMatchObject({ state: 'MA', district: '7' });
  });

  it('returns the two senators and the representative, and asks the Census Bureau each time', async () => {
    const res = await request(app()).post('/api/district').send({ address: '24 Beacon St, Boston, MA 02133' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ found: true, state: 'MA', district: '7' });
    expect(res.body.members.filter((m: { chamber: string }) => m.chamber === 'Senate')).toHaveLength(2);
    expect(res.body.members.find((m: { chamber: string }) => m.chamber === 'House')).toMatchObject({ bioguide: 'P000617' });
    await request(app()).post('/api/district').send({ address: '24 Beacon St, Boston, MA 02133' });
    // Nothing is cached, so the second lookup goes out again.
    expect(asked.length).toBe(2);
    expect(asked[0]).toContain('vintage=ACS2025_Current');
  });

  it('asks for a real street address', async () => {
    expect((await request(app()).post('/api/district').send({ address: 'Boston' })).status).toBe(400);
  });
});
