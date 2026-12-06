// A question that asks about lobbying and a vote gets both, even when the written answer covers only one.
import { beforeAll, describe, expect, it } from 'vitest';
import type { AskEvent } from '../shared/types.ts';
import type { Corpus } from '../server/corpus/db.ts';
import { buildGraph, runGraph } from '../server/graph/graph.ts';
import { clearHttpCache, replayFetcher, setDiskCache, setFetcher } from '../server/lib/http.ts';
import { scriptedModel } from '../server/llm/gemini.ts';
import { fixtureCorpus } from './helpers.ts';

let corpus: Corpus;
beforeAll(async () => {
  ({ corpus } = await fixtureCorpus());
  setDiskCache(null);
  clearHttpCache();
  setFetcher(replayFetcher('tests/fixtures/http-expansion'));
});

describe('a two-part question', () => {
  it('answers the lobbying half from the record when the written answer covers only the vote', async () => {
    const graph = buildGraph({
      corpus,
      embedder: null,
      // The writer answers only the vote, as it did in the lead's test.
      model: scriptedModel('The Senate agreed to the bill as amended on July 27, 2022 [1].'),
      budget: { take: () => true },
      keys: { congress: 'DEMO_KEY', fec: 'DEMO_KEY' },
      maxOutputTokens: 600,
    });
    const events: AskEvent[] = [];
    for await (const e of runGraph(graph, 'Who lobbied on the CHIPS Act and how did the Senate vote?', {})) events.push(e);
    const answer = events.find((e): e is Extract<AskEvent, { type: 'answer' }> => e.type === 'answer')!;
    expect(answer.text).toMatch(/lobbying reports filed in 2021 and 2022 name H\.R\. 4346/);
    expect(answer.text).toMatch(/clients named on the most reports are/);
    const lobbyCites = answer.citations.filter((c) => /^LD-2 Report/.test(c.label));
    expect(lobbyCites.length).toBeGreaterThan(0);
    expect(lobbyCites.every((c) => c.url.startsWith('https://lda.gov/filings/public/filing/'))).toBe(true);
  });
});

describe('reading what a question asks', () => {
  it('hears "lobbied" and "lobbyists" as questions about lobbying', async () => {
    const { focusOf } = await import('../server/graph/graph.ts');
    for (const q of ['Who lobbied on the CHIPS Act?', 'Which lobbyists worked on H.R. 5376?', 'Is anyone lobbying on this?']) {
      expect(focusOf(q).influence).toBe(true);
    }
    expect(focusOf('How did the Senate vote?').influence).toBe(false);
  });
});
