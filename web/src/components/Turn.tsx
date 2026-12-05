import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { billLine, longDate, memberLine } from '../lib/format.ts';
import { shownText, type TurnState } from '../lib/turn.ts';
import { Answer } from './Answer.tsx';
import { Schedule } from './Schedule.tsx';
import { Steps } from './Steps.tsx';

interface TurnProps {
  turn: TurnState;
  index: number;
  onAsk: (question: string, billId?: string) => void;
  busy: boolean;
}

const ERROR_TITLES: Record<string, string> = {
  rate_limited: 'Question limit reached',
  budget: 'Today’s demo budget is used up',
  off: 'PoliScope is paused',
  bad_input: 'That question could not be read',
  upstream: 'A source did not answer',
  internal: 'Something went wrong',
};

export function Turn({ turn, index, onAsk, busy }: TurnProps) {
  const [hot, setHot] = useState<number | null>(null);
  const byN = useMemo(() => new Map(turn.passages.map((p) => [p.n, p])), [turn.passages]);
  const text = shownText(turn);
  const running = !turn.done;
  const cited = turn.answer
    ? turn.answer.citations.map((c) => c.n)
    : Array.from(new Set(Array.from(text.matchAll(/\[(\d+)\]/g), (m) => Number(m[1]))));

  return (
    <article className="turn" aria-labelledby={`q${index}`}>
      <div className="turn-main">
        <p className="label">
          <span className="no">{String(index + 1).padStart(2, '0')}</span>
          <span>Question</span>
          {turn.recorded && <span className="hint">Recorded example; follow-ups run live</span>}
        </p>
        <h2 className="asked" id={`q${index}`}>
          {turn.question}
        </h2>

        {turn.steps.length > 0 && <Steps steps={turn.steps} open={running} />}

        {turn.bill && (
          <div className="bill-entry">
            <span className="cit">{billLine(turn.bill)}</span>
            <span className="title">{turn.bill.title}</span>
            <span className="meta">
              {memberLine(turn.bill.sponsor)} · {turn.bill.status}
              {turn.bill.latestAction ? ` · latest action ${longDate(turn.bill.latestAction.date)}` : ''}
            </span>
            <Link className="go" to={`/bill/${turn.bill.id}`}>
              Open the bill’s record
            </Link>
          </div>
        )}

        {turn.bills.length > 0 && (
          <div className="hits">
            <p className="label">
              <span className="no">A</span>
              <span>Bills found, closest first</span>
            </p>
            <ul className="schedule">
              {turn.bills.map((b, i) => (
                <li key={b.id}>
                  <Link className="row-link" to={`/bill/${b.id}`}>
                    <span className="row-no">{i + 1}</span>
                    <span className="row-main">
                      <span className="row-title">
                        <span className="typed">{b.citation}</span> {b.title}
                      </span>
                      <span className="row-sub">
                        {memberLine(b.sponsor)} · {b.status} · {b.congress}th Congress
                      </span>
                      <span className="why">{b.why}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {turn.error && (
          <div className="error" role="alert">
            <strong>{ERROR_TITLES[turn.error.code] ?? ERROR_TITLES.internal}</strong>
            {turn.error.message}
          </div>
        )}

        {turn.answer?.note && (
          <p className="note">
            <strong>Note.</strong> {turn.answer.note}
          </p>
        )}

        {text ? (
          <>
            <p className="label">
              <span className="no">B</span>
              <span>Answer</span>
              <span className="hint">
                {turn.answer?.mode === 'model'
                  ? 'Written by Gemini from the passages, each citation checked by the server'
                  : turn.answer?.mode === 'record'
                    ? 'Assembled directly from the record'
                    : turn.answer?.mode === 'declined'
                      ? 'A request for advice, answered with the record instead'
                      : 'Arriving'}
              </span>
            </p>
            <Answer text={text} passages={byN} hot={hot} onHot={setHot} streaming={running} />
          </>
        ) : (
          running &&
          !turn.error && (
            <div className="skeleton" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          )
        )}

        {turn.offer.length > 0 && (
          <div className="offer">
            {turn.offer.map((o) => (
              <button key={o} className="btn-quiet" type="button" disabled={busy} onClick={() => onAsk(o, turn.done?.billId)}>
                {o}
              </button>
            ))}
          </div>
        )}
      </div>
      <aside className="turn-aside">
        {turn.passages.length > 0 && <Schedule cited={cited} passages={turn.passages} hot={hot} onHot={setHot} />}
      </aside>
    </article>
  );
}
