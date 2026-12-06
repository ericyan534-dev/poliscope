// Federal Register documents that cite a public law: the rules agencies wrote to carry it out.
import { z } from 'zod';
import type { RulesReport } from '../../shared/types.ts';
import { getJson } from '../lib/http.ts';

const Doc = z.object({
  title: z.string(),
  type: z.string(),
  publication_date: z.string(),
  html_url: z.string(),
  document_number: z.string(),
  agencies: z.array(z.object({ name: z.string().nullable().optional(), raw_name: z.string().nullable().optional() })).default([]),
});
const Page = z.object({ count: z.number(), results: z.array(Doc).default([]) });

const BASE = 'https://www.federalregister.gov/api/v1/documents.json';

function query(law: string, type: 'RULE' | 'PRORULE' | null, perPage: number): string {
  const p = new URLSearchParams();
  p.set('conditions[term]', `"Public Law ${law}"`);
  if (type) p.append('conditions[type][]', type);
  p.set('per_page', String(perPage));
  p.set('order', 'newest');
  return `${BASE}?${p.toString()}`;
}

export function toRules(law: string, all: z.infer<typeof Page>, rules: z.infer<typeof Page>, proposed: z.infer<typeof Page>): RulesReport {
  const doc = (d: z.infer<typeof Doc>) => ({
    title: d.title,
    type: d.type,
    date: d.publication_date,
    agency: d.agencies.map((a) => a.name || a.raw_name || '').filter(Boolean)[0] ?? '',
    url: d.html_url,
    number: d.document_number,
  });
  return {
    law,
    mentions: all.count,
    finalRules: rules.count,
    proposedRules: proposed.count,
    rules: [...rules.results.map(doc), ...proposed.results.map(doc)].slice(0, 12),
    searchUrl: `https://www.federalregister.gov/documents/search?conditions%5Bterm%5D=%22Public+Law+${encodeURIComponent(law)}%22`,
  };
}

/** Counts of documents citing the law, and the latest final and proposed rules among them. */
export async function rulesForLaw(law: string): Promise<RulesReport> {
  const opts = { ttlMs: 24 * 3600_000, timeoutMs: 10_000 };
  const [all, rules, proposed] = await Promise.all([
    getJson(query(law, null, 1), Page, opts),
    getJson(query(law, 'RULE', 8), Page, opts),
    getJson(query(law, 'PRORULE', 4), Page, opts),
  ]);
  return toRules(law, all, rules, proposed);
}
