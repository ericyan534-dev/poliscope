import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Corpus } from '../server/corpus/db.ts';
import { createApp, type AppConfig } from '../server/app.ts';
import { scriptedModel } from '../server/llm/gemini.ts';
import { AnswerCache, DailyBudget, RateLimiter } from '../server/safety.ts';
import { fixtureCorpus } from './helpers.ts';

let corpus: Corpus;
beforeAll(async () => {
  ({ corpus } = await fixtureCorpus());
});

function app(over: Partial<AppConfig> = {}) {
  return createApp({
    corpus,
    embedder: null,
    model: null,
    modelId: 'test',
    killSwitch: false,
    dailyBudget: 5,
    askPer10Min: 8,
    askPerDay: 40,
    keys: { congress: 'DEMO_KEY', fec: 'DEMO_KEY' },
    version: 'test',
    log: () => {},
    ...over,
  });
}

const TOPIC = { question: 'What bills in this Congress deal with insulin prices?' };

function events(text: string) {
  return text
    .split('\n\n')
    .filter((b) => b.startsWith('data:'))
    .map((b) => JSON.parse(b.slice(5)) as { type: string; [k: string]: unknown });
}

describe('limits', () => {
  it('counts per address in sliding windows', () => {
    let t = 0;
    const rl = new RateLimiter([{ ms: 1000, max: 2 }], () => t);
    expect(rl.check('a')).toBe(0);
    expect(rl.check('a')).toBe(0);
    expect(rl.check('a')).toBeGreaterThan(0);
    expect(rl.check('b')).toBe(0);
    t = 1500;
    expect(rl.check('a')).toBe(0);
  });

  it('spends a daily budget that resets at midnight UTC', () => {
    let t = Date.parse('2026-12-05T23:59:00Z');
    const b = new DailyBudget(1, () => t);
    expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
    t = Date.parse('2026-12-06T00:01:00Z');
    expect(b.left()).toBe(1);
  });

  it('keys cached answers by a hash, so no question text is kept', () => {
    const k = AnswerCache.key('Should I support H.R. 5376?', undefined);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(AnswerCache.key('should i support h.r. 5376', undefined)).toBe(k);
  });
});

describe('HTTP surface', () => {
  it('refuses API calls without the edge secret, but always answers health and status', async () => {
    const a = app({ edgeSecret: 's3cret' });
    expect((await request(a).get('/healthz')).status).toBe(200);
    const status = await request(a).get('/api/status');
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ name: 'PoliScope', ok: true });
    expect(Object.keys(status.body).sort()).toEqual(['corpus', 'name', 'ok', 'version']);
    expect(JSON.stringify(status.body)).not.toMatch(/gemini|google|bge|xenova|model/i);
    expect((await request(a).post('/api/ask').send(TOPIC)).status).toBe(403);
    const ok = await request(a).post('/api/ask').set('x-edge-secret', 's3cret').send(TOPIC);
    expect(ok.status).toBe(200);
  });

  it('caps question length and validates bill ids', async () => {
    const a = app();
    const long = await request(a).post('/api/ask').send({ question: 'x'.repeat(501) });
    expect(long.status).toBe(400);
    expect(long.body.error.message).toMatch(/500 characters/);
    expect((await request(a).post('/api/ask').send({ question: 'hi there', context: { billId: '../v3/x' } })).status).toBe(400);
    expect((await request(a).get('/api/bills/117-hr-5376;drop')).status).toBe(404);
  });

  it('limits questions per address and says when to come back', async () => {
    const a = app({ askPer10Min: 2 });
    await request(a).post('/api/ask').send(TOPIC);
    await request(a).post('/api/ask').send(TOPIC);
    const third = await request(a).post('/api/ask').send(TOPIC);
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.body.error.message).toMatch(/Try again in \d+ minutes/);
  });

  it('keeps two visitors apart: one visitor’s limit leaves the other untouched', async () => {
    const a = app({ askPer10Min: 1, edgeSecret: 'k' });
    const asA = () => request(a).post('/api/ask').set('x-edge-secret', 'k').set('x-client-ip', '203.0.113.1').send(TOPIC);
    const asB = () => request(a).post('/api/ask').set('x-edge-secret', 'k').set('x-client-ip', '203.0.113.2').send(TOPIC);
    expect((await asA()).status).toBe(200);
    expect((await asA()).status).toBe(429);
    expect((await asB()).status).toBe(200);
  });

  it('pauses everything but status under the kill switch', async () => {
    const a = app({ killSwitch: true });
    const r = await request(a).post('/api/ask').send(TOPIC);
    expect(r.status).toBe(503);
    expect(r.body.error.message).toMatch(/paused/);
    expect((await request(a).get('/api/status')).body.ok).toBe(false);
  });

  it('says plainly when the day’s model budget is spent, and still answers from the record', async () => {
    const a = app({ dailyBudget: 0, model: scriptedModel('Never used [1].') });
    const r = await request(a).post('/api/ask').send(TOPIC);
    const answer = events(r.text).find((e) => e.type === 'answer')!;
    expect(answer.mode).toBe('record');
    expect(answer.note).toMatch(/Today’s demo budget for written answers is used up/);
    expect(String(answer.text)).toMatch(/Insulin/);
  });

  it('logs no question text', async () => {
    const lines: string[] = [];
    const a = app({ log: (l) => lines.push(JSON.stringify(l)) });
    await request(a).post('/api/ask').send({ question: 'A very private question about insulin bills' });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/private|insulin/);
  });
});
