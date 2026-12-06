import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { billsMentioned, groupByClient, summariseContributions, summariseOrg, titlesNamed } from '../server/sources/lda.ts';

const clientFilings = JSON.parse(readFileSync('tests/fixtures/lda/lda-client-filings.json', 'utf8')).results;

describe('lobbying in depth', () => {
  it('finds the bill numbers written in issue text, for the Congress sitting that year', () => {
    expect(billsMentioned('H.R. 7521, Protecting Americans; S. 686, RESTRICT Act; H.Res. 12', 2024)).toEqual(['118-hr-7521', '118-s-686', '118-hres-12']);
    expect(billsMentioned('HR5376 and S.J.Res. 4', 2022)).toEqual(['117-hr-5376', '117-sjres-4']);
  });

  it('keeps the lobbyists named on activities that mention the bill', () => {
    const groups = groupByClient(clientFilings, { type: 'hr', number: 7521 });
    const bd = groups.find((g) => /Bytedance/i.test(g.client));
    expect(bd?.clientId).toBe(140427);
    expect(bd?.registrantIds[0]).toBe(32098);
    expect(bd?.lobbyists.length).toBeGreaterThan(0);
  });

  it('summarises an organisation by year, issue and bill', () => {
    const p = summariseOrg({ name: 'BYTEDANCE INC.', years: [2024], filings: clientFilings, complete: true });
    expect(p.filingCount).toBe(clientFilings.length);
    expect(p.byYear[0]?.year).toBe(2024);
    expect(p.bills.some((b) => b.id === '118-hr-7521')).toBe(true);
    expect(p.issues.length).toBeGreaterThan(0);
    expect(p.recent[0]?.url).toMatch(/^https:\/\/lda\.gov\/filings\/public\/filing\//);
  });

  it('sums LD-203 contributions by payee, since each is a separate payment', () => {
    const report = (items: object[]) => ({
      filing_uuid: 'u',
      filing_year: 2024,
      filing_document_url: 'https://lda.gov/filings/public/contribution/u/print/',
      registrant: { id: 32098, name: 'K&L GATES, LLP' },
      contribution_items: items,
    });
    const s = summariseContributions('K&L GATES, LLP', 2024, [
      report([
        { payee_name: 'BLUE DOGS PAC', honoree_name: 'Supporting members of the Blue Dog Coalition', amount: '2000.00' },
        { payee_name: 'ACROSS THE AISLE PAC', honoree_name: 'Supporting members of the Across the Aisle PAC', amount: '1500.00' },
      ]),
      report([{ payee_name: 'BLUE DOGS PAC', honoree_name: 'Supporting members of the Blue Dog Coalition', amount: '500.00' }]),
      report([]),
    ], true);
    expect(s).toMatchObject({ registrant: 'K&L Gates, LLP', reports: 3, reportsWithContributions: 2, contributions: 3, total: 4000 });
    expect(s.payees[0]).toMatchObject({ payee: 'Blue Dogs PAC', total: 2500, count: 2 });
    expect(s.filers).toEqual([expect.objectContaining({ filer: 'The firm itself', isFirm: true, total: 4000, count: 3 })]);
  });
});

describe('titles a bill number carried', () => {
  const filing = (uuid: string, description: string) =>
    ({
      filing_uuid: uuid,
      filing_year: 2022,
      lobbying_activities: [{ description, lobbyists: [] }],
    }) as unknown as Parameters<typeof titlesNamed>[0][number];
  const ira = { type: 'hr' as const, number: 5376, title: 'Inflation Reduction Act of 2022', shortTitles: ['Build Back Better Act'] };

  it('sorts filings by which of the bill’s own titles they use, and samples the rest', () => {
    const r = titlesNamed(
      [
        filing('a', 'H.R. 5376, Build Back Better Act, tax provisions'),
        filing('b', 'H.R.5376 - Build Back Better Act'),
        filing('c', 'HR 5376, the Inflation Reduction Act; energy credits'),
        filing('d', 'H.R. 5376, Lower Costs for Seniors drug pricing provisions'),
        filing('e', 'H.R. 5376'),
        filing('f', 'H.R. 5376, to provide for reconciliation pursuant to title II of S. Con. Res. 14. Tax credits.'),
      ],
      ira,
    );
    expect(r.titles).toEqual([
      { title: 'Build Back Better Act', filings: 2 },
      { title: 'Inflation Reduction Act of 2022', filings: 1 },
    ]);
    expect(r.other.filings).toBe(3);
    expect(r.other.samples.map((x) => x.text)).toContain('to provide for reconciliation pursuant to title II of S. Con. Res. 14');
    expect(r.byFiling.get('c')).toEqual(['Inflation Reduction Act of 2022']);
  });
});

describe('filers’ names', () => {
  it('keeps acronyms and title-cases words', async () => {
    const { titleCase } = await import('../server/sources/lda.ts');
    expect(titleCase('AARP')).toBe('AARP');
    expect(titleCase('K&L GATES, LLP')).toBe('K&L Gates, LLP');
    expect(titleCase('BLUE DOGS PAC')).toBe('Blue Dogs PAC');
    expect(titleCase('BYTEDANCE INC.')).toBe('Bytedance Inc.');
    expect(titleCase('NATIONAL ASSOCIATION OF REALTORS')).toBe('National Association of Realtors');
    expect(titleCase('Pfizer Inc.')).toBe('Pfizer Inc.');
  });
});
