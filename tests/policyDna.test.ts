import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionsBetween, amendmentsAdopted } from '../server/tools/policyDna.ts';
import { parseBillStatus } from '../server/sources/billstatus.ts';

const ira = parseBillStatus(readFileSync('tests/fixtures/billstatus/117-hr-5376.xml', 'utf8'));

describe('actions and amendments between versions', () => {
  it('ties the Senate rewrite to its 51-50 passage vote and the amendments adopted that week', () => {
    const between = actionsBetween(ira.actions, '2022-08-03', '2022-08-07');
    expect(between[0]!.text).toMatch(/Passed Senate with an amendment by Yea-Nay Vote\. 51 - 50/);
    expect(between.some((a) => /to commit to Senate Committee/.test(a.text))).toBe(false);
    const adopted = amendmentsAdopted(ira.amendments, '2022-08-03', '2022-08-07');
    expect(adopted.map((m) => m.label)).toContain('S.Amdt. 5488');
    expect(adopted.every((m) => /agreed to/i.test(m.latestAction))).toBe(true);
  });

  it('keeps 2021 House actions out of the 2022 interval', () => {
    expect(actionsBetween(ira.actions, '2022-08-07', '2022-08-17').every((a) => a.date > '2022-08-07')).toBe(true);
  });
});
