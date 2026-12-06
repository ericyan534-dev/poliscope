import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveStatus, parseBillStatus, stripHtml } from '../server/sources/billstatus.ts';

const ira = parseBillStatus(readFileSync('tests/fixtures/billstatus/117-hr-5376.xml', 'utf8'));
const tiktok = parseBillStatus(readFileSync('tests/fixtures/billstatus/118-hr-7521.xml', 'utf8'));

describe('parseBillStatus', () => {
  it('reads identity, titles and sponsor of the Inflation Reduction Act', () => {
    expect(ira.id).toBe('117-hr-5376');
    expect(ira.citation).toBe('H.R. 5376');
    expect(ira.title).toBe('Inflation Reduction Act of 2022');
    expect(ira.officialTitle).toMatch(/reconciliation pursuant to title II of S\. Con\. Res\. 14/);
    expect(ira.shortTitles).toContain('Build Back Better Act');
    expect(ira.sponsor).toMatchObject({ bioguideId: 'Y000062', name: 'John A. Yarmuth', party: 'D', state: 'KY' });
    expect(ira.url).toBe('https://www.congress.gov/bill/117th-congress/house-bill/5376');
  });

  it('marks the bill as law with its public law number', () => {
    expect(ira.status).toBe('Became law');
    expect(ira.law).toBe('117-169');
  });

  it('lists the six text versions in legislative order with govinfo links', () => {
    expect(ira.versions.map((v) => v.code)).toEqual(['rh', 'eh', 'pcs', 'eas', 'enr', 'publ']);
    const eas = ira.versions.find((v) => v.code === 'eas');
    expect(eas).toMatchObject({
      label: 'Engrossed Amendment Senate',
      date: '2022-08-07',
      url: 'https://www.govinfo.gov/app/details/BILLS-117hr5376eas',
    });
    expect(ira.versions.at(-1)?.url).toBe('https://www.govinfo.gov/app/details/PLAW-117publ169');
  });

  it('keeps the Senate passage vote with its roll call', () => {
    const passed = ira.actions.find((a) => /Passed Senate with an amendment/.test(a.text));
    expect(passed?.text).toMatch(/51 - 50/);
    expect(passed?.vote?.roll).toBe(325);
    expect(passed?.chamber).toBe('Senate');
  });

  it('reads amendments with sponsor and congress.gov link', () => {
    expect(ira.amendments.length).toBe(295);
    const a = ira.amendments.find((m) => m.label === 'S.Amdt. 5488');
    expect(a?.sponsor).toBe('Mark R. Warner (D-VA)');
    expect(a?.url).toBe('https://www.congress.gov/amendment/117th-congress/senate-amendment/5488');
  });

  it('strips CRS summary markup', () => {
    expect(ira.summary.length).toBeGreaterThan(200);
    expect(ira.summary).not.toMatch(/<p>|<\/?strong>/);
  });

  it('reads cosponsors with dates and the original flag, and deduplicates actions', () => {
    expect(tiktok.cosponsorCount).toBe(54);
    expect(tiktok.cosponsors[0]).toMatchObject({ bioguideId: 'K000391', original: true, date: '2024-03-05' });
    expect(tiktok.status).toBe('Passed House');
    const keys = tiktok.actions.map((a) => `${a.date}|${a.text}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('deriveStatus', () => {
  it('distinguishes chambers, vetoes and law', () => {
    expect(deriveStatus([{ text: 'Introduced in House' }], [])).toBe('Introduced');
    expect(deriveStatus([{ text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }], [])).toBe('Passed Senate');
    expect(deriveStatus([{ text: 'Passed House' }, { text: 'Passed Senate' }], [])).toBe('Passed both chambers');
    expect(deriveStatus([{ text: 'Vetoed by President.' }], [])).toBe('Vetoed');
    expect(deriveStatus([], ['117-169'])).toBe('Became law');
  });
});

describe('stripHtml', () => {
  it('keeps paragraph breaks and decodes entities', () => {
    expect(stripHtml('<p>A &amp; B</p><p>C</p>')).toBe('A & B\nC');
  });
});

describe('committees, reports and cost estimates', () => {
  it('reads the committees with dated activity, the House report and CBO estimates', () => {
    const budget = ira.committees.find((c) => c.code === 'hsbu00');
    expect(budget).toMatchObject({ name: 'Budget Committee', chamber: 'House' });
    expect(budget?.activities[0]).toEqual({ name: 'Reported original measure', date: '2021-09-28' });
    expect(ira.reports[0]).toEqual({
      citation: 'H. Rept. 117-130,Book 1',
      url: 'https://www.congress.gov/congressional-report/117th-congress/house-report/130/1',
    });
    expect(ira.costEstimates.length).toBe(37);
    expect(ira.costEstimates.every((e) => e.url.startsWith('https://www.cbo.gov/'))).toBe(true);
    expect(tiktok.committees.some((c) => /Energy and Commerce/.test(c.name))).toBe(true);
  });
});

describe('related bills', () => {
  it('lists the bills BILLSTATUS relates, with the relationship and their latest action', () => {
    expect(ira.relatedBills.length).toBe(74);
    expect(ira.relatedBills[0]).toMatchObject({ id: '117-hr-1791', citation: 'H.R. 1791', title: 'CHIPP Act', relationships: ['Related bill'] });
    const h815 = tiktok.relatedBills.find((r) => r.id === '118-hr-815');
    expect(h815?.latestAction.text).toBe('Became Public Law No: 118-50.');
  });
});
