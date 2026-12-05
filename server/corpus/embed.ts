// Sentence embeddings for the dense half of hybrid search. The model runs locally, so search costs nothing.
import { createHash } from 'node:crypto';

export interface Embedder {
  readonly id: string;
  readonly dims: number;
  embed(texts: string[], kind: 'query' | 'document'): Promise<Float32Array[]>;
}

export const EMBEDDING_MODEL = 'Xenova/bge-small-en-v1.5';
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

/** bge-small-en-v1.5 (384 dimensions, 8-bit ONNX) through transformers.js, from a local model folder. */
export async function localEmbedder(modelDir: string, allowDownload = false): Promise<Embedder> {
  const { pipeline, env } = await import('@huggingface/transformers');
  env.cacheDir = modelDir;
  env.localModelPath = modelDir;
  env.allowRemoteModels = allowDownload;
  const extract = await pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8' });
  return {
    id: EMBEDDING_MODEL,
    dims: 384,
    async embed(texts, kind) {
      const input = kind === 'query' ? texts.map((t) => QUERY_PREFIX + t) : texts;
      const out = await extract(input, { pooling: 'cls', normalize: true });
      const data = out.data as Float32Array;
      const dims = out.dims[1] ?? 384;
      return texts.map((_, i) => data.slice(i * dims, (i + 1) * dims));
    },
  };
}

/**
 * A deterministic bag-of-words embedder used by tests: texts sharing words point the same way.
 * It exercises the fusion code without the model download.
 */
export function hashingEmbedder(dims = 128): Embedder {
  return {
    id: 'hashing',
    dims,
    async embed(texts) {
      return texts.map((t) => {
        const v = new Float32Array(dims);
        for (const w of t.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
          const h = createHash('md5').update(w.replace(/s$/, '')).digest();
          v[h.readUInt16LE(0) % dims]! += 1;
        }
        let norm = 0;
        for (const x of v) norm += x * x;
        norm = Math.sqrt(norm) || 1;
        for (let i = 0; i < dims; i += 1) v[i]! /= norm;
        return v;
      });
    },
  };
}

export function quantize(v: Float32Array): Int8Array {
  const q = new Int8Array(v.length);
  for (let i = 0; i < v.length; i += 1) q[i] = Math.max(-127, Math.min(127, Math.round(v[i]! * 127)));
  return q;
}
