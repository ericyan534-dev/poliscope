// The PoliScope question graph (LangGraph). It routes a question, resolves the bill, gathers the bill's record,
// versions and money in parallel (or searches the index for a topic), then writes and verifies a cited answer.
//
//   route ─► resolve ─┬─► record ────┐
//     │               ├─► versions ──┼─► retrieve ─► compose ─► verify
//     │               └─► influence ─┘       ▲
//     └──────────► search ───────────────────┘
import { Annotation, END, START, StateGraph, type LangGraphRunnableConfig } from '@langchain/langgraph';
import type {
  AskContext,
  AskEvent,
  BillDetail,
  BillSummary,
  Citation,
  InfluenceReport,
  Intent,
  Passage,
  StepId,
  VersionsReport,
} from '../../shared/types.ts';
import type { Corpus, IndexedBill } from '../corpus/db.ts';
import type { Embedder } from '../corpus/embed.ts';
import { congressIn, isTopicQuestion, resolveBill, type Resolution } from '../corpus/resolve.ts';
import { hybridSearch } from '../corpus/search.ts';
import { parseBillId } from '../lib/bills.ts';
import type { TextModel } from '../llm/gemini.ts';
import { freshen } from '../sources/congress.ts';
import { fetchBill } from '../sources/govinfo.ts';
import {
  billPassages,
  buildPrompt,
  rankSections,
  SYSTEM_PROMPT,
  topicPassages,
  type BillEvidence,
  type Focus,
  type PassageIndex,
} from '../tools/answerGrounder.ts';
import { influenceReport } from '../tools/influenceLookup.ts';
import { latestSections, versionsReport } from '../tools/policyDna.ts';
import { declinedOffer, recordBillAnswer, recordTopicAnswer } from '../tools/recordAnswer.ts';
import { AnswerGate } from './citations.ts';
import { DECLINE_TEXT, isAdviceRequest } from './guardrail.ts';

export interface Budget {
  /** Takes one model call from today's allowance; false when it is spent. */
  take(): boolean;
}

export interface GraphDeps {
  corpus: Corpus;
  embedder: Embedder | null;
  model: TextModel | null;
  budget: Budget;
  keys: { congress: string; fec: string; lda?: string };
  maxOutputTokens: number;
}

type Hit = BillSummary & { why: string };

const State = Annotation.Root({
  question: Annotation<string>(),
  context: Annotation<AskContext>(),
  intent: Annotation<Intent>(),
  focus: Annotation<Focus>(),
  resolution: Annotation<Resolution | null>(),
  bill: Annotation<BillDetail | null>(),
  versionsReport: Annotation<VersionsReport | null>(),
  influenceReport: Annotation<InfluenceReport | null>(),
  sections: Annotation<BillEvidence['sections']>(),
  hits: Annotation<Hit[]>(),
  passages: Annotation<Passage[]>(),
  index: Annotation<PassageIndex | null>(),
  answer: Annotation<{ text: string; mode: 'model' | 'record' | 'declined'; note?: string } | null>(),
  problems: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
});

type S = typeof State.State;

export function focusOf(question: string): Focus {
  return {
    versions: /chang|version|differ|amend|rewr|replac|between the (house|senate)|house and (the )?senate|senate and (the )?house|text/i.test(question),
    influence: /lobb(y|ied|ies|ying|yist)|who funds|funded by|funders?\b|donor|money|financ|contribut|\bpacs?\b|campaign|paid|raise/i.test(question),
    status: /pass|status|vote|sign|law\b|where is|happen|chamber|stage|progress|veto/i.test(question),
    content: /what does|what would|provision|section|require|say|cover|do\b|does it|insulin|tax|price|cost/i.test(question),
  };
}

const LABELS: Record<StepId, string> = {
  route: 'Reading the question',
  resolve: 'Finding the bill',
  record: 'Reading the bill’s record on GovInfo',
  versions: 'Comparing the published text versions',
  influence: 'Checking lobbying filings and campaign finance',
  search: 'Searching the bill index',
  retrieve: 'Gathering passages from the record',
  compose: 'Writing the answer',
  verify: 'Checking every citation',
};

function emit(config: LangGraphRunnableConfig, event: AskEvent): void {
  config.writer?.(event);
}

function step(config: LangGraphRunnableConfig, id: StepId, state: 'start' | 'done', detail?: string): void {
  emit(config, { type: 'step', id, label: LABELS[id], state, ...(detail ? { detail } : {}) });
}

