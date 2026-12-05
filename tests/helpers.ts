import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { Corpus } from '../server/corpus/db.ts';
import { hashingEmbedder } from '../server/corpus/embed.ts';
import { embedBills } from '../server/corpus/ingest.ts';

/** The fixture index, copied into memory so tests can add vectors without touching the file. */
export async function fixtureCorpus(withVectors = false): Promise<{ corpus: Corpus; embedder: ReturnType<typeof hashingEmbedder> }> {
  const db = new Database(readFileSync('tests/fixtures/corpus.sqlite'));
  const embedder = hashingEmbedder(128);
  if (withVectors) await embedBills(db, embedder);
  return { corpus: new Corpus(db), embedder };
}
