import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { StatusReport } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { AskField } from '../components/AskField.tsx';
import { RouteMap, type Stop } from '../components/RouteMap.tsx';
import { FEATURED } from '../lib/featured.ts';
import { longDate, ordinal } from '../lib/format.ts';
import { clearRecent, readRecent, type RecentBill } from '../lib/recent.ts';

interface HeroRoute {
  billId: string;
  citation: string;
  title: string;
  law: string | null;
  route: (Stop & { date: string | null })[];
}

const SOURCES = [
  ['GovInfo', 'Every bill’s status file and every published text, from the Government Publishing Office. PoliScope compares the texts section by section.'],
  ['Congress.gov', 'Bill pages, action histories and cosponsor lists that answers link to, and the latest action on bills in the current Congress.'],
  ['Senate lobbying disclosures', 'Quarterly LD-2 reports at lda.gov whose issue descriptions name the bill.'],
  ['Federal Election Commission', 'Campaign receipts of each sponsor and cosponsor in the bill’s election cycle.'],
] as const;

export function Home() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<StatusReport | null>(null);
  const [hero, setHero] = useState<HeroRoute | null>(null);
  const [recent, setRecent] = useState<RecentBill[]>(() => readRecent());

  useEffect(() => {
    const c = new AbortController();
    api.status(c.signal).then(setStatus, () => setStatus(null));
    fetch('/featured/route-117-hr-5376.json', { signal: c.signal })
      .then((r) => (r.ok ? (r.json() as Promise<HeroRoute>) : null))
      .then(setHero, () => setHero(null));
    return () => c.abort();
  }, []);

  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <p className="kicker">Built in Boston, at HackHarvard</p>
          <h1>Follow any federal bill from introduction to law.</h1>
          <p>
            PoliScope draws a bill’s route through Congress, shows what changed at each stop and who lobbied on it, and
            answers questions with a link to the record behind every sentence.
          </p>
        </div>
        <AskField
          label="Ask about a bill"
          hint="A number, a name or a topic all work."
          placeholder="What did the Senate change in the Inflation Reduction Act?"
          busy={false}
          onAsk={(q) => navigate(`/ask?q=${encodeURIComponent(q)}`)}
        />
      </section>

      {recent.length > 0 && (
        <section className="recent" aria-labelledby="recent-title">
          <div className="recent-head">
            <h2 id="recent-title">Pick up where you left off</h2>
            <button
              type="button"
              className="chip"
              onClick={() => {
                clearRecent();
                setRecent([]);
              }}
            >
              Clear this list
            </button>
          </div>
          <ul>
            {recent.map((b) => (
              <li key={b.id}>
                <Link to={`/bill/${b.id}`} className="recent-card">
                  <span className="cit">
                    {b.citation} · {ordinal(b.congress)} Congress
                  </span>
                  <span className="title">{b.title}</span>
                  <span className="meta">{b.status}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="section-sub">Kept only in this browser.</p>
        </section>
      )}

      <section className="route hero-route" aria-labelledby="hero-route-title">
        <div className="route-head">
          <h2 id="hero-route-title">
            {hero ? `${hero.title}: its route through Congress` : 'How a bill travels through Congress'}
          </h2>
          <p>
            {hero
              ? `${hero.citation} took ${hero.route.length} stops to become Public Law ${hero.law}. Select a stop to open it.`
              : 'Each bill page draws its own route, with every published text as a stop.'}
          </p>
        </div>
        {hero ? (
          <RouteMap
            stops={hero.route}
            current={hero.route.at(-1)?.id}
            hrefOf={(id) => `/bill/${hero.billId}?stop=${id}`}
            label={`Route of ${hero.citation} through Congress; each stop opens the bill at that stage`}
          />
        ) : (
          <div className="skeleton" aria-hidden="true">
            <span />
            <span />
          </div>
        )}
        {hero && (
          <p className="route-foot">
            Introduced {longDate(hero.route[0]?.date)} · signed {longDate(hero.route.at(-1)?.date)} ·{' '}
            <Link to={`/bill/${hero.billId}/changes`}>Read what the Senate rewrote</Link>
          </p>
        )}
      </section>

      <section className="board" aria-labelledby="board-title">
        <h2 id="board-title">Three journeys to start with</h2>
        <p>These were recorded earlier, so they open at once.</p>
        <div className="board-table" role="table" aria-label="Recorded journeys">
          <div className="board-head" role="row">
            <span role="columnheader">Line</span>
            <span role="columnheader">Journey</span>
            <span role="columnheader">Bill</span>
          </div>
          {FEATURED.map((f) => (
            <Link key={f.slug} to={`/example/${f.slug}`} className="board-row" role="row">
              <span role="cell">
                <span className={`line-badge b-${f.line}`} aria-hidden="true">
                  {f.badge}
                </span>
              </span>
              <span role="cell">
                <span className="q">{f.question}</span>
                <span className="shows">{f.shows}</span>
              </span>
              <span role="cell" className="go">
                {f.bill} →
              </span>
            </Link>
          ))}
        </div>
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
