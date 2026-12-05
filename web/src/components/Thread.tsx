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
}

/** A conversation held in the page only: history goes to the server with each question and is kept nowhere. */
export function Thread({ initialTurns = [], start, billId, billCitation }: ThreadProps) {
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
      requestAnimationFrame(() => lastRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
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

  useEffect(() => () => abort.current?.abort(), []);

  const subject = billCitation ?? [...turns].reverse().find((t) => t.bill)?.bill?.citation;

  return (
    <div className="thread">
      {turns.map((t, i) => (
        <div key={i} ref={i === turns.length - 1 ? lastRef : undefined}>
          <Turn turn={t} index={i} onAsk={(q, b) => void run(q, b)} busy={busy} />
        </div>
      ))}
      <div className="followup">
        <AskField
          no={String(turns.length + 1).padStart(2, '0')}
          label={turns.length === 0 ? (subject ? `Ask about ${subject}` : 'Your question') : 'Follow-up question'}
          hint={subject ? `Questions stay about ${subject} unless you name another bill.` : undefined}
          placeholder={subject ? 'Has it passed either chamber?' : 'Which bills in this Congress deal with insulin prices?'}
          busy={busy}
          onAsk={(q) => void run(q)}
        />
      </div>
    </div>
  );
}
