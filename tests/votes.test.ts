import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseHouseRoll, parseSenateRoll } from '../server/sources/votes.ts';

describe('roll calls', () => {
  it('reads the House vote to agree to the Senate amendment to the Inflation Reduction Act', () => {
    const v = parseHouseRoll(readFileSync('tests/fixtures/votes/house-2022-420.xml', 'utf8'), 'https://clerk.house.gov/evs/2022/roll420.xml');
    expect(v).toMatchObject({ chamber: 'House', congress: 117, roll: 420, date: '2022-08-12', result: 'Passed', url: 'https://clerk.house.gov/Votes/2022420' });
    expect(v.overall).toEqual({ yea: 220, nay: 207, present: 0, notVoting: 4 });
    expect(v.byParty.find((p) => p.party === 'D')).toMatchObject({ yea: 220, nay: 0 });
    expect(v.byParty.find((p) => p.party === 'R')).toMatchObject({ yea: 0, nay: 207, notVoting: 4 });
    expect(v.members).toHaveLength(431);
    expect(v.members[0]).toMatchObject({ id: 'A000370', name: 'Adams', party: 'D', state: 'NC', vote: 'Yea' });
  });

  it('reads the Senate passage vote, split 50 to 50 with the tie broken', () => {
    const v = parseSenateRoll(readFileSync('tests/fixtures/votes/senate-117-2-325.xml', 'utf8'), 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1172/vote_117_2_00325.xml');
    expect(v).toMatchObject({ chamber: 'Senate', congress: 117, roll: 325, date: '2022-08-07' });
    expect(v.overall).toMatchObject({ yea: 50, nay: 50 });
    expect(v.tieBreaker).toBe('Vice President of the United States voted Yea to break the tie');
    expect(v.members.find((m) => m.id === 'S354')).toMatchObject({ name: 'Tammy Baldwin', party: 'D', vote: 'Yea' });
    expect(v.url).toBe('https://www.senate.gov/legislative/LIS/roll_call_votes/vote1172/vote_117_2_00325.htm');
  });
});
