// Public-demo protections that hold even when the edge is bypassed.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AskEvent } from '../shared/types.ts';

/** Sliding-window counter per client address. Keeps only timestamps, never what was asked. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly windows: { ms: number; max: number }[],
    private readonly now: () => number = Date.now,
  ) {}

  /** Records a hit and returns how long to wait in seconds, or 0 when allowed. */
  check(key: string): number {
    const t = this.now();
    const longest = Math.max(...this.windows.map((w) => w.ms));
    const list = (this.hits.get(key) ?? []).filter((x) => t - x < longest);
    for (const w of this.windows) {
      const inWindow = list.filter((x) => t - x < w.ms);
      if (inWindow.length >= w.max) {
        this.hits.set(key, list);
        return Math.ceil((w.ms - (t - inWindow[0]!)) / 1000);
      }
    }
    list.push(t);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) this.sweep(t, longest);
    return 0;
  }

  private sweep(t: number, longest: number): void {
    for (const [k, v] of this.hits) if (v.every((x) => t - x >= longest)) this.hits.delete(k);
  }
}

/** A daily allowance of model calls, reset at midnight UTC. */
export class DailyBudget {
  private day = '';
  private used = 0;

  constructor(
    readonly perDay: number,
    private readonly now: () => number = Date.now,
  ) {}

  private roll(): void {
    const d = new Date(this.now()).toISOString().slice(0, 10);
    if (d !== this.day) {
      this.day = d;
      this.used = 0;
    }
  }

  take(): boolean {
    this.roll();
    if (this.used >= this.perDay) return false;
    this.used += 1;
    return true;
  }

  left(): number {
    this.roll();
    return Math.max(0, this.perDay - this.used);
  }
}

/** Requests must carry the edge Worker's shared secret, except health and status. */
export function edgeGuard(secret: string | undefined) {
  const expected = secret ? Buffer.from(secret) : null;
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!expected || req.path === '/healthz' || req.path === '/api/status' || !req.path.startsWith('/api/')) {
      next();
      return;
    }
    const got = Buffer.from(String(req.headers['x-edge-secret'] ?? ''));
    if (got.length === expected.length && timingSafeEqual(got, expected)) {
      next();
      return;
    }
    res.status(403).json({ error: { code: 'forbidden', message: 'This address only serves the PoliScope site.' } });
  };
}

/** The visitor's address: forwarded by the edge when the request came through it, else the socket. */
export function clientAddress(req: Request, trustedEdge: boolean): string {
  if (trustedEdge) {
    // The Worker sets x-client-ip itself and overwrites any value a visitor sends.
    const forwarded = req.headers['x-client-ip'] ?? req.headers['cf-connecting-ip'];
    if (typeof forwarded === 'string' && forwarded) return forwarded;
  }
  const fly = req.headers['fly-client-ip'];
  if (typeof fly === 'string' && fly) return fly;
  return req.socket.remoteAddress ?? 'unknown';
}

export const LIMITS = {
  questionChars: 500,
  historyItems: 3,
  historyChars: 600,
};

/**
 * Finished answers to first questions, keyed by a hash of the normalised question and bill.
 * Only the hash is kept, so the cache holds public-record answers and none of the visitor's words.
 */
export class AnswerCache {
  private readonly map = new Map<string, { at: number; events: AskEvent[] }>();

  constructor(
    private readonly ttlMs = 24 * 3600_000,
    private readonly max = 400,
  ) {}

  static key(question: string, billId: string | undefined): string {
    const norm = question.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return createHash('sha256').update(`${billId ?? ''}|${norm}`).digest('hex');
  }

  get(key: string): AskEvent[] | null {
    const hit = this.map.get(key);
    if (!hit || Date.now() - hit.at > this.ttlMs) return null;
    return hit.events;
  }

  set(key: string, events: AskEvent[]): void {
    this.map.set(key, { at: Date.now(), events });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}
