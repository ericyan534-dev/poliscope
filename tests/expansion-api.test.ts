// The expansion endpoints, against upstream responses recorded from the production host
// (tests/fixtures/http-expansion, see scripts/record-expansion.ts). No request leaves the test.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { MemberProfile, OrgProfile, RollCall, RulesReport, Ld203Summary } from '../shared/types.ts';
import { createApp } from '../server/app.ts';
import { clearHttpCache, replayFetcher, setDiskCache, setFetcher } from '../server/lib/http.ts';
import type { Corpus } from '../server/corpus/db.ts';
import { fixtureCorpus } from './helpers.ts';

let corpus: Corpus;
beforeAll(async () => {
  ({ corpus } = await fixtureCorpus());
  setDiskCache(null);
  clearHttpCache();
  setFetcher(replayFetcher('tests/fixtures/http-expansion'));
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

describe('votes', () => {
  it('returns the CHIPS Act roll calls with each member, Senate ids mapped to Bioguide', async () => {
    const res = await request(app()).get('/api/bills/117-hr-4346/votes');
    expect(res.status).toBe(200);
    const votes = res.body.votes as RollCall[];
    expect(votes.map((v) => `${v.chamber} ${v.roll}`)).toEqual(['House 239', 'Senate 271', 'House 404']);
    const senate = votes[1]!;
    expect(senate.overall).toMatchObject({ yea: 64, nay: 33 });
    expect(senate.members.filter((m) => /^[A-Z]\d{6}$/.test(m.id)).length).toBeGreaterThan(90);
    expect(votes[2]!.overall).toMatchObject({ yea: 243, nay: 187 });
    // House members carry full names from the members table, in place of the Clerk's surname.
    expect(votes[0]!.members.find((m) => m.id === 'K000391')?.name).toBe('Raja Krishnamoorthi');
  });
});

describe('rules', () => {
  it('counts Federal Register documents citing the Inflation Reduction Act', async () => {
    const res = await request(app()).get('/api/bills/117-hr-5376/rules');
    const rules = res.body.rules as RulesReport;
    expect(rules).toMatchObject({ law: '117-169', mentions: 157 });
    expect(rules.finalRules).toBeGreaterThan(0);
    expect(rules.rules.length).toBeGreaterThan(0);
  });

  it('returns no rules for a bill that did not become law', async () => {
    const res = await request(app()).get('/api/bills/118-hr-7521/rules');
    expect(res.body).toEqual({ billId: '118-hr-7521', rules: null });
  });
});

describe('lobbying firms and organisations', () => {
  it('sums a firm’s LD-203 contributions for a year by payee', async () => {
    const res = await request(app()).get('/api/registrants/32098/contributions?year=2024');
    const s = res.body as Ld203Summary;
    expect(s.registrant).toMatch(/K&L Gates/i);
    expect(s.contributions).toBe(2724);
    expect(s.payees[0]!.total).toBeGreaterThanOrEqual(s.payees[1]!.total);
    expect(s.complete).toBe(true);
    // A complete answer for a past year may be kept at the edge for 30 days.
    expect(res.headers['x-store-ttl']).toBe(String(30 * 24 * 3600));
  });

  it('lists the years in which a firm filed LD-203 reports', async () => {
    const { contributionYears } = await import('../server/sources/lda.ts');
    const years = await contributionYears(32098, undefined, new Date('2026-12-06T12:00:00Z'));
    expect(years[0]).toEqual({ year: 2026, reports: 51 });
    expect(years.map((y) => y.year)).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019]);
  });

  it('rejects a year before LD-203 existed', async () => {
    expect((await request(app()).get('/api/registrants/32098/contributions?year=2001')).status).toBe(400);
  });

  it('finds an organisation and profiles what it lobbied on', async () => {
    const hits = (await request(app()).get('/api/orgs?q=bytedance')).body.hits;
    expect(hits[0].name).toBe('Bytedance Inc.');
    const p = (await request(app()).get('/api/orgs/profile?name=BYTEDANCE%20INC.&from=2023&to=2024')).body as OrgProfile;
    expect(p.years).toEqual([2024, 2023]);
    expect(p.filingCount).toBe(27);
    expect(p.bills.find((b) => b.id === '118-hr-7521')?.title).toMatch(/Foreign Adversary/i);
    expect(p.bills.every((b) => !('context' in b))).toBe(true);
  });
});

describe('bill numbers in lobbying reports', () => {
  it('moves a number to the Congress before when only that bill’s title matches the report', async () => {
    const { resolveMention } = await import('../server/app.ts');
    const r = resolveMention(corpus, { id: '119-hr-7521', filings: 2, years: [2025], context: 'H.R. 7521 - Protecting Americans from Foreign Adversary Controlled Applications Act' });
    expect(r).toMatchObject({ id: '118-hr-7521', matched: true });
    const own = resolveMention(corpus, { id: '118-hr-7521', filings: 1, years: [2024], context: 'H.R. 7521, foreign adversary controlled applications' });
    expect(own).toMatchObject({ id: '118-hr-7521', matched: true });
    const bare = resolveMention(corpus, { id: '118-hr-7521', filings: 1, years: [2024], context: 'HR 7521' });
    expect(bare.matched).toBe(false);
  });
});

