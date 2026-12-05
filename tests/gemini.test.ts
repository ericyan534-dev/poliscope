import { describe, expect, it } from 'vitest';
import { geminiModel, ModelError } from '../server/llm/gemini.ts';

function sse(chunks: object[]): Response {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function collect(gen: AsyncGenerator<string, { inputTokens: number; outputTokens: number }>) {
  const parts: string[] = [];
  let r = await gen.next();
  while (!r.done) {
    parts.push(r.value);
    r = await gen.next();
  }
  return { text: parts.join(''), usage: r.value };
}

describe('geminiModel', () => {
  it('streams text parts, skips thought parts and reports usage', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return sse([
        { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }] } }] },
        { candidates: [{ content: { parts: [{ text: 'The Senate passed it' }] } }] },
        { candidates: [{ content: { parts: [{ text: ' 51 to 50 [3].' }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 12 } },
      ]);
    }) as typeof fetch;
    const m = geminiModel('k', 'gemini-3.5-flash-lite', fake);
    const { text, usage } = await collect(m.stream({ system: 's', prompt: 'p', maxOutputTokens: 600 }));
    expect(text).toBe('The Senate passed it 51 to 50 [3].');
    expect(usage).toEqual({ inputTokens: 900, outputTokens: 12 });
    expect(calls[0]!.url).toContain('gemini-3.5-flash-lite:streamGenerateContent?alt=sse');
    expect(calls[0]!.body.generationConfig).toMatchObject({ maxOutputTokens: 600 });
  });

  it('retries once without the thinking setting when the model refuses it', async () => {
    let n = 0;
    const fake = (async (_url: string, init: RequestInit) => {
      n += 1;
      const cfg = (JSON.parse(String(init.body)) as { generationConfig: Record<string, unknown> }).generationConfig;
      if (cfg.thinkingConfig) return new Response('{}', { status: 400 });
      return sse([{ candidates: [{ content: { parts: [{ text: 'ok [1].' }] } }] }]);
    }) as typeof fetch;
    const { text } = await collect(geminiModel('k', 'm', fake).stream({ system: 's', prompt: 'p', maxOutputTokens: 10 }));
    expect(text).toBe('ok [1].');
    expect(n).toBe(2);
  });

  it('raises a ModelError without the response body on failure', async () => {
    const fake = (async () => new Response('{"error":{"message":"API key not valid. key=abc"}}', { status: 403 })) as typeof fetch;
    await expect(collect(geminiModel('k', 'm', fake).stream({ system: 's', prompt: 'p', maxOutputTokens: 10 }))).rejects.toThrow(
      new ModelError(403, 'The model service answered 403'),
    );
  });
});
