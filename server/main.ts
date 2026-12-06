// Starts the PoliScope server from environment variables. Every variable is optional.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { Corpus } from './corpus/db.ts';
import { localEmbedder, type Embedder } from './corpus/embed.ts';
import { setDiskCache } from './lib/http.ts';
import { geminiModel } from './llm/gemini.ts';
import { citationFor, parseBillId } from './lib/bills.ts';
import { lobbyingFor } from './sources/lda.ts';

const env = process.env;
const dataDir = resolve(env.DATA_DIR ?? 'data');
const corpusPath = resolve(dataDir, 'corpus.sqlite');
if (!existsSync(corpusPath)) {
  process.stderr.write(`The bill index is missing at ${corpusPath}. Build it with "npm run ingest".\n`);
  process.exit(1);
}

setDiskCache(resolve(env.CACHE_DIR ?? resolve(dataDir, 'cache')));
const bootAt = Date.now();
// The server answers as soon as the index is open; the bill vectors and the embedding model load right after,
// and a search that arrives first waits for the model rather than failing.
const corpus = Corpus.open(corpusPath, true, 'later');
const loadingModel = localEmbedder(resolve(dataDir, 'models')).catch(() => null);
const embedder: Embedder | null = existsSync(resolve(dataDir, 'models'))
  ? {
      id: 'local',
      dims: 384,
      async embed(texts, kind) {
        const e = await loadingModel;
        if (!e) throw new Error('The embedding model could not load.');
        return e.embed(texts, kind);
      },
    }
  : null;
const modelId = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const model = env.GEMINI_API_KEY ? geminiModel(env.GEMINI_API_KEY, modelId) : null;
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

const app = createApp({
  corpus,
  embedder,
  model,
  modelId,
  edgeSecret: env.EDGE_SECRET || undefined,
  killSwitch: Boolean(env.KILL_SWITCH && env.KILL_SWITCH !== '0'),
  dailyBudget: num(env.DAILY_MODEL_BUDGET, 200),
  askPer10Min: num(env.RATE_LIMIT_PER_10MIN, 8),
  askPerDay: num(env.RATE_LIMIT_PER_DAY, 40),
  keys: {
    // One api.data.gov key serves Congress.gov and OpenFEC; without it both fall back to the public demo key.
    congress: env.DATA_GOV_API_KEY || env.CONGRESS_API_KEY || 'DEMO_KEY',
    fec: env.DATA_GOV_API_KEY || env.FEC_API_KEY || 'DEMO_KEY',
    lda: env.LDA_API_KEY || undefined,
  },
  webDir: env.WEB_DIR ? resolve(env.WEB_DIR) : undefined,
  version: env.APP_VERSION ?? '1.0.0',
});

const port = num(env.PORT, 4510);
const server = app.listen(port, '0.0.0.0', () => {
  process.stdout.write(
    `${JSON.stringify({ t: new Date().toISOString(), msg: 'listening', port, bills: corpus.count(), model: model ? modelId : null, bootMs: Date.now() - bootAt })}\n`,
  );
  void corpus.loadVectorsGradually().then(() => {
    void loadingModel.then((e) =>
      process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), msg: 'search ready', embeddings: Boolean(e), bootMs: Date.now() - bootAt })}\n`),
    );
  });
});

// Refresh the featured bills' lobbying filings in the background whenever the machine wakes.
setTimeout(() => {
  for (const id of ['117-hr-5376', '118-hr-7521', '119-s-4512']) {
    const k = parseBillId(id)!;
    lobbyingFor({ ...k, citation: citationFor(k.type, k.number) }, env.LDA_API_KEY || undefined, new Date(), 600_000).catch(() => undefined);
  }
}, 2000).unref();

const stop = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
