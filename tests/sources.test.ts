import { describe, expect, it } from 'vitest';
import { congressYears, filingAmount, groupByClient, mentionsBill } from '../server/sources/lda.ts';
import { cycleFor } from '../server/sources/fec.ts';

describe('LDA helpers', () => {
  it('recognises the bill in issue text and refuses look-alikes', () => {
    const text = 'H.R. 7532, Federal AI Governance; H.R. 7521, Protecting Americans from Foreign Adversary Controlled Applications Act; H.R. 75210';
    expect(mentionsBill(text, 'hr', 7521)).toBe(true);
    expect(mentionsBill('HR7521 and related', 'hr', 7521)).toBe(true);
    expect(mentionsBill('H.R. 75210 only', 'hr', 7521)).toBe(false);
    expect(mentionsBill('S. 7521 only', 'hr', 7521)).toBe(false);
    expect(mentionsBill('H.Res. 7521', 'hr', 7521)).toBe(false);
    expect(mentionsBill('S. 1409, Kids Online Safety Act', 's', 1409)).toBe(true);
    expect(mentionsBill('U.S. 1409', 's', 1409)).toBe(false);
  });

  it('maps a Congress to its years and its election cycle', () => {
    expect(congressYears(118)).toEqual([2023, 2024]);
    expect(cycleFor(118)).toBe(2024);
    expect(cycleFor(117)).toBe(2022);
  });

  it('groups filings by client and totals what they report', () => {
    const f = (uuid: string, client: string, income: string | null, expenses: string | null) => ({
      filing_uuid: uuid,
      filing_year: 2024,
      filing_period_display: '1st Quarter',
      filing_document_url: `https://lda.gov/filings/public/filing/${uuid}/print/`,
      income,
      expenses,
      registrant: { name: 'AKIN GUMP' },
      client: { name: client },
      lobbying_activities: [],
    });
    const groups = groupByClient([f('a', 'BYTEDANCE', '100000.00', null), f('b', 'ByteDance', '50000', null), f('c', 'LENOVO (UNITED STATES) INC.', null, '170000.00')]);
    expect(groups.map((g) => [g.client, g.total, g.filings.length])).toEqual([
      ['Lenovo (United States) Inc.', 170000, 1],
      ['Bytedance', 150000, 2],
    ]);
    expect(filingAmount({ income: null, expenses: null })).toBeNull();
  });
});
