import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Corpus as CorpusClass } from '../server/corpus/db.ts';
import { localEmbedder } from '../server/corpus/embed.ts';
import type { Corpus } from '../server/corpus/db.ts';
import type { Embedder } from '../server/corpus/embed.ts';
import { congressIn, isTopicQuestion, parseCitations, resolveBill } from '../server/corpus/resolve.ts';
import { ftsQuery, hybridSearch, rrf } from '../server/corpus/search.ts';
import { fixtureCorpus } from './helpers.ts';

let corpus: Corpus;
let embedder: Embedder;
beforeAll(async () => {
  ({ corpus, embedder } = await fixtureCorpus(true));
});

describe('parseCitations', () => {
  it.each([
    ['What is H.R. 5376?', { type: 'hr', number: 5376 }],
    ['tell me about hr5376', { type: 'hr', number: 5376 }],
    ['HR 5376 please', { type: 'hr', number: 5376 }],
    ['S. 1409 and kids', { type: 's', number: 1409 }],
    ['s1409', { type: 's', number: 1409 }],
    ['H.J.Res. 7', { type: 'hjres', number: 7 }],
    ['S.Con.Res. 14', { type: 'sconres', number: 14 }],
    ['H. Res. 774', { type: 'hres', number: 774 }],
    ['House bill 815', { type: 'hr', number: 815 }],
  ])('reads %s', (text, expected) => {
    expect(parseCitations(text)[0]).toMatchObject(expected);
  });

  it('ignores numbers that are not bills', () => {
    expect(parseCitations('Section 5 of the U.S. Code, 2022')).toEqual([]);
    expect(parseCitations('bills from 2024 about taxes')).toEqual([]);
  });

  it('reads the Congress when named', () => {
    expect(parseCitations('H.R. 5376 in the 118th Congress')[0]).toEqual({ type: 'hr', number: 5376, congress: 118 });
    expect(congressIn('What bills in this Congress deal with insulin?')).toBe(119);
    expect(congressIn('in the last Congress')).toBe(118);
  });
});

describe('resolveBill', () => {
  it('resolves the README example and the bill name to the Inflation Reduction Act', () => {
    expect(resolveBill(corpus, 'What is H.R. 5376?')?.bill.id).toBe('117-hr-5376');
    const byName = resolveBill(corpus, 'What changed in the Inflation Reduction Act between the House and the Senate?');
    expect(byName).toMatchObject({ how: 'name' });
    expect(byName?.bill.id).toBe('117-hr-5376');
    expect(resolveBill(corpus, 'hr5376 in the 118th Congress')?.bill.id).toBe('118-hr-5376');
  });

  it('keeps a follow-up on the bill in context, and sends topic questions to search', () => {
    expect(resolveBill(corpus, 'Has it passed either chamber?', '118-hr-7521')).toMatchObject({ how: 'context' });
    expect(resolveBill(corpus, 'What bills in this Congress deal with insulin prices?')).toBeNull();
    expect(isTopicQuestion('Which bills address drug prices?')).toBe(true);
    expect(isTopicQuestion('Who lobbied on this bill?')).toBe(false);
  });
});

describe('search', () => {
  it('builds an FTS5 query from content words only', () => {
    expect(ftsQuery('What bills in this Congress deal with insulin prices?')).toBe('"insulin" OR "prices"');
    expect(ftsQuery('the of and')).toBeNull();
  });

  it('fuses rankings so an item high on both lists wins', () => {
    expect(rrf([[1, 2, 3], [3, 1, 4]]).map((r) => r.id)).toEqual([1, 3, 2, 4]);
  });

  it('returns insulin bills from the 119th Congress with the reason each matched', async () => {
    const hits = await hybridSearch(corpus, embedder, 'What bills in this Congress deal with insulin prices?', {
      congress: 119,
      limit: 5,
    });
    expect(hits.length).toBe(5);
    expect(hits.every((h) => h.bill.congress === 119)).toBe(true);
    // The fixture index uses a hashing embedder, so the semantic list is noisy; the full-index test below uses the real model.
    expect(/insulin/i.test(hits[0]!.bill.title)).toBe(true);
    // An insulin bill from the lexical top three reaches the fused top five; the full-index test checks quality.
    expect(hits.filter((h) => /insulin/i.test(h.bill.title) && (h.lexicalRank ?? 99) <= 3).length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.why).toMatch(/^Title mentions insulin/);
    expect(hits.some((h) => h.lexicalRank !== null && h.semanticRank !== null)).toBe(true);
  });
});

// The full index and the real embedding model exist after `npm run ingest`; CI uses the fixture subset above.
describe.skipIf(!existsSync('data/corpus.sqlite') || !existsSync('data/models'))('search on the full index', () => {
  it('ranks this Congress’s insulin bills first for the journey question', async () => {
    const full = CorpusClass.open('data/corpus.sqlite');
    const model = await localEmbedder('data/models');
    const hits = await hybridSearch(full, model, 'What bills in this Congress deal with insulin prices?', { congress: 119, limit: 5 });
    expect(hits.every((h) => /insulin/i.test(h.bill.title))).toBe(true);
  });
});