describe('members', () => {
  it('finds members by name', async () => {
    const res = await request(app()).get('/api/members?q=stefanik');
    expect(res.body.hits[0]).toMatchObject({ bioguide: 'S001196', chamber: 'House', state: 'NY' });
  });

  it('lists a state’s current delegation, senators first', async () => {
    const hits = (await request(app()).get('/api/members?q=Massachusetts')).body.hits as { chamber: string; state: string; current: boolean }[];
    expect(hits.length).toBe(11);
    expect(hits.slice(0, 2).every((h) => h.chamber === 'Senate')).toBe(true);
    expect(hits.every((h) => h.state === 'MA' && h.current)).toBe(true);
    expect((await request(app()).get('/api/members?q=ma')).body.hits.length).toBe(11);
  });

  it('profiles a member with committees, sponsored bills and the committees that gave to the campaign', async () => {
    const res = await request(app()).get('/api/members/K000391');
    const m = res.body as MemberProfile;
    expect(m.name).toBe('Raja Krishnamoorthi');
    expect(m.committees.length).toBeGreaterThan(0);
    expect(m.money.totals.length).toBeGreaterThan(0);
    expect(m.money.gifts.length).toBeGreaterThan(0);
    expect(m.money.gifts[0]!.total).toBeGreaterThanOrEqual(m.money.gifts.at(-1)!.total);
  });

  it('pages a member’s sponsored bills by kind and policy area', async () => {
    const all = (await request(app()).get('/api/members/K000391/sponsored')).body;
    expect(all.total).toBeGreaterThan(0);
    expect(all.areas.reduce((n: number, a: { count: number }) => n + a.count, 0)).toBe(all.total);
    const area = all.areas[0].area as string;
    const one = (await request(app()).get(`/api/members/K000391/sponsored?area=${encodeURIComponent(area)}`)).body;
    expect(one.total).toBe(all.areas[0].count);
    expect(one.bills.every((b: { policyArea: string }) => b.policyArea === area || area === 'No policy area assigned')).toBe(true);
    const bills = (await request(app()).get('/api/members/K000391/sponsored?kind=bills')).body;
    expect(bills.bills.every((b: { type: string }) => !['hres', 'sres', 'hconres', 'sconres'].includes(b.type))).toBe(true);
    expect((await request(app()).get('/api/members/Z999999/sponsored')).status).toBe(404);
  });

  it('answers 404 for an unknown or malformed id', async () => {
    expect((await request(app()).get('/api/members/Z999999')).status).toBe(404);
    expect((await request(app()).get('/api/members/robert')).status).toBe(404);
  });
});

describe('followed bills', () => {
  it('returns each followed bill’s status from the index, and marks ids it does not hold', async () => {
    const res = await request(app()).get('/api/bills/status?ids=117-hr-5376,118-hr-7521,999-hr-1');
    expect(res.status).toBe(200);
    expect(res.body.bills[0]).toMatchObject({ id: '117-hr-5376', found: true, status: 'Became law' });
    expect(res.body.bills[1]).toMatchObject({ id: '118-hr-7521', found: true });
    expect(res.body.bills[2]).toEqual({ id: '999-hr-1', found: false });
  });
});

describe('a large bill’s page', () => {
  it('serves a brief from the index and a record without its longest lists', async () => {
    const brief = await request(app()).get('/api/bills/117-hr-5376/brief');
    expect(brief.body).toMatchObject({ id: '117-hr-5376', citation: 'H.R. 5376', status: 'Became law' });
    const rec = await request(app()).get('/api/bills/117-hr-5376');
    expect(rec.body.amendments).toEqual([]);
    expect(rec.body.amendmentCount).toBeGreaterThan(0);
    expect(rec.body.summary.split('\n').length).toBeLessThanOrEqual(6);
    expect(rec.body.summaryParagraphs).toBeGreaterThan(6);
    expect(rec.headers['x-store-ttl']).toBe(String(30 * 24 * 3600));
    const full = await request(app()).get('/api/bills/117-hr-5376/summary');
    expect(full.body.summary.split('\n').length).toBe(rec.body.summaryParagraphs);
    expect((await request(app()).get('/api/bills/99-hr-1/brief')).status).toBe(404);
  });
});

describe('CRS reports on a bill', () => {
  it('puts the reports about the bill first', async () => {
    const res = await request(app()).get('/api/bills/117-hr-5376/crs');
    expect(res.body.reports.length).toBeGreaterThan(0);
    expect(res.body.reports[0].title).toMatch(/Inflation Reduction|Build Back Better/);
  });
});
