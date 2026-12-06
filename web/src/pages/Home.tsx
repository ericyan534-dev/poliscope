import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { StatusReport } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { AskField } from '../components/AskField.tsx';
import { type Stop } from '../components/RouteMap.tsx';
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
  ['Congress.gov', 'Bill pages, action histories, committee reports and cosponsor lists that answers link to, and the latest action on bills in the current Congress.'],
  ['House Clerk and Senate roll calls', 'How each member voted on a bill’s passage, read from each chamber’s own vote record, and every member’s passage votes since 2003 as compiled by Voteview.'],
  ['Senate lobbying disclosures', 'LD-2 activity reports at lda.gov since 1999, and the LD-203 contribution reports lobbyists file twice a year.'],
  ['Federal Election Commission', 'Campaign receipts of every member since 2014, and the PACs and committees that gave to each campaign.'],
  ['Federal Register', 'Rules and notices agencies published that cite a bill’s public law.'],
  ['Congressional Budget Office', 'Cost estimates for bills, as listed in each bill’s status file.'],
  ['congress-legislators', 'Members’ terms, ids and current committee seats, kept by the unitedstates project.'],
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

  const edition = document.documentElement.dataset.edition;
  const firstExample = FEATURED[0];
  const title = ({
    foundry: 'Read a bill.', parallel: 'From bill to law.', atlas: 'Trace the public record.',
    studio: 'Inside a bill.', letter: 'Which bill are you following?',
  } as Record<string, string>)[edition || ''];
  const question = <section className="hero question-entry">
        <div>
          <h1>{title || <>What happened<br />to the bill?</>}</h1>
          <p>Trace a federal bill through Congress. Read the text, compare versions and see who voted for it.</p>
        </div>
        <AskField
          label="Bill number, name or question"
          placeholder="What changed in H.R. 5376?"
          busy={false}
          // The question travels in page state, never in the address, so no page-view count can carry it.
          onAsk={(q) => navigate('/ask', { state: { q } })}
        />
      </section>;

  return (
    <div className="wrap bill-opening">
      {question}
      {edition === 'studio' && firstExample && <aside className="recorded-first">
        <Link to={`/example/${firstExample.slug}`}>{firstExample.question} →</Link>
      </aside>}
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

      {hero && <section className="sample-bill" aria-labelledby="hero-route-title">
        <div>
          <p className="cit">{hero.citation} · 117th Congress</p>
          <h2 id="hero-route-title"><Link to={`/bill/${hero.billId}`}>{hero.title}</Link></h2>
          <p>Enacted as Public Law {hero.law}.</p>
          <a href="https://www.congress.gov/bill/117th-congress/house-bill/5376">Read the official record ↗</a>
        </div>
        <ol className="sample-route" aria-label="Selected actions">
          {hero.route.filter((stop) => ['introduced', 'passed-other', 'law'].includes(stop.id)).map((stop) => (
            <li key={stop.id}><Link to={`/bill/${hero.billId}?stop=${stop.id}`}>
              <strong>{stop.label}</strong><time dateTime={stop.date ?? undefined}>{longDate(stop.date)}</time>
            </Link></li>
          ))}
        </ol>
      </section>}

      <details className="source-drawer"><summary>Explore recorded questions</summary>
        <p>These examples open with their sources and recorded answers.</p>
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
      </details>
      <details className="source-drawer"><summary>Data coverage and sources</summary>
      {status && (
        <dl className="facts-strip" aria-label="What PoliScope covers">
          <div>
            <dt>
              Bills and resolutions, {ordinal(Math.min(...status.corpus.congresses))} to {ordinal(Math.max(...status.corpus.congresses))} Congress
            </dt>
            <dd>{status.corpus.bills.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>Members who served since 2003</dt>
            <dd>{status.corpus.members.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>Lobbying reports searchable from</dt>
            <dd>1999</dd>
          </div>
          <div>
            <dt>Election cycles of campaign money</dt>
            <dd>
              {status.corpus.fecCycles.length > 0
                ? `${Math.min(...status.corpus.fecCycles)}–${Math.max(...status.corpus.fecCycles)}`
                : 'None'}
            </dd>
          </div>
        </dl>
      )}

      <section aria-labelledby="sources-title" style={{ marginTop: 40 }}>
        <h2 id="sources-title" className="section-title">
          Where the answers come from
        </h2>
        <p className="section-sub">
          Eight public sources. <Link to="/about">How answers are checked</Link>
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
      </details>
    </div>
  );
}
