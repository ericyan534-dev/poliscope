// Talks only to PoliScope's own origin.
import type {
  AskContext,
  AskEvent,
  BillDetail,
  BillSummary,
  FeaturedRun,
  InfluenceReport,
  Ld203Summary,
  MemberProfile,
  OrgHit,
  OrgProfile,
  RollCall,
  RulesReport,
  SectionDiff,
  StatusReport,
  VersionChange,
  VersionsReport,
} from '../../shared/types.ts';

export interface MemberHit {
  bioguide: string;
  name: string;
  party: string | null;
  state: string | null;
  district: string | null;
  chamber: string | null;
  current: boolean;
}

export interface MeetingItem {
  eventId: string;
  chamber: string;
  congress: number;
  date: string | null;
  type: string | null;
  status: string | null;
  title: string;
  committees: string | null;
  url: string;
  via: 'related' | 'title';
}

export interface CrsReportRow {
  id: string;
  title: string;
  published: string | null;
  updated: string | null;
  status: string | null;
  kind: string | null;
  authors: string | null;
  summary: string | null;
  url: string;
  pdf: string | null;
  via: 'bill' | 'law';
}

export type VoteFilter = 'all' | 'yea' | 'nay' | 'present' | 'missed';

export interface MemberVote {
  chamber: 'House' | 'Senate';
  congress: number;
  roll: number;
  date: string;
  billId: string;
  citation: string | null;
  title: string | null;
  question: string;
  result: string | null;
  yea: number;
  nay: number;
  vote: string;
  url: string;
}

export type MemberVotes =
  | { available: false }
  | {
      available: true;
      counts: { all: number; yea: number; nay: number; present: number; missed: number };
      page: number;
      pageSize: number;
      votes: MemberVote[];
    };

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The public source behind an API path, in the words a reader knows. */
function sourceOf(path: string): string {
  if (/\/registrants\/|\/orgs|\/influence/.test(path)) return 'The Senate lobbying database (lda.gov)';
  if (/\/votes/.test(path)) return 'The House Clerk’s or the Senate’s vote records';
  if (/\/rules/.test(path)) return 'The Federal Register';
  if (/\/compare|\/diff|\/versions|\/bills\//.test(path)) return 'GovInfo';
  return 'A public source';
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
    // A gateway timeout or a bad gateway means a source behind PoliScope was too slow, not the visitor's request.
    const slow = res.status === 502 || res.status === 504 || res.status === 524;
    throw new ApiError(
      body?.error?.code ?? (slow ? 'upstream' : 'internal'),
      body?.error?.message ??
        (slow ? `${sourceOf(path)} did not answer in time. Your other results stay on the page.` : 'Something went wrong on PoliScope’s side.'),
    );
  }
  return body as T;
}

export const api = {
  status: (signal?: AbortSignal) => getJson<StatusReport>('/api/status', signal),
  bill: (id: string, signal?: AbortSignal) => getJson<BillDetail>(`/api/bills/${id}`, signal),
  brief: (id: string, signal?: AbortSignal) => getJson<BillSummary>(`/api/bills/${id}/brief`, signal),
  related: (id: string, signal?: AbortSignal) =>
    getJson<{ billId: string; relatedBills: BillDetail['relatedBills'] }>(`/api/bills/${id}/related`, signal),
  summary: (id: string, signal?: AbortSignal) => getJson<{ billId: string; summary: string }>(`/api/bills/${id}/summary`, signal),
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
  votes: (id: string, signal?: AbortSignal) => getJson<{ billId: string; votes: RollCall[]; complete: boolean }>(`/api/bills/${id}/votes`, signal),
  meetings: (id: string, signal?: AbortSignal) =>
    getJson<{ billId: string; available: boolean; meetings: MeetingItem[]; coverage?: { fromYear: number | null; complete: boolean } }>(`/api/bills/${id}/meetings`, signal),
  crs: (id: string, signal?: AbortSignal) =>
    getJson<{ billId: string; available: boolean; reports: CrsReportRow[]; coverage?: { completeAfter: string | null; complete: boolean; listed: number; fetched: number } }>(`/api/bills/${id}/crs`, signal),
  rules: (id: string, signal?: AbortSignal) => getJson<{ billId: string; rules: RulesReport | null }>(`/api/bills/${id}/rules`, signal),
  members: (q: string, signal?: AbortSignal) => getJson<{ hits: MemberHit[] }>(`/api/members?q=${encodeURIComponent(q)}`, signal),
  member: (id: string, cycle: number | null, signal?: AbortSignal) =>
    getJson<MemberProfile>(`/api/members/${id}${cycle ? `?cycle=${cycle}` : ''}`, signal),
  followed: (ids: string[], signal?: AbortSignal) =>
    getJson<{
      bills: ({ id: string; found: false } | { id: string; found: true; citation: string; title: string; status: string; latestAction: { date: string; text: string } | null })[];
    }>(`/api/bills/status?ids=${ids.map(encodeURIComponent).join(',')}`, signal),
  district: async (address: string) => {
    const res = await fetch('/api/district', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ address }),
    }).catch(() => {
      throw new ApiError('network', 'PoliScope could not be reached. Check your connection and try again.');
    });
    const body = (await res.json().catch(() => null)) as
      | ({ error?: { code: string; message: string } } & (
          | { found: false }
          | { found: true; matchedAddress: string; state: string; district: string; members: MemberHit[] }
        ))
      | null;
    if (!res.ok || !body) throw new ApiError(body?.error?.code ?? 'internal', body?.error?.message ?? 'Something went wrong. Please try again.');
    return body;
  },
  memberVotes: (id: string, cast: VoteFilter, page: number, signal?: AbortSignal) =>
    getJson<MemberVotes>(`/api/members/${id}/votes?cast=${cast}&page=${page}`, signal),
  sponsored: (id: string, kind: 'all' | 'bills' | 'resolutions', area: string | null, page: number, signal?: AbortSignal) =>
    getJson<{ total: number; page: number; pageSize: number; areas: { area: string; count: number }[]; bills: BillSummary[] }>(
      `/api/members/${id}/sponsored?kind=${kind}&page=${page}${area !== null ? `&area=${encodeURIComponent(area)}` : ''}`,
      signal,
    ),
  orgs: (q: string, signal?: AbortSignal) => getJson<{ hits: OrgHit[] }>(`/api/orgs?q=${encodeURIComponent(q)}`, signal),
  org: (name: string, from: number, to: number, signal?: AbortSignal) =>
    getJson<OrgProfile>(`/api/orgs/profile?name=${encodeURIComponent(name)}&from=${from}&to=${to}`, signal),
  firmYears: (id: number, signal?: AbortSignal) =>
    getJson<{ years: { year: number; reports: number }[] }>(`/api/registrants/${id}/years`, signal),
  firm: (id: number, year: number, signal?: AbortSignal) =>
    getJson<Ld203Summary>(`/api/registrants/${id}/contributions?year=${year}`, signal),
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