function summaryOf(b: IndexedBill | BillDetail): BillSummary {
  return {
    id: b.id,
    congress: b.congress,
    type: b.type,
    number: b.number,
    citation: b.citation,
    title: b.title,
    officialTitle: b.officialTitle,
    sponsor: b.sponsor,
    cosponsorCount: b.cosponsorCount,
    policyArea: b.policyArea,
    introduced: b.introduced,
    latestAction: b.latestAction,
    status: b.status,
    law: b.law,
    summary: b.summary.slice(0, 600),
    url: b.url,
  };
}

export function buildGraph(deps: GraphDeps) {
  const route = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'route', 'start');
    const intent: Intent = isAdviceRequest(s.question)
      ? 'advice'
      : isTopicQuestion(s.question)
        ? 'topic'
        : 'bill';
    step(config, 'route', 'done', intent === 'advice' ? 'A request for a recommendation' : undefined);
    return { intent, focus: focusOf(s.question) };
  };

  const resolve = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'resolve', 'start');
    const contextId = s.context.billId && parseBillId(s.context.billId) ? s.context.billId : undefined;
    const resolution = resolveBill(deps.corpus, s.question, contextId);
    if (!resolution) {
      step(config, 'resolve', 'done', 'No single bill named; searching by topic');
      return { resolution: null, bill: null, intent: s.intent === 'advice' ? 'advice' : 'topic' };
    }
    const key = parseBillId(resolution.bill.id)!;
    try {
      let bill = await fetchBill(key);
      if (bill.congress >= 119) bill = await freshen(bill, deps.keys.congress);
      emit(config, { type: 'bill', bill: summaryOf(bill) });
      step(config, 'resolve', 'done', `${bill.citation}, ${bill.congress}th Congress`);
      return { resolution, bill };
    } catch {
      step(config, 'resolve', 'done', 'GovInfo did not answer');
      return { resolution, bill: null, problems: ['The bill’s record on GovInfo could not be read just now.'] };
    }
  };

  const record = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'record', 'start');
    let sections: BillEvidence['sections'] = [];
    if (s.bill && s.focus.content && s.intent !== 'advice' && !s.focus.influence) {
      try {
        const bill = s.bill;
        const find = async () => {
          const latest = await latestSections(bill);
          if (!latest) return [];
          const ranked = await rankSections(s.question, latest.sections, deps.embedder, 3);
          return ranked.map((section) => ({ section, url: latest.url, label: latest.label }));
        };
        // A very long bill must not hold up the answer; the summary and actions still carry it.
        const timeout = new Promise<BillEvidence['sections']>((resolve) => setTimeout(() => resolve([]), 12_000));
        sections = await Promise.race([find(), timeout]);
      } catch {
        // The summary and actions still answer most questions about a bill.
      }
    }
    step(config, 'record', 'done', s.bill ? `${s.bill.actions.length} actions, ${s.bill.cosponsorCount} cosponsors` : undefined);
    return { sections };
  };

  const versions = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'versions', 'start', s.bill ? `${s.bill.versions.length} versions` : undefined);
    try {
      const report = s.bill ? await versionsReport(s.bill) : null;
      step(config, 'versions', 'done', report ? `${report.versions.length} versions, ${report.changes.length} comparisons` : undefined);
      return { versionsReport: report };
    } catch {
      step(config, 'versions', 'done', 'Some texts could not be read');
      return { versionsReport: null, problems: ['Some text versions could not be read from GovInfo just now.'] };
    }
  };

  const influence = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'influence', 'start');
    try {
      const report = s.bill
        ? await influenceReport(deps.corpus, s.bill, { ldaApiKey: deps.keys.lda, fecApiKey: deps.keys.fec })
        : null;
      step(
        config,
        'influence',
        'done',
        report ? `${report.lobbying.filingCount} lobbying reports, ${report.finance.rows.length} campaigns` : undefined,
      );
      return { influenceReport: report };
    } catch {
      step(config, 'influence', 'done', 'The money sources did not answer');
      return { influenceReport: null, problems: ['Lobbying and campaign finance sources could not be reached just now.'] };
    }
  };

  const search = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    const congress = congressIn(s.question);
    step(config, 'search', 'start', `${deps.corpus.count().toLocaleString('en-US')} bills`);
    const found = await hybridSearch(deps.corpus, deps.embedder, s.question, { congress, limit: 6 });
    const hits: Hit[] = found.map((h) => ({ ...summaryOf(h.bill), why: h.why }));
    emit(config, { type: 'bills', bills: hits });
    step(config, 'search', 'done', `${hits.length} bills`);
    return { hits };
  };

  const retrieve = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'retrieve', 'start');
    if (s.bill) {
      const index = billPassages(
        { bill: s.bill, versions: s.versionsReport, influence: s.influenceReport, sections: s.sections ?? [] },
        s.focus,
      );
      emit(config, { type: 'passages', passages: index.passages });
      step(config, 'retrieve', 'done', `${index.passages.length} passages`);
      return { passages: index.passages, index };
    }
    const passages = topicPassages(s.hits ?? []);
    emit(config, { type: 'passages', passages });
    step(config, 'retrieve', 'done', `${passages.length} passages`);
    return { passages, index: null };
  };

  const compose = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'compose', 'start');
    const evidence: BillEvidence | null = s.bill
      ? { bill: s.bill, versions: s.versionsReport, influence: s.influenceReport, sections: s.sections ?? [] }
      : null;

    if (s.intent === 'advice') {
      const offer = evidence && s.index ? declinedOffer(evidence, s.index) : '';
      step(config, 'compose', 'done', 'Declined');
      emit(config, {
        type: 'offer',
        options: evidence ? ['What does it do?', 'Who lobbied on it?', 'Has it passed either chamber?'] : [],
      });
      return { answer: { text: offer ? `${DECLINE_TEXT}\n\n${offer}` : DECLINE_TEXT, mode: 'declined' } };
    }

    const recordText = () =>
      evidence && s.index ? recordBillAnswer(evidence, s.index, s.focus) : recordTopicAnswer(s.hits ?? [], congressIn(s.question));

    if (s.passages.length === 0) {
      step(config, 'compose', 'done');
      return {
        answer: {
          text: '',
          mode: 'record',
          note: 'Nothing in the index matches this question. Try a bill number such as H.R. 5376, a bill’s name, or a topic.',
        },
      };
    }

    if (!deps.model) {
      step(config, 'compose', 'done', 'From the record');
      return { answer: { text: recordText(), mode: 'record' } };
    }
    if (!deps.budget.take()) {
      step(config, 'compose', 'done', 'From the record');
      return {
        answer: {
          text: recordText(),
          mode: 'record',
          note: 'Today’s demo budget for written answers is used up, so this answer is assembled directly from the record.',
        },
      };
    }

    const gate = new AnswerGate(new Set(s.passages.map((p) => p.n)));
    const prompt = buildPrompt(s.question, s.passages, s.context.history ?? []);
    try {
      const stream = deps.model.stream({
        system: SYSTEM_PROMPT,
        prompt,
        maxOutputTokens: deps.maxOutputTokens,
        signal: config.signal,
      });
      for await (const chunk of stream) {
        for (const sentence of gate.push(chunk)) emit(config, { type: 'sentence', text: sentence.text, para: sentence.para });
      }
      for (const sentence of gate.finish()) emit(config, { type: 'sentence', text: sentence.text, para: sentence.para });
    } catch {
      step(config, 'compose', 'done', 'From the record');
      return {
        answer: {
          text: recordText(),
          mode: 'record',
          note: 'The writing model did not answer, so this answer is assembled directly from the record.',
        },
      };
    }
    const verdict = gate.verdict();
    step(config, 'compose', 'done');
    if (verdict === 'ok') return { answer: { text: completeAnswer(gate.text(), s, evidence), mode: 'model' } };
    const why =
      verdict === 'advice'
        ? 'The written answer strayed into opinion, so PoliScope replaced it with one assembled directly from the record.'
        : 'The written answer leaned on statements it could not cite, so PoliScope replaced it with one assembled directly from the record.';
    return { answer: { text: recordText(), mode: 'record', note: why } };
  };

  const verify = async (s: S, config: LangGraphRunnableConfig): Promise<Partial<S>> => {
    step(config, 'verify', 'start');
    const answer = s.answer ?? { text: '', mode: 'record' as const };
    const { text, passages } = renumber(answer.text, s.passages);
    if (passages.length > 0) emit(config, { type: 'passages', passages });
    const citations: Citation[] = passages
      .filter((p) => text.includes(`[${p.n}]`))
      .map((p) => ({ n: p.n, label: p.label, url: p.url }));
    const note = [answer.note, ...(s.problems ?? [])].filter(Boolean).join(' ');
    emit(config, { type: 'answer', text, citations, mode: answer.mode, ...(note ? { note } : {}) });
    step(config, 'verify', 'done', `${citations.length} sources`);
    emit(config, { type: 'done', intent: s.intent, ...(s.bill ? { billId: s.bill.id } : {}) });
    return {};
  };

  return new StateGraph(State)
    .addNode('route', route)
    .addNode('resolve', resolve)
    .addNode('record', record)
    .addNode('versions', versions)
    .addNode('influence', influence)
    .addNode('search', search)
    .addNode('retrieve', retrieve)
    .addNode('compose', compose)
    .addNode('verify', verify)
    .addEdge(START, 'route')
    .addConditionalEdges('route', (s: S) => (s.intent === 'topic' && !hasBillHint(s) ? 'search' : 'resolve'), [
      'search',
      'resolve',
    ])
    .addConditionalEdges(
      'resolve',
      (s: S) => {
        if (!s.bill) return s.resolution ? ['retrieve'] : ['search'];
        const branches: ('record' | 'versions' | 'influence')[] = ['record'];
        if (s.intent !== 'advice' && s.focus.versions) branches.push('versions');
        if (s.intent !== 'advice' && s.focus.influence) branches.push('influence');
        return branches;
      },
      ['record', 'versions', 'influence', 'retrieve', 'search'],
    )
    .addEdge('record', 'retrieve')
    .addEdge('versions', 'retrieve')
    .addEdge('influence', 'retrieve')
    .addEdge('search', 'retrieve')
    .addEdge('retrieve', 'compose')
    .addEdge('compose', 'verify')
    .addEdge('verify', END)
    .compile();
}

