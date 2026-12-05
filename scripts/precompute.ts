// Records the three featured journeys by running the real graph, and writes them where the site serves them,
// so a visitor's first look costs no model call and works while the server sleeps.
//
//   npm run precompute -- [--out web/public/featured] [--only <slug>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AskContext, AskEvent, FeaturedRun } from '../shared/types.ts';
import { Corpus } from '../server/corpus/db.ts';
import { localEmbedder } from '../server/corpus/embed.ts';
import { buildGraph, runGraph } from '../server/graph/graph.ts';
import { setDiskCache } from '../server/lib/http.ts';
import { geminiModel } from '../server/llm/gemini.ts';
import { parseBillId } from '../server/lib/bills.ts';
import { fetchBill } from '../server/sources/govinfo.ts';
import { routeOf } from '../web/src/lib/route.ts';

interface Plan {
  slug: string;
  title: string;
  turns: { question: string; billId?: string | 'first-hit' }[];
}

export const PLANS: Plan[] = [
  {
    slug: 'inflation-reduction-act',
    title: 'What changed in the Inflation Reduction Act between the House and the Senate?',
    turns: [{ question: 'What changed in the Inflation Reduction Act between the House and the Senate?' }],
  },
  {
    slug: 'tiktok-bill-money',
    title: 'Who lobbied on H.R. 7521, and who funds its sponsors?',
    turns: [{ question: 'Who lobbied on this bill, and who funds its sponsors?', billId: '118-hr-7521' }],
  },
  {
    slug: 'insulin-prices',
    title: 'What bills in this Congress deal with insulin prices?',
    turns: [
      { question: 'What bills in this Congress deal with insulin prices?' },
      { question: 'Has it passed either chamber?', billId: 'first-hit' },
      { question: 'Should I support it?', billId: 'first-hit' },
    ],
  },
];

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

async function main(): Promise<void> {
  const dataDir = resolve(process.env.DATA_DIR ?? 'data');
  const out = resolve(arg('out', 'web/public/featured'));
  const only = arg('only', '');
  mkdirSync(out, { recursive: true });
  setDiskCache(resolve(process.env.CACHE_DIR ?? join(dataDir, 'cache')));
  const corpus = Corpus.open(join(dataDir, 'corpus.sqlite'));
  const embedder = await localEmbedder(join(dataDir, 'models'));
  const modelId = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const model = process.env.GEMINI_API_KEY ? geminiModel(process.env.GEMINI_API_KEY, modelId) : null;
  const graph = buildGraph({
    corpus,
    embedder,
    model,
    budget: { take: () => true },
    keys: {
      congress: process.env.CONGRESS_API_KEY || 'DEMO_KEY',
      fec: process.env.FEC_API_KEY || 'DEMO_KEY',
      lda: process.env.LDA_API_KEY || undefined,
    },
    maxOutputTokens: 600,
  });

  // The home page draws one real bill's route without an API call.
  const hero = await fetchBill(parseBillId('117-hr-5376')!);
  const route = routeOf(hero).map((st) => ({
    id: st.id,
    label: st.label,
    line: st.line,
    reached: st.reached,
    date: st.date,
    texts: st.versions.map((v) => ({ code: v.code, label: v.label })),
  }));
  writeFileSync(join(out, 'route-117-hr-5376.json'), JSON.stringify({ billId: hero.id, citation: hero.citation, title: hero.title, law: hero.law, route }));
  if (only === 'route') return;

  for (const plan of PLANS) {
    if (only && plan.slug !== only) continue;
    const turns: FeaturedRun['turns'] = [];
    let firstHit: string | undefined;
    for (const t of plan.turns) {
      const billId = t.billId === 'first-hit' ? firstHit : t.billId;
      const history = turns
        .map((x) => {
          const a = x.events.find((e): e is Extract<AskEvent, { type: 'answer' }> => e.type === 'answer');
          return a ? { q: x.question, a: a.text.replace(/\[\d+\]/g, '').slice(0, 1200) } : null;
        })
        .filter((h): h is { q: string; a: string } => h !== null)
        .slice(-3);
      const context: AskContext = { ...(billId ? { billId } : {}), ...(history.length ? { history } : {}) };
      const events: AskEvent[] = [];
      for await (const e of runGraph(graph, t.question, context)) events.push(e);
      const hits = events.find((e): e is Extract<AskEvent, { type: 'bills' }> => e.type === 'bills');
      if (hits && !firstHit) firstHit = hits.bills[0]?.id;
      const answer = events.find((e): e is Extract<AskEvent, { type: 'answer' }> => e.type === 'answer');
      process.stdout.write(`${plan.slug}: "${t.question}" -> ${answer?.mode ?? 'no answer'}, ${answer?.citations.length ?? 0} citations\n`);
      turns.push({ question: t.question, context, events });
    }
    const run: FeaturedRun = { slug: plan.slug, title: plan.title, turns, recordedAt: new Date().toISOString() };
    writeFileSync(join(out, `${plan.slug}.json`), JSON.stringify(run));
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
