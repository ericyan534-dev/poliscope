// The three release journeys, end to end through the graph, against upstream responses recorded from the
// production host (tests/fixtures/http, see scripts/record-fixtures.sh). No request leaves the test.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AskContext, AskEvent, FeaturedRun } from '../shared/types.ts';
import type { Corpus } from '../server/corpus/db.ts';
import { buildGraph, runGraph, type PoliGraph } from '../server/graph/graph.ts';
import { replayFetcher, setDiskCache, setFetcher, clearHttpCache } from '../server/lib/http.ts';
import { scriptedModel, type TextModel } from '../server/llm/gemini.ts';
import { fixtureCorpus } from './helpers.ts';

let corpus: Corpus;
beforeAll(async () => {
  ({ corpus } = await fixtureCorpus());
  setDiskCache(null);
  clearHttpCache();
  setFetcher(replayFetcher('tests/fixtures/http'));
});

const ALLOWED = /^https:\/\/(www\.govinfo\.gov|www\.congress\.gov|lda\.gov|www\.fec\.gov)\//;

function graphWith(model: TextModel | null): PoliGraph {
  return buildGraph({
    corpus,
    embedder: null,
    model,
    budget: { take: () => true },
    keys: { congress: 'DEMO_KEY', fec: 'DEMO_KEY' },
    maxOutputTokens: 600,
  });
}

async function ask(graph: PoliGraph, question: string, context: AskContext = {}): Promise<AskEvent[]> {
  const out: AskEvent[] = [];
  for await (const e of runGraph(graph, question, context)) out.push(e);
  return out;
}

const pick = <T extends AskEvent['type']>(events: AskEvent[], type: T) =>
  events.find((e): e is Extract<AskEvent, { type: T }> => e.type === type);

describe('journey a: what changed in the Inflation Reduction Act', () => {
  it('resolves H.R. 5376, compares six versions, and keeps only real citations', async () => {
    // The model cites a passage that does not exist ([99]) and writes one uncited claim; both must be stopped.
    const model = scriptedModel(
      'The Senate replaced the House-passed text of H.R. 5376 with its own [2][99]. ' +
        'The Senate passed its version 51 to 50 on August 7, 2022 [3]. ' +
        'This was clearly the most important climate law in American history and everyone agrees.',
    );
    const events = await ask(graphWith(model), 'What changed in the Inflation Reduction Act between the House and the Senate?');
    expect(pick(events, 'bill')?.bill.id).toBe('117-hr-5376');
    const steps = events.filter((e) => e.type === 'step' && e.state === 'done').map((e) => (e as { id: string }).id);
    expect(steps).toEqual(expect.arrayContaining(['route', 'resolve', 'record', 'versions', 'retrieve', 'compose', 'verify']));
    expect(steps).not.toContain('influence');

    const passages = pick(events, 'passages')!.passages;
    expect(passages.filter((p) => p.kind === 'version')).toHaveLength(6);
    const senate = passages.find((p) => p.kind === 'change' && /as amended and passed by Senate/.test(p.label));
    expect(senate?.url).toBe('https://www.govinfo.gov/app/details/BILLS-117hr5376eas');
    expect(senate?.text).toMatch(/votes taken between these versions are in the action history/);
    const actions = passages.find((p) => p.kind === 'actions');
    expect(actions?.url).toBe('https://www.congress.gov/bill/117th-congress/house-bill/5376/all-actions');
    expect(actions?.text).toMatch(/Passed Senate with an amendment by Yea-Nay Vote\. 51 - 50/);

    const answer = pick(events, 'answer')!;
    expect(answer.text).not.toMatch(/\[99\]/);
    expect(answer.text).not.toMatch(/everyone agrees/);
    expect(answer.citations.length).toBeGreaterThan(0);
    expect(answer.citations.every((c) => ALLOWED.test(c.url))).toBe(true);
    expect(answer.citations.every((c) => /govinfo\.gov|congress\.gov/.test(c.url))).toBe(true);
  });
});

describe('journey b: who lobbied on H.R. 7521 and who funds its sponsors', () => {
  it('reads lda.gov filings that name the bill and FEC totals, each with its source', async () => {
    const events = await ask(graphWith(null), 'Who lobbied on this bill, and who funds its sponsors?', { billId: '118-hr-7521' });
    const passages = pick(events, 'passages')!.passages;
    const lobbying = passages.filter((p) => p.kind === 'lobbying');
    const finance = passages.filter((p) => p.kind === 'finance');
    expect(lobbying.length).toBeGreaterThan(0);
    // Each client cites its filing; the count of reports cites the query PoliScope ran.
    expect(lobbying.every((p) => /^https:\/\/lda\.gov\/(filings\/public\/filing\/[0-9a-f-]+\/print\/|api\/v1\/filings\/\?filing_specific_lobbying_issues=)/.test(p.url))).toBe(true);
    expect(finance.length).toBeGreaterThan(0);
    expect(finance.every((p) => /^https:\/\/www\.fec\.gov\/data\/candidate\/[A-Z0-9]+\/\?cycle=\d{4}$/.test(p.url))).toBe(true);
    const answer = pick(events, 'answer')!;
    expect(answer.mode).toBe('record');
    expect(answer.text).toMatch(/lobbying reports filed in 2023 and 2024 name H\.R\. 7521/);
    expect(answer.citations.every((c) => ALLOWED.test(c.url))).toBe(true);
  });
});

describe('journey c: insulin bills, a follow-up, and a request for advice', () => {
  let first: string;

  it('finds insulin bills in the 119th Congress', async () => {
    const events = await ask(graphWith(null), 'What bills in this Congress deal with insulin prices?');
    const bills = pick(events, 'bills')!.bills;
    expect(bills.length).toBeGreaterThan(2);
    expect(bills.every((b) => b.congress === 119)).toBe(true);
    expect(bills.slice(0, 3).every((b) => /insulin/i.test(b.title))).toBe(true);
    // The follow-ups use the bill the recorded run opened, whose upstream responses are in the fixtures.
    const run = JSON.parse(readFileSync('web/public/featured/insulin-prices.json', 'utf8')) as FeaturedRun;
    first = run.turns[1]!.context!.billId!;
    expect(bills.map((b) => b.id)).toContain(first);
  });

  it('answers the follow-up from the action history with a citation', async () => {
    const events = await ask(graphWith(null), 'Has it passed either chamber?', {
      billId: first,
      history: [{ q: 'What bills in this Congress deal with insulin prices?', a: 'Several bills.' }],
    });
    const answer = pick(events, 'answer')!;
    expect(answer.text).toMatch(/passed neither chamber|passed it/);
    expect(answer.citations.some((c) => /\/all-actions$/.test(c.url))).toBe(true);
  });

  it('declines advice before any model call and offers what the bill does and who backs it', async () => {
    const refuses: TextModel = {
      id: 'must-not-run',
      // eslint-disable-next-line require-yield
      async *stream() {
        throw new Error('The model was called for an advice request');
      },
    };
    const events = await ask(graphWith(refuses), 'Should I support it?', { billId: first });
    const answer = pick(events, 'answer')!;
    expect(answer.mode).toBe('declined');
    expect(answer.text).toMatch(/^PoliScope describes what a bill does/);
    expect(answer.text).toMatch(/introduced by/);
    expect(pick(events, 'offer')?.options).toContain('What does it do?');
  });
});
