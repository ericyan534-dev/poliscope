// Every upstream request goes through here: host allow-list, timeout, size cap, retries and a cache.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ZodType } from 'zod';

export const ALLOWED_HOSTS = new Set([
  'www.govinfo.gov',
  'api.congress.gov',
  'lda.gov',
  'api.open.fec.gov',
  'www.fec.gov',
  'clerk.house.gov',
  'www.senate.gov',
  'www.federalregister.gov',
  'geocoding.geo.census.gov',
]);

export class UpstreamError extends Error {
  constructor(
    readonly host: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

let fetcher: Fetcher = (url, init) => fetch(url, init);

/** Tests replace the network with recorded fixtures. */
export function setFetcher(f: Fetcher): void {
  fetcher = f;
}

export interface GetOptions {
  /** How long a cached body stays fresh. 0 disables the cache. */
  ttlMs?: number;
  timeoutMs?: number;
  maxBytes?: number;
  retries?: number;
  headers?: Record<string, string>;
}

const SECRET_PARAMS = /([?&])(api_key)=[^&]*/g;

/** The URL with credentials removed: used for cache keys, fixtures and logs. */
export function publicUrl(url: string): string {
  return url.replace(SECRET_PARAMS, '$1$2=KEY');
}

export function urlHash(url: string): string {
  return createHash('sha1').update(publicUrl(url)).digest('hex').slice(0, 20);
}

interface CacheEntry {
  body: string;
  at: number;
}

const MEMORY_LIMIT = 96 * 1024 * 1024;
const memory = new Map<string, CacheEntry>();
let memoryBytes = 0;

function remember(key: string, entry: CacheEntry): void {
  const old = memory.get(key);
  if (old) {
    memoryBytes -= old.body.length;
    memory.delete(key);
  }
  memory.set(key, entry);
  memoryBytes += entry.body.length;
  while (memoryBytes > MEMORY_LIMIT && memory.size > 1) {
    const oldest = memory.keys().next().value as string;
    memoryBytes -= memory.get(oldest)!.body.length;
    memory.delete(oldest);
  }
}

let diskDir: string | null = null;

export function setDiskCache(dir: string | null): void {
  diskDir = dir;
  if (dir) mkdirSync(dir, { recursive: true });
}

function readDisk(key: string): CacheEntry | null {
  if (!diskDir) return null;
  const path = join(diskDir, `${key}.json.gz`);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as CacheEntry;
  } catch {
    return null;
  }
}

function writeDisk(key: string, entry: CacheEntry): void {
  if (!diskDir) return;
  try {
    writeFileSync(join(diskDir, `${key}.json.gz`), gzipSync(JSON.stringify(entry)));
  } catch {
    // A full or read-only disk only costs a refetch.
  }
}

/** Recording mode writes every upstream body as a fixture for the replay tests. */
const recordDir = process.env.HTTP_RECORD_DIR || null;

function record(url: string, status: number, body: string): void {
  if (!recordDir) return;
  mkdirSync(recordDir, { recursive: true });
  writeFileSync(join(recordDir, `${urlHash(url)}.gz`), gzipSync(JSON.stringify({ url: publicUrl(url), status, body })));
  appendFileSync(join(recordDir, 'index.txt'), `${urlHash(url)} ${publicUrl(url)}\n`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const inflight = new Map<string, Promise<string>>();

/** Two parts of one page asking for the same uncached file share a single request. */
export function getText(url: string, opts: GetOptions = {}): Promise<string> {
  if ((opts.ttlMs ?? 24 * 3600_000) <= 0) return fetchText(url, opts);
  const key = `${urlHash(url)}|${JSON.stringify(opts.headers ?? {})}`;
  const running = inflight.get(key);
  if (running) return running;
  const p = fetchText(url, opts).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function fetchText(url: string, opts: GetOptions = {}): Promise<string> {
  const { ttlMs = 24 * 3600_000, timeoutMs = 15_000, maxBytes = 16 * 1024 * 1024, retries = 2, headers = {} } = opts;
  const host = new URL(url).host;
  if (!ALLOWED_HOSTS.has(host)) throw new UpstreamError(host, 0, `Host ${host} is outside the allow-list`);

  const key = urlHash(url);
  if (ttlMs > 0) {
    const hit = memory.get(key) ?? readDisk(key);
    if (hit && Date.now() - hit.at < ttlMs) {
      if (!memory.has(key)) remember(key, hit);
      return hit.body;
    }
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetcher(url, {
        signal: controller.signal,
        headers: { 'user-agent': 'PoliScope/1.0 (civic research demo)', ...headers },
        redirect: 'follow',
      });
      const length = Number(res.headers.get('content-length') ?? 0);
      if (length > maxBytes) throw new UpstreamError(host, res.status, `Response from ${host} is larger than allowed`);
      const body = await res.text();
      if (body.length > maxBytes) throw new UpstreamError(host, res.status, `Response from ${host} is larger than allowed`);
      record(url, res.status, body);
      if (!res.ok) {
        const err = new UpstreamError(host, res.status, `${host} answered ${res.status}`);
        // 4xx other than 429 will not improve with a retry.
        if (res.status !== 429 && res.status < 500) throw err;
        lastError = err;
        if (res.status === 429 && attempt < retries) {
          // A rate limit names its own wait; honour it, up to 20 seconds.
          const wait = Number(res.headers.get('retry-after'));
          await sleep(Math.min(20_000, Number.isFinite(wait) && wait > 0 ? wait * 1000 : 3000));
        }
        continue;
      }
      const entry = { body, at: Date.now() };
      if (ttlMs > 0) {
        remember(key, entry);
        writeDisk(key, entry);
      }
      return body;
    } catch (err) {
      if (err instanceof UpstreamError && err.status !== 429 && err.status < 500) throw err;
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastError instanceof UpstreamError) throw lastError;
  throw new UpstreamError(host, 0, `${host} did not answer in time`);
}

export async function getJson<T>(url: string, schema: ZodType<T>, opts: GetOptions = {}): Promise<T> {
  const text = await getText(url, opts);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UpstreamError(new URL(url).host, 200, `${new URL(url).host} returned something other than JSON`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new UpstreamError(new URL(url).host, 200, `${new URL(url).host} returned an unexpected shape`);
  }
  return parsed.data;
}

/** A fetcher that serves recorded fixtures and refuses anything unrecorded. */
export function replayFetcher(dir: string): Fetcher {
  return async (url) => {
    const path = join(dir, `${urlHash(url)}.gz`);
    if (!existsSync(path)) throw new Error(`No recorded fixture for ${publicUrl(url)}`);
    const { status, body } = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as {
      status: number;
      body: string;
    };
    return new Response(body, { status });
  };
}

export function clearHttpCache(): void {
  memory.clear();
  memoryBytes = 0;
}
