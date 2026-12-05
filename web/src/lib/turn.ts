// Folds the server's event stream for one question into what the page shows.
import type { AskContext, AskEvent, BillSummary, Citation, Passage, StepId } from '../../../shared/types.ts';

export interface StepState {
  id: StepId;
  label: string;
  state: 'start' | 'done';
  detail?: string;
}

export interface TurnState {
  question: string;
  context: AskContext;
  steps: StepState[];
  bill: BillSummary | null;
  bills: (BillSummary & { why: string })[];
  passages: Passage[];
  sentences: { text: string; para?: boolean }[];
  answer: { text: string; citations: Citation[]; mode: 'model' | 'record' | 'declined'; note?: string } | null;
  offer: string[];
  error: { code: string; message: string } | null;
  done: { billId?: string } | null;
  recorded: boolean;
}

export function newTurn(question: string, context: AskContext, recorded = false): TurnState {
  return {
    question,
    context,
    steps: [],
    bill: null,
    bills: [],
    passages: [],
    sentences: [],
    answer: null,
    offer: [],
    error: null,
    done: null,
    recorded,
  };
}

export function applyEvent(t: TurnState, e: AskEvent): TurnState {
  switch (e.type) {
    case 'step': {
      const others = t.steps.filter((s) => s.id !== e.id);
      const prev = t.steps.find((s) => s.id === e.id);
      const next: StepState = { id: e.id, label: e.label, state: e.state, detail: e.detail ?? prev?.detail };
      return { ...t, steps: prev ? t.steps.map((s) => (s.id === e.id ? next : s)) : [...others, next] };
    }
    case 'bill':
      return { ...t, bill: e.bill };
    case 'bills':
      return { ...t, bills: e.bills };
    case 'passages':
      return { ...t, passages: e.passages };
    case 'sentence':
      return { ...t, sentences: [...t.sentences, { text: e.text, para: e.para }] };
    case 'answer':
      return { ...t, answer: { text: e.text, citations: e.citations, mode: e.mode, note: e.note } };
    case 'offer':
      return { ...t, offer: e.options };
    case 'error':
      return { ...t, error: { code: e.code, message: e.message }, done: t.done ?? {} };
    case 'done':
      return { ...t, done: { billId: e.billId } };
    default:
      return t;
  }
}

export function replay(question: string, context: AskContext, events: AskEvent[]): TurnState {
  return events.reduce(applyEvent, newTurn(question, context, true));
}

/** The text shown so far: the verified answer when it has arrived, else the sentences streamed. */
export function shownText(t: TurnState): string {
  if (t.answer) return t.answer.text;
  return t.sentences.map((s, i) => (i === 0 ? s.text : s.para ? `\n\n${s.text}` : ` ${s.text}`)).join('');
}
