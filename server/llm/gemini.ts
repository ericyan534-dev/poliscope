// Streams text from the Gemini Developer API (REST, server-sent events). Called only from the server.

export interface LlmRequest {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

/** Anything that can stream an answer: Gemini in production, a script in tests. */
export interface TextModel {
  readonly id: string;
  stream(req: LlmRequest): AsyncGenerator<string, LlmUsage>;
}

export class ModelError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ModelError';
  }
}

interface StreamChunk {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export function geminiModel(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): TextModel {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;

  async function open(req: LlmRequest, withThinkingConfig: boolean): Promise<Response> {
    const generationConfig: Record<string, unknown> = { maxOutputTokens: req.maxOutputTokens, temperature: 0.2 };
    if (withThinkingConfig) generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    return fetchImpl(url, {
      method: 'POST',
      signal: req.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
        generationConfig,
      }),
    });
  }

  return {
    id: model,
    async *stream(req) {
      let res = await open(req, true);
      // Some models refuse the thinking setting; the request is still valid without it.
      if (res.status === 400) res = await open(req, false);
      if (!res.ok || !res.body) throw new ModelError(res.status, `The model service answered ${res.status}`);
      const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(bytes, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          let chunk: StreamChunk;
          try {
            chunk = JSON.parse(line.slice(5)) as StreamChunk;
          } catch {
            continue;
          }
          if (chunk.usageMetadata) {
            usage.inputTokens = chunk.usageMetadata.promptTokenCount ?? usage.inputTokens;
            usage.outputTokens =
              (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0);
          }
          for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
            if (part.text && !part.thought) yield part.text;
          }
        }
      }
      return usage;
    },
  };
}

/** A model that replays fixed text in small pieces. Used by tests and by the recorded journeys. */
export function scriptedModel(text: string, id = 'scripted'): TextModel {
  return {
    id,
    async *stream() {
      for (let i = 0; i < text.length; i += 17) yield text.slice(i, i + 17);
      return { inputTokens: 0, outputTokens: 0 };
    },
  };
}
