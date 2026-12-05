import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { StatusReport } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { AskField } from '../components/AskField.tsx';
import { RouteMap, type Stop } from '../components/RouteMap.tsx';
import { FEATURED } from '../lib/featured.ts';
import { ordinal } from '../lib/format.ts';

const HOW_A_BILL_TRAVELS: Stop[] = [
  { id: 'introduced', label: 'Introduced', line: 'house', reached: true },
  { id: 'committee', label: 'Committee', line: 'house', reached: true },
  { id: 'passed-origin', label: 'House vote', line: 'house', reached: true },
  { id: 'other', label: 'Committee', line: 'senate', reached: true },
  { id: 'passed-other', label: 'Senate vote', line: 'senate', reached: true },
  { id: 'president', label: 'Signed', line: 'president', reached: true },
];

const SOURCES = [
  ['GovInfo', 'Every bill’s status file and every published text, from the Government Publishing Office. PoliScope compares the texts section by section.'],
  ['Congress.gov', 'Bill pages, action histories and cosponsor lists that answers link to, and the latest action on bills in the current Congress.'],
  ['Senate lobbying disclosures', 'Quarterly LD-2 reports at lda.gov whose issue descriptions name the bill.'],
  ['Federal Election Commission', 'Campaign receipts of each sponsor and cosponsor in the bill’s election cycle.'],
] as const;

export function Home() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<StatusReport | null>(null);

  useEffect(() => {
    const c = new AbortController();
    api.status(c.signal).then(setStatus, () => setStatus(null));
    return () => c.abort();
  }, []);

  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <h1>Follow any federal bill from introduction to law.</h1>
          <p>
            Ask about a bill by number, name or topic. PoliScope traces its route through Congress, what changed at
            each stop, who lobbied on it and who funds its sponsors, and every sentence of its answer links to the
            government record.
          </p>
          <AskField
            label="Where do you want to start?"
            hint="A bill number, a bill’s name or a topic all work."
            placeholder="What did the Senate change in the Inflation Reduction Act?"
            busy={false}
            onAsk={(q) => navigate(`/ask?q=${encodeURIComponent(q)}`)}
          />
        </div>
        <aside className="system" aria-labelledby="system-title">
          <h2 id="system-title">How a bill travels</h2>
          <p>Each bill page draws its own route on this map, with every published text as a stop.</p>
          <RouteMap stops={HOW_A_BILL_TRAVELS} current="president" label="The stages a bill passes through" plain />
        </aside>
      </section>

      <section className="board" aria-labelledby="board-title">
        <h2 id="board-title">Three journeys to start with</h2>
        <p>These were recorded earlier, so they open at once.</p>
        <ol>
          {FEATURED.map((f) => (
            <li key={f.slug}>
              <Link to={`/example/${f.slug}`}>
                <span className="line-badge" style={{ background: `var(--${f.line})` }} aria-hidden="true">
                  {f.badge}
                </span>
                <span>
                  <span className="q">{f.question}</span>
                  <span className="shows">{f.shows}</span>
                </span>
                <span className="go">{f.bill} →</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {status && (
        <dl className="facts-strip" aria-label="What the index holds">
          {status.corpus.byCongress.map((c) => (
            <div key={c.congress}>
              <dt>{ordinal(c.congress)} Congress</dt>
              <dd>{c.bills.toLocaleString('en-US')}</dd>
            </div>
          ))}
          <div>
            <dt>Bills and resolutions indexed</dt>
            <dd>{status.corpus.bills.toLocaleString('en-US')}</dd>
          </div>
        </dl>
      )}

      <section aria-labelledby="sources-title" style={{ marginTop: 40 }}>
        <h2 id="sources-title" className="section-title">
          Where the answers come from
        </h2>
        <p className="section-sub">
          Four public sources. <Link to="/about">How answers are checked</Link>
        </p>
        <ul className="sources-list">
          {SOURCES.map(([name, what]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span>{what}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
