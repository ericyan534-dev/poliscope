import { useEffect, useMemo, useRef, useState } from 'react';
import { Failure, Loading, useLoad } from '../components/Load.tsx';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { BillDetail, ChangedSection, InfluenceReport, SectionDiff, VersionChange } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { MoneyFlow } from '../components/MoneyFlow.tsx';
import { VotesList } from '../components/Votes.tsx';
import { isSaved, saveBill, touchSaved, unsaveBill } from '../lib/saved.ts';
import { LINE_NAME, RouteMap } from '../components/RouteMap.tsx';
import { Thread } from '../components/Thread.tsx';
import { longDate, lowerFirst, memberLine, money, ordinal, plainVersion, num } from '../lib/format.ts';
import { currentStation, routeOf, type Station } from '../lib/route.ts';
import { rememberBill } from '../lib/recent.ts';

const EXPLAIN: Record<Station['id'], string> = {
  introduced: 'A member files the bill and it receives its number. Most bills go no further than this stop.',
  committee: 'A committee studies the bill and may hold hearings, rewrite it and vote to report it to the full chamber.',
  'passed-origin': 'The full chamber debated and voted to pass the bill; its text at this stop is the engrossed version.',
  'other-chamber': 'The other chamber received the bill and sent it to committee or placed it on its calendar.',
  'passed-other': 'The other chamber passed the bill, often with its own amendment that rewrites some or all of it.',
  resolving: 'Both chambers must pass the same text, by agreeing to the other’s amendment or through a conference.',
  president: 'The enrolled bill, identical in both chambers, goes to the President to sign or veto.',
  law: 'Signed bills become public law and receive a law number; a veto returns the bill to Congress.',
};

export function BillPage() {
  const [search] = useSearchParams();
  const { id = '', tab = 'record' } = useParams();
  const bill = useLoad((s) => api.bill(id, s), [id]);
  const loaded = bill.state === 'ok' ? bill.data : null;
  useEffect(() => {
    if (loaded) {
      rememberBill({ id: loaded.id, citation: loaded.citation, congress: loaded.congress, title: loaded.title, status: loaded.status });
      touchSaved(loaded);
    }
  }, [loaded]);

  // A link to a tab opens on that tab, not on the route map above it; the reader can scroll up to the route.
  const scrolledFor = useRef('');
  useEffect(() => {
    if (!loaded || tab === 'record' || window.location.hash || scrolledFor.current === `${loaded.id}/${tab}`) return;
    scrolledFor.current = `${loaded.id}/${tab}`;
    document.querySelector('.tabs')?.scrollIntoView({ block: 'start' });
  }, [loaded, tab]);

  if (bill.state === 'loading') return <BriefHead id={id} />;
  if (bill.state === 'error') {
    return (
      <div className="wrap empty">
        <Failure message={bill.message} onRetry={bill.retry} />
        <Link to="/">Back to the question box</Link>
      </div>
    );
  }
  const b = bill.data;
  return (
    <div className="wrap">
      <header className="bill-head">
        <p className="cit">
          {b.citation} · {ordinal(b.congress)} Congress
        </p>
        <h1>{b.title}</h1>
        <p className="bill-outcome"><strong>{b.status}</strong>{b.latestAction && <> · {longDate(b.latestAction.date)}</>}</p>
        <div className="bill-actions"><SaveButton bill={b} /><a href={b.url}>Read on Congress.gov ↗</a></div>
        <details className="bill-citation"><summary>Sponsor and citation</summary>
        <p className="bluebook">
          {b.citation}, {ordinal(b.congress)} Cong. ({b.introduced.slice(0, 4)}){b.law ? `, enacted as Pub. L. No. ${b.law}` : ''}.
        </p>
        <ul className="bill-meta">
          <li>
            Sponsor{' '}
            {b.sponsor ? (
              <Link to={`/member/${b.sponsor.bioguideId}`} className="nowrap strong-link">
                {memberLine(b.sponsor)}
              </Link>
            ) : (
              <strong>{memberLine(b.sponsor)}</strong>
            )}
          </li>
          <li>
            Cosponsors <strong>{b.cosponsorCount}</strong>
          </li>
        </ul>
        </details>
      </header>
      <details className="bill-route-drawer" key={b.id + (search.get('stop') ?? '')} open={search.has('stop') || undefined}>
        <summary>Trace the bill’s route through Congress</summary>
        <Route bill={b} />
      </details>
      <nav className="tabs" aria-label="Bill record">
        <NavLink to={`/bill/${b.id}`} end>
          <span className="wide-only">The record</span>
          <span className="narrow-only">Record</span>
        </NavLink>
        <NavLink to={`/bill/${b.id}/votes`}>Votes</NavLink>
        <NavLink to={`/bill/${b.id}/changes`}>
          <span className="wide-only">What changed</span>
          <span className="narrow-only">Changes</span>
          <span className="sr-only"> between versions</span>
        </NavLink>
        <NavLink to={`/bill/${b.id}/money`}>
          <span className="wide-only">Lobbying and money</span>
          <span className="narrow-only">Money</span>
        </NavLink>
      </nav>
      <div className="tab-body">
        {tab === 'changes' ? (
          <Changes bill={b} />
        ) : tab === 'money' ? (
          <Money bill={b} />
        ) : tab === 'votes' ? (
          <Votes bill={b} />
        ) : (
          <Record bill={b} />
        )}
      </div>
      <Thread key={b.id} billId={b.id} billCitation={b.citation} billStatus={b.status} />
    </div>
  );
}

/** While the full record loads from GovInfo, the bill's heading and status show at once from PoliScope's index. */
function BriefHead({ id }: { id: string }) {
  const b = useLoad((s) => api.brief(id, s), [id]);
  return (
    <div className="wrap">
      {/* The heading's space is held before the brief arrives, so the loader below it never moves. */}
      <div className="head-slot">
      {b.state === 'ok' && (
        <header className="bill-head">
          <p className="cit">
            {b.data.citation} · {ordinal(b.data.congress)} Congress
          </p>
          <h1>{b.data.title}</h1>
          <p className="bluebook">
            {b.data.citation}, {ordinal(b.data.congress)} Cong. ({b.data.introduced.slice(0, 4)})
            {b.data.law ? `, enacted as Pub. L. No. ${b.data.law}` : ''}.
          </p>
          <ul className="bill-meta">
            <li>
              Sponsor <strong className="nowrap">{memberLine(b.data.sponsor)}</strong>
            </li>
            <li>
              Status <strong>{b.data.status}</strong>
            </li>
            {b.data.latestAction && (
              <li>
                Latest action <strong>{longDate(b.data.latestAction.date)}</strong>
              </li>
            )}
          </ul>
        </header>
      )}
      </div>
      <div style={{ paddingTop: 8 }}>
        <Loading what="Reading the bill’s full record on GovInfo: its route, texts, votes and actions…" reserve={900} />
      </div>
    </div>
  );
}

