import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BillSummary } from '../../../shared/types.ts';
import { billLine, longDate, memberLine } from '../lib/format.ts';
import { shownText, type TurnState } from '../lib/turn.ts';
import { Answer } from './Answer.tsx';
import { Schedule } from './Schedule.tsx';
import { Steps } from './Steps.tsx';

interface TurnProps {
  turn: TurnState;
  index: number;
  pageHeading?: boolean;
  onAsk: (question: string, billId?: string) => void;
  busy: boolean;
  /** Questions already asked in this thread, so offers skip them. */
  asked: string[];
  /** True for the first replayed turn only. */
  firstRecorded: boolean;
}

const ERROR_TITLES: Record<string, string> = {
  rate_limited: 'You have reached the question limit for now.',
  budget: 'Today’s demo budget is used up.',
  off: 'PoliScope is paused.',
  bad_input: 'That question could not be read.',
  upstream: 'A source did not answer.',
  internal: 'The answer could not be loaded.',
};

/** The line colour a bill's card carries: where its route has reached. */
export function lineOf(b: Pick<BillSummary, 'status' | 'type'>): 'house' | 'senate' | 'pres' {
  if (b.status === 'Became law' || b.status === 'Vetoed' || b.status === 'Passed both chambers') return 'pres';
  const origin = b.type.startsWith('h') ? 'house' : 'senate';
  if (b.status === 'Introduced') return origin;
  return b.status === 'Passed House' ? 'senate' : 'house';
}

function BillCard({ bill, why }: { bill: BillSummary; why?: string }) {
  return (
    <Link className="bill-card" to={`/bill/${bill.id}`}>
      <span className={`bullet c-${lineOf(bill)}`} aria-hidden="true" />
      <span className="cit">{billLine(bill)}</span>
      <span className="title">{bill.title}</span>
      <span className="meta">
        <span className="nowrap">{memberLine(bill.sponsor)}</span> · {bill.status}
        {bill.latestAction ? ` · latest action ${longDate(bill.latestAction.date)}` : ''}
        {why ? ` · ${why}` : ''}
      </span>
      <span className="go">See its route, texts and money →</span>
    </Link>
  );
}

export function Turn({ turn, index, onAsk, busy, asked, firstRecorded, pageHeading }: TurnProps) {
  const Heading = pageHeading ? 'h1' : 'h2';
  const [hot, setHot] = useState<number | null>(null);
  const byN = useMemo(() => new Map(turn.passages.map((p) => [p.n, p])), [turn.passages]);
  const text = shownText(turn);
  const running = !turn.done;
  const cited = turn.answer
    ? turn.answer.citations.map((c) => c.n)
    : Array.from(new Set(Array.from(text.matchAll(/\[(\d+)\]/g), (m) => Number(m[1]))));
  const offers = turn.offer.filter((o) => !asked.some((q) => q.toLowerCase() === o.toLowerCase()));

  return (
    <article className="turn" aria-labelledby={`q${index}`}>
      <div className="turn-main">
        <p className="turn-kicker">
          <span>Question {index + 1}</span>
          {firstRecorded && <span>· This example was recorded earlier; your own questions run live.</span>}
        </p>
        <Heading className="asked" id={`q${index}`}>
          {turn.question}
        </Heading>

        {turn.steps.length > 0 && <Steps steps={turn.steps} open={running} />}

        {turn.bill && <BillCard bill={turn.bill} />}

        {turn.bills.length > 0 && (
          <p className="section-sub">The closest matches come first. Open a bill to see its route, how its text changed and who lobbied on it.</p>
        )}
        {turn.bills.length > 0 && (
          <ul className="hits" aria-label="Bills found, the closest match first">
            {turn.bills.map((b) => (
              <li key={b.id}>
                <BillCard bill={b} why={b.why} />
              </li>
            ))}
          </ul>
        )}

        {turn.error && (
          <div className="error" role="alert">
            <span className="bullet fill c-pres" aria-hidden="true" />
            <span>
              <strong>{ERROR_TITLES[turn.error.code] ?? ERROR_TITLES.internal}</strong>
              {turn.error.code !== 'internal' && turn.error.message}
              <span className="answer-recovery">
                {['internal', 'upstream'].includes(turn.error.code) && <button type="button" className="chip" disabled={busy} onClick={() => onAsk(turn.question, turn.context.billId)}>Try this question again</button>}
                <Link to="/example/inflation-reduction-act">Read a recorded answer with sources</Link>
              </span>
            </span>
          </div>
        )}

        {turn.answer?.note && (
          <p className="note">
            <span className="bullet fill c-lobby" aria-hidden="true" />
            <span>{turn.answer.note}</span>
          </p>
        )}

        {text ? (
          <>
            <div className="answer-head">
              <h3>Answer</h3>
              <span>
                {turn.answer?.mode === 'model'
                  ? 'Written from the cited record; the server checked every citation.'
                  : turn.answer?.mode === 'record'
                    ? 'Assembled directly from the record.'
                    : turn.answer?.mode === 'declined'
                      ? 'A request for advice, answered with the record instead.'
                      : 'Each sentence appears once its citations are checked.'}
              </span>
            </div>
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

        {turn.done && turn.bill && !turn.error && (
          <nav className="next-steps" aria-label={`More about ${turn.bill.citation}`}>
            <Link className="chip" to={`/bill/${turn.bill.id}`}>
              See its route through Congress
            </Link>
            <Link className="chip" to={`/bill/${turn.bill.id}/changes`}>
              Compare its texts
            </Link>
            <Link className="chip" to={`/bill/${turn.bill.id}/money`}>
              Follow the money
            </Link>
          </nav>
        )}

        {offers.length > 0 && (
          <div className="offer">
            {offers.map((o) => (
              <button key={o} className="chip" type="button" disabled={busy} onClick={() => onAsk(o, turn.done?.billId)}>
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