/** A topic question that still names a bill ("bills like H.R. 5376") goes through resolution first. */
function hasBillHint(s: S): boolean {
  return /\b(h\.?\s?r\.?|s\.)\s?\d/i.test(s.question);
}

export type PoliGraph = ReturnType<typeof buildGraph>;

/**
 * Renumbers sources in order of first citation (1, 2, 3 ...), puts the uncited ones after them, and rewrites the
 * marks to match. Any mark without a passage is dropped: the last line of defence before the answer leaves.
 */
export function renumber(text: string, passages: Passage[]): { text: string; passages: Passage[] } {
  const byN = new Map(passages.map((p) => [p.n, p]));
  const order: number[] = [];
  for (const m of text.matchAll(/\[(\d+)\]/g)) {
    const n = Number(m[1]);
    if (byN.has(n) && !order.includes(n)) order.push(n);
  }
  const rest = passages.map((p) => p.n).filter((n) => !order.includes(n));
  const map = new Map([...order, ...rest].map((old, i) => [old, i + 1]));
  return {
    text: text
      .replace(/\[(\d+)\]/g, (_m, n: string) => (map.has(Number(n)) ? `[${map.get(Number(n))}]` : ''))
      .replace(/[ \t]+([.,;])/g, '$1'),
    passages: [...order, ...rest].map((old) => ({ ...byN.get(old)!, n: map.get(old)! })),
  };
}

export async function* runGraph(
  graph: PoliGraph,
  question: string,
  context: AskContext,
  signal?: AbortSignal,
): AsyncGenerator<AskEvent> {
  const stream = await graph.stream({ question, context }, { streamMode: 'custom', signal });
  for await (const event of stream) yield event as AskEvent;
}

/**
 * A written answer to a question that asks about lobbying or money must say what that record shows. When it cites
 * none of the lobbying or finance passages, the record's own sentences on them are added as a closing paragraph.
 */
export function completeAnswer(text: string, s: Pick<S, 'focus' | 'index'>, evidence: BillEvidence | null): string {
  if (!s.focus.influence || !s.index || !evidence?.influence) return text;
  const ids = [...s.index.ids.lobbying, ...s.index.ids.finance];
  if (ids.length === 0 || ids.some((n) => text.includes(`[${n}]`))) return text;
  const money = recordBillAnswer(evidence, s.index, { influence: true, versions: false, status: false, content: false }).trim();
  return money ? `${text.trim()}\n\n${money}` : text;
}