function Route({ bill }: { bill: BillDetail }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const route = useMemo(() => routeOf(bill), [bill]);
  const here = currentStation(route);
  const asked = route.find((s) => s.id === params.get('stop'))?.id;
  const [selected, setSelected] = useState<Station['id']>(asked ?? here.id);
  const st = route.find((s) => s.id === selected) ?? here;
  const allTexts = route.flatMap((s) => s.versions);

  return (
    <section className="route" aria-labelledby="route-title">
      <div className="route-head">
        <h2 id="route-title">The bill’s route</h2>
        <p>
          Latest stop: <strong>{here.label}</strong>
          {here.date ? `, ${longDate(here.date)}` : ''}. Select a stop to see what happened there.
        </p>
      </div>
      <RouteMap
        stops={route.map((s) => ({
          id: s.id,
          label: s.label,
          line: s.line,
          reached: s.reached,
          date: s.date,
          texts: s.versions.map((v) => ({ code: v.code, label: v.label })),
        }))}
        selected={st.id}
        current={here.id}
        onSelect={(sid) => setSelected(sid as Station['id'])}
        label={`Route of ${bill.citation} through Congress`}
      />
      <div className="station-panel" aria-live="polite">
        <div>
          <h3 className="station-sign">
            <span className={`roundel r-${st.line}`} aria-hidden="true">
              {LINE_NAME[st.line][0]}
            </span>
            {st.label}
          </h3>
          <p className="explain">
            {st.reached
              ? EXPLAIN[st.id]
              : `This stop is still ahead of ${bill.citation}. ${EXPLAIN[st.id]}`}
          </p>
          {st.id === 'committee' && bill.committees.length > 0 && (
            <ul className="station-committees" aria-label="Committees that handled the bill">
              {bill.committees.slice(0, 6).map((c) => (
                <li key={c.code}>
                  <strong>
                    {c.chamber} {c.name.replace(/ Committee$/, '')}
                  </strong>
                  <span>
                    {c.activities
                      .slice(-2)
                      .map((a) => `${a.name.toLowerCase()} ${longDate(a.date)}`)
                      .join('; ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <StationEvidence bill={bill} st={st} />
          {st.id === 'law' && bill.law && st.reached && (
            <p className="explain">
              <Link to={`/bill/${bill.id}#rules`}>See the rules agencies have published under Pub. L. No. {bill.law}</Link>
            </p>
          )}
          {st.versions.length > 0 && (
            <div className="station-versions">
              {st.versions.map((v) => {
                const i = allTexts.findIndex((x) => x.code === v.code);
                const prev = allTexts[i - 1];
                return (
                  <span key={v.code} className="station-versions">
                    <a className="chip" href={v.url} target="_blank" rel="noreferrer">
                      Read the text {lowerFirst(plainVersion(v.code, v.label))}
                    </a>
                    {prev && (
                      <button
                        type="button"
                        className="chip"
                        onClick={() => navigate(`/bill/${bill.id}/changes?from=${prev.code}&to=${v.code}`)}
                      >
                        Compare with the text before it
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>
        <div>
          {st.actions.length > 0 ? (
            <ol className="station-actions" aria-label={`Actions at ${st.label}`}>
              {st.actions.slice(-6).map((a, i) => (
                <li key={i}>
                  <time dateTime={a.date}>{longDate(a.date)}</time>
                  <span>
                    {a.text}
                    {a.vote && (
                      <>
                        {' '}
                        <a href={a.vote.url} target="_blank" rel="noreferrer">
                          Roll call {a.vote.roll}
                        </a>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
          {st.actions.length > 6 && <p className="explain">The last six of {st.actions.length} actions at this stop.</p>}
        </div>
      </div>
    </section>
  );
}

const DECISIVE_VOTE = /Passed|concurred|agreed to|agree to|On passage|Conference report|override|suspend the rules and pass/i;

/** What backs this step of the route: its recorded votes, the committee's reports and its hearings and markups. */
function StationEvidence({ bill, st }: { bill: BillDetail; st: Station }) {
  const needsMeetings = st.id === 'committee';
  const m = useLoad((s) => (needsMeetings ? api.meetings(bill.id, s) : Promise.resolve(null)), [bill.id, String(needsMeetings)]);
  const seen = new Set<string>();
  const votes = st.actions.filter((a) => {
    if (!a.vote || !DECISIVE_VOTE.test(a.text) || /^Motion (to|by)|Cloture|to table|recommit/i.test(a.text)) return false;
    const k = `${a.vote.chamber}-${a.vote.roll}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const meetings = m.state === 'ok' && m.data ? m.data.meetings : [];
  const reports = st.id === 'committee' ? bill.reports : [];
  if (votes.length === 0 && meetings.length === 0 && reports.length === 0) return null;
  return (
    <div className="evidence">
      {votes.map((a) => (
        <Link key={`${a.vote!.chamber}-${a.vote!.roll}`} className="chip" to={`/bill/${bill.id}/votes#vote-${a.vote!.chamber}-${a.vote!.roll}`}>
          How each member voted on {a.vote!.chamber} roll call {a.vote!.roll}
        </Link>
      ))}
      {reports.length > 0 && (
        <p className="evidence-line">
          Committee {reports.length === 1 ? 'report' : 'reports'}:{' '}
          {reports.slice(0, 4).map((r, i) => (
            <span key={r.citation}>
              {i > 0 && ', '}
              <a href={r.url} target="_blank" rel="noreferrer">
                {r.citation.replace(',', ', ')}
              </a>
            </span>
          ))}
          {reports.length > 4 ? ` and ${reports.length - 4} more in the record` : ''}
        </p>
      )}
      {meetings.length > 0 && (
        <ul className="station-committees" aria-label="Hearings and markups that took up the bill">
          {meetings.slice(0, 5).map((x) => (
            <li key={x.eventId}>
              <a href={x.url} target="_blank" rel="noreferrer">
                {x.type ?? 'Meeting'}, {longDate(x.date)}
              </a>
              <span>
                {x.committees ? `${x.committees}. ` : ''}
                {x.title.length > 140 ? `${x.title.slice(0, 138)}…` : x.title}
              </span>
            </li>
          ))}
          {meetings.length > 5 && <li><span>{meetings.length - 5} more hearings and markups are listed in the record.</span></li>}
        </ul>
      )}
    </div>
  );
}

function Record({ bill: b }: { bill: BillDetail }) {
  const [all, setAll] = useState(false);
  const [fullSummary, setFullSummary] = useState(false);
  // The page's copy holds the summary's opening; the rest loads when the reader asks for it.
  const full = useLoad((s) => (fullSummary ? api.summary(b.id, s) : Promise.resolve(null)), [b.id, String(fullSummary)]);
  const fullText = full.state === 'ok' && full.data ? full.data.summary : null;
  const text = fullText ?? b.summary ?? '';
  const paras = text ? text.split('\n') : [];
  const total = b.summaryParagraphs ?? paras.length;
  const shownParas = fullSummary ? paras : paras.slice(0, 5);
  const actions = [...b.actions].reverse();
  const shown = all ? actions : actions.slice(0, 8);
  return (
    <>
    <div className="overview">
      <section className="panel">
        <h2>What the bill does</h2>
        <div className="law-text">
          {b.summary ? (
            shownParas.map((p, i) =>
              isHeading(p) ? (
                <p key={i} className="law-head">
                  {recordVoice(p)}
                </p>
              ) : (
                <p key={i}>{recordVoice(p)}</p>
              ),
            )
          ) : (
            <p>The Congressional Research Service has yet to publish a summary of this bill.</p>
          )}
        </div>
        {fullSummary && full.state === 'loading' && <p className="section-sub">Loading the full summary…</p>}
        {fullSummary && full.state === 'error' && <Failure message={full.message} onRetry={full.retry} />}
        {total > 5 && (
          <button className="chip show-all" type="button" aria-expanded={fullSummary} onClick={() => setFullSummary((v) => !v)}>
            {fullSummary ? 'Show the opening only' : `Read the full summary (${num(total)} paragraphs)`}
          </button>
        )}
        <div className="link-row">
          <a href={b.summaryUrl} target="_blank" rel="noreferrer">
            Summary by the Congressional Research Service on Congress.gov
          </a>
        </div>
      </section>
      <div className="stack">
      <section className="panel">
        <h2>Every action, latest first</h2>
        {b.source.freshness && <p className="section-sub">{b.source.freshness}.</p>}
        <ol className="station-actions">
          {shown.map((a, i) => (
            <li key={i}>
              <time dateTime={a.date}>{longDate(a.date)}</time>
              <span>{a.text}</span>
            </li>
          ))}
        </ol>
        {actions.length > 8 && (
          <button className="chip show-all" type="button" onClick={() => setAll((v) => !v)}>
            {all ? 'Show the latest eight' : `Show all ${actions.length} actions`}
          </button>
        )}
        <div className="link-row">
          <a href={b.actionsUrl} target="_blank" rel="noreferrer">
            All actions on Congress.gov
          </a>
          <a href={b.source.billStatusUrl} target="_blank" rel="noreferrer">
            Status file on GovInfo
          </a>
        </div>
      </section>
      <Paperwork bill={b} />
      <Related bill={b} />
      {/* These two arrive after the record, so they sit last and push nothing the reader is looking at. */}
      <Crs bill={b} />
      <Meetings bill={b} />
      </div>
    </div>
    {b.law && <Rules bill={b} />}
    </>
  );
}

/** Committees, their reports and the Congressional Budget Office's estimates of cost. */
function Paperwork({ bill: b }: { bill: BillDetail }) {
  const [allCbo, setAllCbo] = useState(false);
  if (b.committees.length === 0 && b.reports.length === 0 && b.costEstimates.length === 0) return null;
  const cbo = [...b.costEstimates].reverse();
  const shown = allCbo ? cbo : cbo.slice(0, 4);
  return (
    <section className="panel" aria-labelledby="paper-title">
      <h2 id="paper-title">Committees, reports and cost</h2>
      {b.committees.length > 0 && (
        <ul className="plain-list">
          {b.committees.map((c) => (
            <li key={c.code}>
              <strong>
                {c.chamber} {c.name}
              </strong>
              <span className="sub">
                {c.activities.map((a) => `${a.name} ${longDate(a.date)}`).join('; ')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {b.reports.length > 0 && (
        <p className="law-text small">
          Committee {b.reports.length === 1 ? 'report' : 'reports'}:{' '}
          {b.reports.map((r, i) => (
            <span key={r.citation}>
              {i > 0 && ', '}
              <a href={r.url} target="_blank" rel="noreferrer">
                {r.citation.replace(',', ', ')}
              </a>
            </span>
          ))}
          .
        </p>
      )}
      {cbo.length > 0 && (
        <>
          <h3 className="mini-head">Cost estimates by the Congressional Budget Office ({cbo.length})</h3>
          <ul className="plain-list">
            {shown.map((e) => (
              <li key={e.url + e.date}>
                <a href={e.url} target="_blank" rel="noreferrer">
                  {e.title}
                </a>
                <span className="sub">
                  {longDate(e.date)}
                  {e.description ? `. ${e.description}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {cbo.length > 4 && (
            <button className="chip show-all" type="button" onClick={() => setAllCbo((v) => !v)}>
              {allCbo ? 'Show the latest four' : `Show all ${cbo.length} estimates`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Hearings and markups that took up the bill, from Congress.gov's committee schedule. */
function Meetings({ bill }: { bill: BillDetail }) {
  const r = useLoad((s) => api.meetings(bill.id, s), [bill.id]);
  if (r.state !== 'ok' || !r.data.available) return null;
  const cov = r.data.coverage;
  const firstYear = 1789 + (bill.congress - 1) * 2;
  if (r.data.meetings.length === 0) {
    // While older Congresses load, an empty list for one of them means "not yet", so say so.
    if (cov && !cov.complete && (cov.fromYear === null || firstYear < cov.fromYear) && bill.congress >= 113) {
      return (
        <section className="panel" aria-labelledby="meetings-title">
          <h2 id="meetings-title">Hearings and markups</h2>
          <p className="law-text">
            Hearings and markups for the {ordinal(bill.congress)} Congress are still being added
            {cov.fromYear ? `; those from ${cov.fromYear} to today are in` : ''}.
          </p>
        </section>
      );
    }
    return null;
  }
  return (
    <section className="panel" aria-labelledby="meetings-title">
      <h2 id="meetings-title">Hearings and markups ({r.data.meetings.length})</h2>
      <p className="ledger-note">
        Committee meetings that Congress.gov ties to {bill.citation}, or whose title names it, oldest first.
        {r.data.coverage && !r.data.coverage.complete && r.data.coverage.fromYear
          ? ` Hearings and markups from ${r.data.coverage.fromYear} to today are in; earlier years are still being added.`
          : ''}
      </p>
      <ul className="plain-list">
        {r.data.meetings.map((x) => (
          <li key={x.eventId}>
            <a href={x.url} target="_blank" rel="noreferrer">
              {x.title.length > 160 ? `${x.title.slice(0, 158)}…` : x.title}
            </a>
            <span className="sub">
              {x.type ?? 'Meeting'}, {longDate(x.date)}
              {x.committees ? `, ${x.committees}` : ''}
              {x.status && x.status !== 'Scheduled' ? `. ${x.status}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Reports by the Congressional Research Service that name this bill or its public law: plain-language explainers. */
function Crs({ bill }: { bill: BillDetail }) {
  const r = useLoad((s) => api.crs(bill.id, s), [bill.id]);
  const [all, setAll] = useState(false);
  if (r.state !== 'ok' || !r.data.available || r.data.reports.length === 0) return null;
  const list = r.data.reports;
  const shown = all ? list : list.slice(0, 3);
  return (
    <section className="panel" aria-labelledby="crs-title">
      <h2 id="crs-title">Reports by the Congressional Research Service ({list.length === 40 ? '40 most relevant' : list.length})</h2>
      <p className="ledger-note">
        Reports by Congress’s own nonpartisan researchers that name {bill.citation}
        {bill.law ? ` or Pub. L. No. ${bill.law}` : ''}, the ones about this bill first.
        {r.data.coverage && !r.data.coverage.complete && r.data.coverage.listed > 0
          ? ` PoliScope has read ${num(r.data.coverage.fetched)} of the ${num(r.data.coverage.listed)} CRS reports so far; the rest are still being added, so more may appear here.`
          : ''}
      </p>
      <ul className="plain-list crs-list">
        {shown.map((c) => (
          <li key={c.id}>
            <a href={c.url} target="_blank" rel="noreferrer">
              {c.title}
            </a>
            <span className="sub">
              {c.id}
              {c.updated ? `, updated ${longDate(c.updated)}` : ''}
              {c.authors ? `, by ${c.authors}` : ''}
              {c.status && c.status !== 'Active' ? `. ${c.status}` : ''}
            </span>
            {c.summary && <span className="crs-summary">{c.summary}</span>}
          </li>
        ))}
      </ul>
      {list.length > 3 && (
        <button className="chip show-all" type="button" onClick={() => setAll((v) => !v)}>
          {all ? 'Show the latest three' : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}

/** Bills Congress's records tie to this one, in the order the server ranks them: laws first, then identical companions. */
function Related({ bill: b }: { bill: BillDetail }) {
  const [all, setAll] = useState(false);
  const more = useLoad((s) => (all && (b.relatedCount ?? 0) > (b.relatedBills?.length ?? 0) ? api.related(b.id, s) : Promise.resolve(null)), [b.id, String(all)]);
  const first = b.relatedBills ?? [];
  const count = b.relatedCount ?? first.length;
  if (count === 0) return null;
  const list = more.state === 'ok' && more.data ? more.data.relatedBills : first;
  const shown = all ? list : list.slice(0, 6);
  const inIndex = (r: (typeof list)[number]) => r.congress >= 108;
  return (
    <section className="panel" aria-labelledby="related-title">
      <h2 id="related-title">Related bills ({num(count)})</h2>
      <p className="ledger-note">
        Bills that Congress’s records tie to {b.citation}: those that became law first, then identical companions in the
        other chamber.
      </p>
      <ul className="plain-list">
        {shown.map((r) => (
          <li key={r.id}>
            {inIndex(r) ? (
              <Link to={`/bill/${r.id}`}>
                {r.citation}, {ordinal(r.congress)} Congress
              </Link>
            ) : (
              <span>
                {r.citation}, {ordinal(r.congress)} Congress
              </span>
            )}
            <span className="title-line">{r.title}</span>
            <span className="sub">
              {r.relationships.join('; ')}. Latest: {r.latestAction.text} ({longDate(r.latestAction.date)})
            </span>
          </li>
        ))}
      </ul>
      {all && more.state === 'loading' && <p className="section-sub">Loading every related bill…</p>}
      {count > 6 && (
        <button className="chip show-all" type="button" onClick={() => setAll((v) => !v)}>
          {all ? 'Show the first six' : `Show all ${num(count)}`}
        </button>
      )}
    </section>
  );
}

/** Federal Register documents citing the public law: how agencies carried it out. */
function Rules({ bill }: { bill: BillDetail }) {
  const r = useLoad((s) => api.rules(bill.id, s), [bill.id]);
  const ready = r.state !== 'loading';
  useEffect(() => {
    if (ready && window.location.hash === '#rules') document.getElementById('rules')?.scrollIntoView({ block: 'start' });
  }, [ready]);
  return (
    <section className="panel rules" id="rules" aria-labelledby="rules-title">
      <h2 id="rules-title">
        <span className="roundel r-president" aria-hidden="true">
          L
        </span>
        After it became law: rules under Pub. L. No. {bill.law}
      </h2>
      {r.state === 'loading' ? (
        <Loading what="Searching the Federal Register…" reserve={400} />
      ) : r.state === 'error' ? (
        <Failure message={r.message} onRetry={r.retry} />
      ) : !r.data.rules || r.data.rules.mentions === 0 ? (
        <p className="law-text">The Federal Register has published no document that contains the words “Public Law {bill.law}”. Documents that
          name the law only as the {bill.title} would be missed by this search.</p>
      ) : (
        <>
          <p className="change-sentence">
            {r.data.rules.mentions.toLocaleString('en-US')} Federal Register documents contain the words “Public Law {bill.law}”:{' '}
            {r.data.rules.finalRules} final rules, {r.data.rules.proposedRules} proposed rules and{' '}
            {(r.data.rules.mentions - r.data.rules.finalRules - r.data.rules.proposedRules).toLocaleString('en-US')} notices
            and other documents. The latest rules come first.
          </p>
          <p className="ledger-note">
            This search finds the law by its number. A document that names it only as the {bill.title} is left out, so the
            Federal Register’s own search by name can find more.
          </p>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Published</th>
                  <th>Document</th>
                  <th>Agency</th>
                </tr>
              </thead>
              <tbody>
                {r.data.rules.rules.map((d) => (
                  <tr key={d.number}>
                    <td className="nowrap">{longDate(d.date)}</td>
                    <td>
                      <a href={d.url} target="_blank" rel="noreferrer">
                        {d.title}
                      </a>
                      <span className="sub">{d.type === 'Rule' ? 'Final rule' : d.type}</span>
                    </td>
                    <td>{d.agency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="link-row">
            <a href={r.data.rules.searchUrl} target="_blank" rel="noreferrer">
              All {r.data.rules.mentions.toLocaleString('en-US')} documents on FederalRegister.gov
            </a>
            <a href={`https://www.federalregister.gov/documents/search?conditions%5Bterm%5D=${encodeURIComponent(`"${bill.title.replace(/ of \d{4}$/, '')}"`)}`} target="_blank" rel="noreferrer">
              Search the Federal Register for “{bill.title.replace(/ of \d{4}$/, '')}”
            </a>
          </div>
        </>
      )}
    </section>
  );
}

function Votes({ bill }: { bill: BillDetail }) {
  const v = useLoad((s) => api.votes(bill.id, s), [bill.id]);
  if (v.state === 'loading') return <Loading what="Reading the roll calls from the House Clerk and the Senate…" reserve={900} />;
  if (v.state === 'error') return <Failure message={v.message} onRetry={v.retry} />;
  return (
    <>
      {!v.data.complete && v.data.votes.length > 0 && (
        <p className="ledger-note">
          Some roll calls had yet to arrive from the chambers’ records, so the ones below are those that did.{' '}
          <button type="button" className="chip retry" onClick={v.retry}>
            Load the rest
          </button>
        </p>
      )}
      {!v.data.complete && v.data.votes.length === 0 ? (
        <Failure message="The House Clerk’s and the Senate’s vote records did not answer in time." onRetry={v.retry} />
      ) : (
        <VotesList votes={v.data.votes} citation={bill.citation} />
      )}
    </>
  );
}

function SaveButton({ bill }: { bill: BillDetail }) {
  const [saved, setSaved] = useState(() => isSaved(bill.id));
  const [justSaved, setJustSaved] = useState(false);
  return (
    <>
    <button
      type="button"
      className="chip save"
      aria-pressed={saved}
      onClick={() => {
        if (saved) unsaveBill(bill.id);
        else saveBill({ id: bill.id, citation: bill.citation, congress: bill.congress, title: bill.title, status: bill.status });
        setJustSaved(!saved);
        setSaved(!saved);
      }}
    >
      <span className="save-mark" aria-hidden="true" />
      {saved ? 'Following this bill' : 'Follow this bill'}
    </button>
    {justSaved && saved && (
      <span className="follow-note" role="status">
        Added to <Link to="/following">your Following list</Link>.
        <button
          type="button"
          className="chip"
          onClick={() => {
            unsaveBill(bill.id);
            setSaved(false);
            setJustSaved(false);
          }}
        >
          Undo
        </button>
      </span>
    )}
    </>
  );
}

/** The default pair to compare: the text one chamber passed against the other chamber's, else first against last. */
function defaultPair(bill: BillDetail): [string, string] | null {
  const route = routeOf(bill);
  const texts = route.flatMap((s) => s.versions.map((v) => ({ v, at: s.id })));
  if (texts.length < 2) return null;
  const origin = [...texts].reverse().find((t) => t.at === 'passed-origin' || t.at === 'other-chamber');
  const other = texts.find((t) => t.at === 'passed-other');
  if (origin && other) return [origin.v.code, other.v.code];
  return [texts[0]!.v.code, texts.at(-1)!.v.code];
}

function Changes({ bill }: { bill: BillDetail }) {
  const [params, setParams] = useSearchParams();
  const pair = defaultPair(bill);
  const from = params.get('from') ?? pair?.[0] ?? '';
  const to = params.get('to') ?? pair?.[1] ?? '';

  if (!pair) {
    return (
      <section className="panel">
        <h2>What changed</h2>
        <p className="law-text">
          {bill.versions.length === 1
            ? `GovInfo has one published text of ${bill.citation} so far, so there is nothing to compare yet.`
            : `GovInfo has published no text of ${bill.citation} yet.`}
        </p>
        {bill.versions[0] && (
          <a className="chip" href={bill.versions[0].url} target="_blank" rel="noreferrer">
            Read the text {lowerFirst(plainVersion(bill.versions[0].code, bill.versions[0].label))}
          </a>
        )}
      </section>
    );
  }

  const set = (key: 'from' | 'to', value: string) => {
    const next = new URLSearchParams(params);
    next.set('from', key === 'from' ? value : from);
    next.set('to', key === 'to' ? value : to);
    next.delete('sec');
    setParams(next, { replace: true });
  };
  const option = (v: BillDetail['versions'][number]) => (
    <option key={v.code} value={v.code}>
      {plainVersion(v.code, v.label)}
      {v.date ? `, ${longDate(v.date)}` : ''}
    </option>
  );

  return (
    <section className="panel" aria-labelledby="changes-title">
      <h2 id="changes-title">Compare any two published texts</h2>
      <div className="pair">
        <label>
          Earlier text
          <select value={from} onChange={(e) => set('from', e.target.value)}>
            {bill.versions.map(option)}
          </select>
        </label>
        <span className="arrow" aria-hidden="true">
          →
        </span>
        <label>
          Later text
          <select value={to} onChange={(e) => set('to', e.target.value)}>
            {bill.versions.map(option)}
          </select>
        </label>
      </div>
      {from === to ? (
        <p className="change-sentence">Pick two different texts to compare.</p>
      ) : (
        <Comparison bill={bill} from={from} to={to} />
      )}
    </section>
  );
}

const FILTERS: { id: 'all' | ChangedSection['status']; label: string }[] = [
  { id: 'all', label: 'All changes' },
  { id: 'changed', label: 'Rewritten' },
  { id: 'added', label: 'Added' },
  { id: 'removed', label: 'Removed' },
];

function Comparison({ bill, from, to }: { bill: BillDetail; from: string; to: string }) {
  const cmp = useLoad((s) => api.compare(bill.id, from, to, s), [bill.id, from, to]);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [text, setText] = useState('');

  if (cmp.state === 'loading') return <Loading what="Reading both texts from GovInfo and comparing them section by section…" />;
  if (cmp.state === 'error') return <Failure message={cmp.message} onRetry={cmp.retry} />;
  const c: VersionChange = cmp.data;
  const list = c.sections.filter(
    (s) =>
      (filter === 'all' || s.status === filter) &&
      (!text || `${s.num} ${s.heading} ${s.path}`.toLowerCase().includes(text.toLowerCase())),
  );
  const sec = params.get('sec') ?? c.sections.find((s) => s.status === 'changed')?.key ?? c.sections[0]?.key ?? null;
  const votes = c.between.filter((a) => a.vote || /Passed|Became|agreed/i.test(a.text)).slice(0, 4);

  return (
    <>
      <p className="change-sentence">
        From the text {lowerFirst(plainVersion(c.from, c.fromLabel))} to the text {lowerFirst(plainVersion(c.to, c.toLabel))},{' '}
        {c.counts.added} sections were added, {c.counts.removed} removed and {c.counts.changed} rewritten;{' '}
        {c.counts.unchanged} stayed the same.
      </p>
      <ul className="counts" aria-label="Sections compared">
        <li>
          <strong>{c.sectionsFrom}</strong> sections before
        </li>
        <li>
          <strong>{c.sectionsTo}</strong> sections after
        </li>
        <li className="c-house">
          <strong>{c.counts.added}</strong> added
        </li>
        <li className="c-pres">
          <strong>{c.counts.removed}</strong> removed
        </li>
        <li className="c-senate">
          <strong>{c.counts.changed}</strong> rewritten
        </li>
      </ul>
      {(votes.length > 0 || c.amendmentsAdopted.length > 0) && (
        <ul className="between" aria-label="Recorded between the two texts">
          {votes.map((a, i) => (
            <li key={i}>
              {longDate(a.date)}: {a.text}{' '}
              {a.vote && (
                <a href={a.vote.url} target="_blank" rel="noreferrer">
                  Roll call {a.vote.roll}
                </a>
              )}
            </li>
          ))}
          {c.amendmentsAdopted.length > 0 && (
            <li>
              {c.amendmentsAdopted.length} amendments adopted in between, including{' '}
              <a href={c.amendmentsAdopted[0]!.url} target="_blank" rel="noreferrer">
                {c.amendmentsAdopted[0]!.label}
              </a>
              {c.amendmentsAdopted[0]!.sponsor ? ` by ${c.amendmentsAdopted[0]!.sponsor}` : ''}.
            </li>
          )}
        </ul>
      )}
      {c.sections.length === 0 ? (
        <p className="change-sentence">The two texts match section for section.</p>
      ) : (
        <div className="reader">
          <div>
            <div className="filters" role="group" aria-label="Show sections">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label}
                </button>
              ))}
              <input
                type="search"
                placeholder="Find a section by heading or number"
                aria-label="Find a section by heading or number"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <ul className="sec-list" aria-label={`${list.length} sections`}>
              {list.slice(0, 400).map((s) => (
                <li key={`${s.status}-${s.key}`}>
                  <button
                    type="button"
                    aria-pressed={sec === s.key}
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      next.set('from', from);
                      next.set('to', to);
                      next.set('sec', s.key);
                      setParams(next, { replace: true });
                    }}
                  >
                    <span className="num">§ {s.num || '—'}</span>
                    <span>{s.heading || 'Section without a heading'}</span>
                    {s.path && <span className="path">{s.path}</span>}
                    <span className="tag" data-s={s.status}>
                      {s.status === 'changed'
                        ? `Rewritten: ${s.wordsAdded ?? 0} words in, ${s.wordsRemoved ?? 0} out`
                        : s.status === 'added'
                          ? 'Added'
                          : 'Removed'}
                    </span>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li style={{ padding: 12 }}>No section matches this filter.</li>}
            </ul>
          </div>
          {sec ? <DiffView billId={bill.id} from={from} to={to} sectionKey={sec} /> : <div />}
        </div>
      )}
    </>
  );
}

/** Starts a new line at each subsection marker, "(a)", "(1)", "(A)", "(ii)", so a long section reads like the bill. */
function breakAtEnumerators(text: string): string {
  // Only a marker that opens a heading or a sentence starts a line; "paragraph (2) of section 55" stays whole.
  return text.replace(/ (?=\((?:[a-z]{1,4}|[0-9]{1,3}|[A-Z]{1,3})\) [A-Z“])/g, '\n');
}

/** A long unchanged run, shortened to its edges with a control that shows the rest. */
function Unchanged({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const words = text.split(/\s+/).filter(Boolean);
  if (open || words.length <= 70) return <span>{breakAtEnumerators(text)}</span>;
  const head = words.slice(0, 25).join(' ');
  const tail = words.slice(-25).join(' ');
  return (
    <span>
      {breakAtEnumerators(head)}{' '}
      <button type="button" className="skip-run" onClick={() => setOpen(true)}>
        Show {(words.length - 50).toLocaleString('en-US')} unchanged words
      </button>{' '}
      {breakAtEnumerators(tail)}{' '}
    </span>
  );
}

function DiffView({ billId, from, to, sectionKey }: { billId: string; from: string; to: string; sectionKey: string }) {
  const d = useLoad((s) => api.diff(billId, from, to, sectionKey, s), [billId, from, to, sectionKey]);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 720px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  if (d.state === 'loading') return <div className="panel diff"><Loading what="Comparing the section word by word…" /></div>;
  if (d.state === 'error') return <div className="panel diff"><Failure message={d.message} onRetry={d.retry} /></div>;
  const diff: SectionDiff = d.data;
  const left = diff.ops.filter((o) => o.op !== 'ins');
  const right = diff.ops.filter((o) => o.op !== 'del');
  return (
    <section className="diff" aria-label={`Changes to ${diff.heading}`}>
      <h3>{diff.heading}</h3>
      <div className="legend">
        <span>
          <del>Struck</del> words left the bill; <ins>marked</ins> words entered it.
        </span>
        <a href={diff.fromUrl} target="_blank" rel="noreferrer">
          Earlier text on GovInfo
        </a>
        <a href={diff.toUrl} target="_blank" rel="noreferrer">
          Later text on GovInfo
        </a>
      </div>
      {narrow ? (
        <div className="diff-text" tabIndex={0}>
          {diff.ops.map((o, i) => {
            const t = breakAtEnumerators(o.text);
            return o.op === 'eq' ? <Unchanged key={i} text={o.text} /> : o.op === 'ins' ? <ins key={i}>{t}</ins> : <del key={i}>{t}</del>;
          })}
        </div>
      ) : (
        <div className="diff-cols">
          <div>
            <h4>Earlier text</h4>
            <div className="diff-text" tabIndex={0}>
              {left.map((o, i) =>
                o.op === 'eq' ? <Unchanged key={i} text={o.text} /> : <del key={i}>{breakAtEnumerators(o.text)}</del>,
              )}
            </div>
          </div>
          <div>
            <h4>Later text</h4>
            <div className="diff-text" tabIndex={0}>
              {right.map((o, i) =>
                o.op === 'eq' ? <Unchanged key={i} text={o.text} /> : <ins key={i}>{breakAtEnumerators(o.text)}</ins>,
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Money({ bill }: { bill: BillDetail }) {
  const inf = useLoad((s) => api.influence(bill.id, s), [bill.id]);
  const [allClients, setAllClients] = useState(false);
  const [allMembers, setAllMembers] = useState(false);
  if (inf.state === 'loading') return <Loading what="Searching Senate lobbying reports and FEC records…" reserve={900} />;
  if (inf.state === 'error') return <Failure message={inf.message} onRetry={inf.retry} />;
  const r: InfluenceReport = inf.data;
  const l = r.lobbying;
  const clients = allClients ? l.clients : l.clients.slice(0, 10);
  const rows = allMembers ? r.finance.rows : r.finance.rows.slice(0, 10);
  return (
    <div>
      <MoneyFlow report={r} citation={bill.citation} />
      <p className="ledger-note">
        Open a client to see everything it lobbied on, or a lobbying firm to see the campaign contributions it and its
        lobbyists reported.
      </p>
      <section className="panel" aria-labelledby="filings-title">
        <h2 id="filings-title">Every lobbying report that names {bill.citation}</h2>
        {!l.available ? (
          <Failure message={l.note ?? 'The Senate lobbying database (lda.gov) did not answer in time.'} onRetry={inf.retry} />
        ) : l.clients.length === 0 ? (
          <p className="law-text">
            None of the lobbying reports filed in {l.years.join(' or ')} name {bill.citation} in their issue descriptions.
          </p>
        ) : (
          <>
            <TitlesNote l={l} citation={bill.citation} />
            <p className="ledger-note">
              {num(l.filingCount)} reports filed in {l.years.join(' and ')} at lda.gov. Sums are income or expenses as filed: a
              firm reports its income from a client and a client lobbying for itself reports its expenses, so the two can
              overlap, and each figure covers every issue on its filing.
            </p>
            <div className="table-wrap">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Filed by</th>
                    <th className="n">Reports</th>
                    <th className="n">Amount reported</th>
                    <th>Filings</th>
                  </tr>
                </thead>
                <tbody>
                  {clients.map((c) => (
                    <tr key={c.client}>
                      <td>
                        <Link to={`/org?name=${encodeURIComponent(c.client)}&bill=${bill.id}`}>{c.client}</Link>
                        {(l.titles?.length ?? 0) > 1 && c.titlesUsed?.length > 0 && (
                          <span className="sub">Named as {c.titlesUsed.join('; ')}</span>
                        )}
                        {c.lobbyists.length > 0 && (
                          <span className="sub">
                            Lobbyists {c.lobbyists.slice(0, 3).map((x) => x.name).join(', ')}
                            {c.lobbyists.length > 3 ? ` and ${c.lobbyists.length - 3} more` : ''}
                            {c.lobbyists.some((x) => x.coveredPosition)
                              ? `; ${c.lobbyists.filter((x) => x.coveredPosition).length} disclosed a former government post`
                              : ''}
                          </span>
                        )}
                      </td>
                      <td>
                        {c.registrants.map((name, i) => (
                          <span key={name}>
                            {i > 0 && '; '}
                            {c.registrantIds[i] ? (
                              <Link to={`/firm/${c.registrantIds[i]}?year=${Math.max(2008, Math.min(...c.filings.map((f) => f.year)))}`}>{name}</Link>
                            ) : (
                              name
                            )}
                          </span>
                        ))}
                      </td>
                      <td className="n">{num(c.filings.length)}</td>
                      <td className="n">{money(c.total)}</td>
                      <td>
                        {c.filings.slice(0, 4).map((f, i) => (
                          <span key={f.uuid}>
                            {i > 0 && ', '}
                            <a href={f.url} target="_blank" rel="noreferrer" aria-label={`${c.client} report by ${f.filer}, ${f.year} ${f.period}`}>
                              {f.period.replace(/\s*\(.*\)$/, '').replace(' - Report', '').replace(/(\d)(st|nd|rd|th) Quarter/, 'Q$1')} {f.year}
                              {c.registrants.length > 1 ? `, ${f.filer}` : ''}
                            </a>
                          </span>
                        ))}
                        {c.filings.length > 4 && <span className="sub">and {c.filings.length - 4} more</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {l.clients.length > 10 && (
              <button className="chip show-all" type="button" onClick={() => setAllClients((v) => !v)}>
                {allClients ? 'Show the top ten clients' : `Show all ${l.clients.length} clients`}
              </button>
            )}
          </>
        )}
      </section>
      <FormerPosts clients={l.clients} />
      <section className="panel" aria-labelledby="fec-title">
        <h2 id="fec-title">Campaign money of the sponsor and cosponsors</h2>
        <p className="ledger-note">
          Totals for each member’s campaign committee over the {r.finance.cycle} election cycle, from all donors, from the
          Federal Election Commission. They describe the members, and say nothing about this bill in particular.
        </p>
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Member</th>
                <th className="n">Total receipts</th>
                <th className="n">Individuals</th>
                <th className="n">PACs and committees</th>
                <th className="n">Party</th>
                <th>Record</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.member.bioguideId}>
                  <td>
                    <Link to={`/member/${row.member.bioguideId}`}>{row.member.name}</Link>
                    <span className="sub">
                      {row.role} · <span className="nowrap">{memberLine(row.member).replace(/^.*\(/, '(')}</span>
                      {row.cycle !== r.finance.cycle ? ` · figures from the ${row.cycle} cycle` : ''}
                    </span>
                  </td>
                  <td className="n">{money(row.receipts)}</td>
                  <td className="n">{money(row.individual)}</td>
                  <td className="n">{money(row.pac)}</td>
                  <td className="n">{money(row.party)}</td>
                  <td>
                    {row.url ? (
                      <a href={row.url} target="_blank" rel="noreferrer" aria-label={`${row.member.name} on fec.gov`}>
                        fec.gov
                      </a>
                    ) : (
                      <span className="sub">No FEC candidate id on record</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.finance.rows.length > 10 && (
          <button className="chip show-all" type="button" onClick={() => setAllMembers((v) => !v)}>
            {allMembers ? 'Show the first ten members' : `Show all ${r.finance.rows.length} members`}
          </button>
        )}
      </section>
    </div>
  );
}

/** Says when one bill number carried several titles, so the counts below mix versions of the bill. */
function TitlesNote({ l, citation }: { l: InfluenceReport['lobbying']; citation: string }) {
  const titles = l.titles ?? [];
  const other = l.otherWording ?? { filings: 0, samples: [] };
  if (titles.length + (other.filings > 0 && titles.length > 0 ? 1 : 0) < 2) return null;
  return (
    <div className="titles-note">
      <p>
        <strong>
          {citation} carried {titles.length > 1 ? `${titles.length} titles` : 'more than one name'} in these reports.
        </strong>{' '}
        The number covers every version of the bill, so the reports below can be about different versions.
      </p>
      <ul>
        {titles.map((t) => (
          <li key={t.title}>
            <span className="t">{t.title}</span>
            <span className="n">
              {num(t.filings)} {t.filings === 1 ? 'report' : 'reports'}
            </span>
          </li>
        ))}
        {other.filings > 0 && (
          <li>
            <span className="t">
              The number with other wording or none
              {other.samples.length > 0 && <span className="sub">For example “{other.samples[0]!.text}”</span>}
            </span>
            <span className="n">
              {num(other.filings)} {other.filings === 1 ? 'report' : 'reports'}
            </span>
          </li>
        )}
      </ul>
      <p>A report that uses two titles counts under each.</p>
    </div>
  );
}

/** Lobbyists on these reports who disclosed a former government post, as the law requires. */
function FormerPosts({ clients }: { clients: InfluenceReport['lobbying']['clients'] }) {
  const rows = clients.flatMap((c) =>
    c.lobbyists.filter((x) => x.coveredPosition).map((x) => ({ ...x, client: c.client, firm: c.registrants.join('; ') })),
  );
  const seen = new Set<string>();
  const unique = rows.filter((r) => (seen.has(r.name) ? false : (seen.add(r.name), true)));
  const [all, setAll] = useState(false);
  if (unique.length === 0) return null;
  const shown = all ? unique : unique.slice(0, 8);
  return (
    <section className="panel" aria-labelledby="posts-title">
      <h2 id="posts-title">Lobbyists who disclosed a former government post</h2>
      <p className="ledger-note">
        Lobbyists must list any covered executive or legislative post they held in the past 20 years. {unique.length} of the
        lobbyists on these reports did.
      </p>
      <div className="table-wrap">
        <table className="ledger">
          <thead>
            <tr>
              <th>Lobbyist</th>
              <th>Former post, as disclosed</th>
              <th>Lobbied for</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{r.coveredPosition}</td>
                <td>
                  <Link to={`/org?name=${encodeURIComponent(r.client)}`}>{r.client}</Link>
                  <span className="sub">Filed by {r.firm}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unique.length > 8 && (
        <button className="chip show-all" type="button" onClick={() => setAll((v) => !v)}>
          {all ? 'Show the first eight' : `Show all ${unique.length}`}
        </button>
      )}
    </section>
  );
}

/** CRS summaries carry headings such as "TITLE I--COMMITTEE ON FINANCE" and "(Sec. 10101)". */
function isHeading(p: string): boolean {
  return /^(TITLE|Subtitle|Part|Division|Chapter)\b/i.test(p) && p.length < 140;
}

/** Plain typography for the record: em dashes for GPO's double hyphens, sentence case for shouted headings. */
function recordVoice(p: string): string {
  const dashed = p.replace(/\s*--\s*/g, '—');
  return dashed
    .split('—')
    .map((part) =>
      part === part.toUpperCase() && /[A-Z]{3}/.test(part)
        ? part
            .toLowerCase()
            .replace(/\b([a-z])([a-z]*)/g, (w, a: string, rest: string, i: number) =>
              i > 0 && /^(of|on|and|the|for|to|in|a|an|or)$/.test(w) ? w : a.toUpperCase() + rest,
            )
        : part,
    )
    .join('—')
    .replace(/\b(Title|Part|Subtitle|Division) ([ivxlcdm]+)\b/gi, (_m, w: string, n: string) => `${w} ${n.toUpperCase()}`);
}
