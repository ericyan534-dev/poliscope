// Talks only to PoliScope's own origin.
import type {
  AskContext,
  AskEvent,
  BillDetail,
  BillSummary,
  FeaturedRun,
  InfluenceReport,
  SectionDiff,
  StatusReport,
  VersionChange,
  VersionsReport,
} from '../../shared/types.ts';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { signal, headers: { accept: 'application/json' } });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('network', 'PoliScope could not be reached. Check your connection and try again.');
  }
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!res.ok) {
    throw new ApiError(body?.error?.code ?? 'internal', body?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return body as T;
}

export const api = {
  status: (signal?: AbortSignal) => getJson<StatusReport>('/api/status', signal),
  bill: (id: string, signal?: AbortSignal) => getJson<BillDetail>(`/api/bills/${id}`, signal),
  versions: (id: string, signal?: AbortSignal) => getJson<VersionsReport>(`/api/bills/${id}/versions`, signal),
  compare: (id: string, from: string, to: string, signal?: AbortSignal) =>
    getJson<VersionChange>(`/api/bills/${id}/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, signal),
  influence: (id: string, signal?: AbortSignal) => getJson<InfluenceReport>(`/api/bills/${id}/influence`, signal),
  diff: (id: string, from: string, to: string, key: string, signal?: AbortSignal) =>
    getJson<SectionDiff>(
      `/api/bills/${id}/diff?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&key=${encodeURIComponent(key)}`,
      signal,
    ),
  search: (q: string, signal?: AbortSignal) =>
    getJson<{ hits: (BillSummary & { why: string })[] }>(`/api/search?q=${encodeURIComponent(q)}`, signal),
  featured: (slug: string, signal?: AbortSignal) => getJson<FeaturedRun>(`/featured/${slug}.json`, signal),
};

/** POSTs a question and yields the server's events as they stream in. */
export async function* ask(question: string, context: AskContext, signal: AbortSignal): AsyncGenerator<AskEvent> {
  let res: Response;
  try {
    res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ question, context }),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    yield { type: 'error', code: 'upstream', message: 'PoliScope could not be reached. Check your connection and try again.' };
    return;
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: { code: AskEventErrorCode; message: string } } | null;
    yield {
      type: 'error',
      code: body?.error?.code ?? 'internal',
      message: body?.error?.message ?? 'Something went wrong. Please try again.',
    };
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('');
      if (data) yield JSON.parse(data) as AskEvent;
    }
  }
}

type AskEventErrorCode = Extract<AskEvent, { type: 'error' }>['code'];
