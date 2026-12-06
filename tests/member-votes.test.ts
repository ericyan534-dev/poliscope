import { readFileSync } from 'node:fs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp, rollCallUrl } from '../server/app.ts';
import type { Corpus } from '../server/corpus/db.ts';
import { parseHouseRoll } from '../server/sources/votes.ts';
import { PASSAGE, billIdOf, castOf, csvLine } from '../scripts/ingest-votes.ts';
import { fixtureCorpus } from './helpers.ts';

let corpus: Corpus;
beforeAll(async () => {
  ({ corpus } = await fixtureCorpus());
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

describe('reading the roll-call files', () => {
  it('maps bill numbers, cast codes and passage questions', () => {
    expect(billIdOf(118, 'HJRES7')).toBe('118-hjres-7');
    expect(billIdOf(117, 'HR5376')).toBe('117-hr-5376');
    expect(billIdOf(118, 'PN786')).toBeNull();
    expect([1, 2, 3, 4, 6, 7, 9, 0].map(castOf)).toEqual([1, 1, 1, 2, 2, 3, 4, null]);
    expect(PASSAGE.test('On Motion to Suspend the Rules and Pass, as Amended')).toBe(true);
    expect(PASSAGE.test('On Agreeing to the Amendment')).toBe(false);
    expect(PASSAGE.test('On the Cloture Motion')).toBe(false);
    expect(csvLine('118,House,"BIDEN, Joseph",B000444')).toEqual(['118', 'House', 'BIDEN, Joseph', 'B000444']);
  });

  it('builds each chamber’s own address for a roll call', () => {
    expect(rollCallUrl({ chamber: 'House', congress: 117, session: 2, roll: 420, date: '2022-08-12' })).toBe('https://clerk.house.gov/Votes/2022420');
    expect(rollCallUrl({ chamber: 'Senate', congress: 117, session: 2, roll: 325, date: '2022-08-07' })).toBe(
      'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1172/vote_117_2_00325.htm',
    );
  });
});

describe('a member’s votes', () => {
  it('lists votes on passage with counts, and agrees with the Clerk’s own record', async () => {
    const res = await request(app()).get('/api/members/K000391/votes');
    expect(res.body.available).toBe(true);
    const c = res.body.counts;
    expect(c.all).toBe(c.yea + c.nay + c.present + c.missed);
    expect(res.body.votes[0].date >= res.body.votes[1].date).toBe(true);
    const ira = (await request(app()).get('/api/members/K000391/votes?cast=yea&page=0')).body.votes as { billId: string }[];
    expect(ira.length).toBeGreaterThan(0);
    // The Clerk's XML for roll 420 of 2022 records the same vote.
    const xml = parseHouseRoll(readFileSync('tests/fixtures/votes/house-2022-420.xml', 'utf8'), 'https://clerk.house.gov/evs/2022/roll420.xml');
    expect(xml.members.find((m) => m.id === 'K000391')?.vote).toBe('Yea');
    const all = (await request(app()).get('/api/members/K000391/votes?page=0')).body;
    let found: { vote: string; url: string } | undefined;
    for (let p = 0; p < 40 && !found; p += 1) {
      const page = (await request(app()).get(`/api/members/K000391/votes?page=${p}`)).body.votes as { roll: number; date: string; vote: string; url: string }[];
      if (page.length === 0) break;
      found = page.find((v) => v.roll === 420 && v.date === '2022-08-12');
    }
    expect(all.counts.all).toBeGreaterThan(1000);
    expect(found).toMatchObject({ vote: 'Yea', url: 'https://clerk.house.gov/Votes/2022420' });
  });

  it('filters to missed votes', async () => {
    const res = await request(app()).get('/api/members/K000391/votes?cast=missed');
    expect(res.body.votes.every((v: { vote: string }) => v.vote === 'Not voting')).toBe(true);
    expect(res.body.votes.length).toBe(Math.min(25, res.body.counts.missed));
  });
});
