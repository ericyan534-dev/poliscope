import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toRules } from '../server/sources/fedreg.ts';

const page = JSON.parse(readFileSync('tests/fixtures/fedreg/plaw-117-169.json', 'utf8'));

describe('Federal Register', () => {
  it('counts documents citing the public law and keeps their links', () => {
    const r = toRules('117-169', page, { count: 2, results: page.results.slice(0, 2) }, { count: 0, results: [] });
    expect(r.mentions).toBe(157);
    expect(r.finalRules).toBe(2);
    expect(r.rules[0]).toMatchObject({ date: '2026-12-04', agency: 'Agriculture Department' });
    expect(r.rules.every((d) => d.url.startsWith('https://www.federalregister.gov/documents/'))).toBe(true);
    expect(r.searchUrl).toContain('Public+Law+117-169');
  });
});
