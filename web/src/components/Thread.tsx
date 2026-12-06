import { useCallback, useEffect, useRef, useState } from 'react';
import type { AskContext } from '../../../shared/types.ts';
import { ask } from '../api.ts';
import { applyEvent, newTurn, shownText, type TurnState } from '../lib/turn.ts';
import { AskField } from './AskField.tsx';
import { Turn } from './Turn.tsx';

interface ThreadProps {
  initialTurns?: TurnState[];
  /** A question to ask as soon as the thread opens (from the URL). */
  start?: string;
  /** Keeps every question about one bill (the bill page). */
  billId?: string;
  billCitation?: string;
  /** The bill's status, so the suggested question fits where the bill is. */
  billStatus?: string;
}

/** A conversation held in the page only: history goes to the server with each question and is kept nowhere. */
export function Thread({ initialTurns = [], start, billId, billCitation, billStatus }: ThreadProps) {
  const [turns, setTurns] = useState<TurnState[]>(initialTurns);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const started = useRef(false);
  const lastRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef(turns);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  const run = useCallback(
    async (question: string, explicitBill?: string) => {
      const prior = turnsRef.current;
      const lastBill = [...prior].reverse().find((t) => t.done?.billId)?.done?.billId;
      const context: AskContext = {
        billId: explicitBill ?? billId ?? lastBill,
        history: prior
          .filter((t) => t.answer)
          .slice(-3)
          .map((t) => ({ q: t.question.slice(0, 600), a: shownText(t).replace(/\[\d+\]/g, '').slice(0, 1200) })),
      };
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setBusy(true);
      const index = prior.length;
      setTurns((ts) => [...ts, newTurn(question, context)]);
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => lastRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }));
      for await (const e of ask(question, context, controller.signal)) {
        setTurns((ts) => ts.map((t, i) => (i === index ? applyEvent(t, e) : t)));
      }
      setTurns((ts) => ts.map((t, i) => (i === index && !t.done ? { ...t, done: {} } : t)));
      setBusy(false);
    },
    [billId],
  );


  useEffect(() => {
    if (start && !started.current) {
      started.current = true;
      void run(start);
    }
  }, [start, run]);

  const subject = billCitation ?? [...turns].reverse().find((t) => t.bill)?.bill?.citation;

  return (
    <div className="thread">
      {turns.map((t, i) => (
        <div key={i} ref={i === turns.length - 1 ? lastRef : undefined}>
          <Turn
            turn={t}
            index={i}
            onAsk={(q, b) => void run(q, b)}
            busy={busy}
            asked={turns.map((x) => x.question)}
            firstRecorded={t.recorded && i === 0}
            pageHeading={i === 0 && !billId && Boolean(start || initialTurns.length)}
          />
        </div>
      ))}
      <div className="followup">
        <AskField
          label={turns.length === 0 ? (subject ? `Ask about ${subject}` : 'Your question') : 'Ask a follow-up'}
          hint={subject ? `Questions stay about ${subject} unless you name another bill.` : undefined}
          placeholder={suggestion(subject, turns.map((t) => t.question), billStatus)}
          busy={busy}
          onAsk={(q) => void run(q)}
        />
      </div>
    </div>
  );
}

/** The first question worth asking depends on where the bill stands. */
function firstQuestion(status: string | undefined): string {
  if (!status) return 'Has it passed either chamber?';
  if (/law/i.test(status)) return 'What changed between the House and Senate versions?';
  if (/veto/i.test(status)) return 'How did each chamber vote, and was there a vote to override the veto?';
  if (/passed (both|house|senate)|resolving|president/i.test(status)) return 'How did each chamber vote on it?';
  return 'Has a committee acted on it yet?';
}

/** A follow-up suggestion the visitor has not already asked. */
export function suggestion(subject: string | undefined, asked: string[], status?: string): string {
  if (!subject) return 'Which bills in this Congress deal with insulin prices?';
  const done = new Set(asked.map((q) => q.toLowerCase()));
  const list = [firstQuestion(status), 'Who lobbied on it?', 'What changed between its versions?', 'Who are its cosponsors?'];
  return list.find((s) => !done.has(s.toLowerCase())) ?? 'Ask another question about this bill';
}
