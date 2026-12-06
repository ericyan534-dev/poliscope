import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { BillSummary, MemberProfile } from '../../../shared/types.ts';
import { STATES } from '../../../shared/states.ts';
import { api, type VoteFilter } from '../api.ts';
import { Failure, Loading, useLoad } from '../components/Load.tsx';
import { longDate, money, ordinal, num } from '../lib/format.ts';

const PARTY: Record<string, string> = { Democrat: 'Democrat', Republican: 'Republican', Independent: 'Independent' };

function seat(m: Pick<MemberProfile, 'chamber' | 'state' | 'district'>): string {
  const state = STATES[m.state ?? ''] ?? m.state ?? '';
  if (m.chamber === 'Senate') return `Senator for ${state}`;
  if (m.district === '0') return `Representative for ${state} at large`;
  return `Representative for ${state}’s ${ordinal(Number(m.district))} district`;
}

export function MemberPage() {
  const { bioguide = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const cycle = Number(params.get('cycle')) || null;
  const m = useLoad((s) => api.member(bioguide, cycle, s), [bioguide, String(cycle)]);
  if (m.state === 'loading') {
    return (
      <div className="wrap" style={{ paddingTop: 32 }}>
        <Loading what="Reading the member’s record…" reserve={900} />
      </div>
    );
  }
  if (m.state === 'error') {
    return (
      <div className="wrap empty">
        <Failure message={m.message} onRetry={m.retry} />
        <Link to="/members">Find a member</Link>
      </div>
    );
  }
  const p = m.data;
  const line = p.chamber === 'Senate' ? 'senate' : 'house';
  return (
    <div className="wrap">
      <header className="bill-head member-head">
        <p className="cit">
          <span className={`roundel r-${line}`} aria-hidden="true">
            {p.chamber === 'Senate' ? 'S' : 'H'}
          </span>
          {p.current ? seat(p) : `Former ${p.chamber === 'Senate' ? 'senator' : 'representative'} for ${STATES[p.state ?? ''] ?? p.state}`}
        </p>
        <h1>{p.name}</h1>
        <ul className="bill-meta">
          <li>
            Party <strong>{PARTY[p.party ?? ''] ?? p.party ?? 'None recorded'}</strong>
          </li>
          <li>
            In Congress <strong>{p.servedSince ? `${p.servedSince} to ${p.servedUntil ?? 'today'}` : 'dates unrecorded'}</strong>
          </li>
          <li>
            Bills sponsored since 2003: <strong>{num(p.sponsored.count)}</strong>
          </li>
        </ul>
        <div className="link-row">
          <a href={p.links.bioguide} target="_blank" rel="noreferrer">
            Biography in the Biographical Directory of Congress
          </a>
          {p.links.fec && (
            <a href={p.links.fec} target="_blank" rel="noreferrer">
              Campaign filings on fec.gov
            </a>
          )}
        </div>
        <TermLine p={p} />
        <nav className="jump" aria-label="On this page">
          <a href="#sponsored-title">Bills sponsored</a>
          <a href="#votes-title">How they voted</a>
          <a href="#committees-title">Committees</a>
          <a href="#money-title">Campaign money</a>
        </nav>
      </header>
      <Laws p={p} />
      <div className="overview member-grid">
        <Sponsored p={p} />
        <div className="stack">
          <Committees p={p} />
        </div>
      </div>
      <VotesCast p={p} />
      <Money p={p} onCycle={(c) => setParams({ cycle: String(c) }, { replace: true })} />
    </div>
  );
}

type Kind = 'all' | 'bills' | 'resolutions';
const KINDS: { id: Kind; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'bills', label: 'Bills' },
  { id: 'resolutions', label: 'Resolutions' },
];

function Sponsored({ p }: { p: MemberProfile }) {
  // Bills first: commemorative resolutions would otherwise bury the member's legislation.
  const [kind, setKind] = useState<Kind>('bills');
  const [moreAreas, setMoreAreas] = useState(false);
  // Ten first, so the next section's heading is a few swipes away; the rest one tap away.
  const [opened, setOpened] = useState(false);
  const [area, setArea] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const first = useLoad((sig) => api.sponsored(p.bioguide, kind, area, 0, sig), [p.bioguide, kind, area ?? '']);
  const s = p.sponsored;
  const choose = (k: Kind, a: string | null) => {
    setKind(k);
    setArea(a);
    setPages(1);
    setOpened(false);
  };
  return (
    <section className="panel" aria-labelledby="sponsored-title">
      <h2 id="sponsored-title">Bills {p.name.split(' ').at(-1)} sponsored</h2>
      {s.count === 0 ? (
        <p className="law-text">PoliScope’s index, from the 108th Congress on, holds no bill this member sponsored.</p>
      ) : (
        <>
          <p className="change-sentence">
            {num(s.count)} bills and resolutions since the 108th Congress; {num(s.passed)} passed at least one chamber and {num(s.laws)}{' '}
            became law.
          </p>
          <div className="filters" role="group" aria-label="Kind of measure">
            {KINDS.map((k) => (
              <button key={k.id} type="button" className="chip" aria-pressed={kind === k.id} onClick={() => choose(k.id, null)}>
                {k.label}
              </button>
            ))}
          </div>
          {first.state === 'ok' && first.data.areas.length > 1 && (
            <div className="filters area-pills" role="group" aria-label="Policy area">
              <button type="button" className="chip" aria-pressed={area === null} onClick={() => choose(kind, null)}>
                All areas
              </button>
              {first.data.areas.slice(0, 5).map((a) => (
                <button key={a.area} type="button" className="chip" aria-pressed={area === a.area} onClick={() => choose(kind, a.area)}>
                  {a.area} ({num(a.count)})
                </button>
              ))}
              {first.data.areas.length > 5 &&
                (moreAreas ? (
                  <label className="area-pick">
                    More areas
                    <select value={area ?? ''} onChange={(e) => choose(kind, e.target.value || null)}>
                      <option value="">All areas</option>
                      {first.data.areas.slice(5).map((a) => (
                        <option key={a.area} value={a.area}>
                          {a.area} ({num(a.count)})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <button type="button" className="chip" onClick={() => setMoreAreas(true)}>
                    {first.data.areas.length - 5} more areas
                  </button>
                ))}
            </div>
          )}
          {first.state === 'loading' ? (
            <Loading what="Reading the member’s bills…" reserve={700} />
          ) : first.state === 'error' ? (
            <Failure message={first.message} onRetry={first.retry} />
          ) : (
            <>
              <p className="section-sub" aria-live="polite">
                {num(first.data.total)} {first.data.total === 1 ? 'measure' : 'measures'}
                {area ? ` in ${area}` : ''}, those furthest along first.
              </p>
              <ul className="bill-list">
                {(opened ? first.data.bills : first.data.bills.slice(0, 10)).map((b) => (
                  <BillCard key={b.id} b={b} />
                ))}
                {Array.from({ length: pages - 1 }, (_, i) => (
                  <MorePage key={i + 1} id={p.bioguide} kind={kind} area={area} page={i + 1} />
                ))}
              </ul>
              {!opened && first.data.total > 10 && (
                <button type="button" className="chip show-all" onClick={() => setOpened(true)}>
                  Show all {num(first.data.total)}
                </button>
              )}
              {opened && pages * first.data.pageSize < first.data.total && (
                <button type="button" className="chip show-all" onClick={() => setPages((n) => n + 1)}>
                  Show the next {Math.min(first.data.pageSize, first.data.total - pages * first.data.pageSize)} of{' '}
                  {num(first.data.total)}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

function BillCard({ b }: { b: BillSummary }) {
  return (
    <li>
      <Link to={`/bill/${b.id}`} className="recent-card">
        <span className="cit">
          {b.citation} · {ordinal(b.congress)} Congress{b.policyArea ? ` · ${b.policyArea}` : ''}
        </span>
        <span className="title">{b.title}</span>
        <span className="meta">{b.status}</span>
      </Link>
    </li>
  );
}

function MorePage({ id, kind, area, page }: { id: string; kind: Kind; area: string | null; page: number }) {
  const r = useLoad((sig) => api.sponsored(id, kind, area, page, sig), [id, kind, area ?? '', String(page)]);
  if (r.state === 'loading') return <li className="section-sub">Loading more…</li>;
  if (r.state === 'error') return <li className="section-sub">{r.message}</li>;
  return (
    <>
      {r.data.bills.map((b) => (
        <BillCard key={b.id} b={b} />
      ))}
    </>
  );
}

const FILTERS: { id: VoteFilter; label: string }[] = [
  { id: 'all', label: 'Every vote' },
  { id: 'yea', label: 'Yea' },
  { id: 'nay', label: 'Nay' },
  { id: 'missed', label: 'Not voting' },
];

/** How the member voted on passing bills and resolutions, from the chambers' roll calls. */
function VotesCast({ p }: { p: MemberProfile }) {
  const [filter, setFilter] = useState<VoteFilter>('all');
  const [page, setPage] = useState(0);
  const [opened, setOpened] = useState(false);
  const r = useLoad((sig) => api.memberVotes(p.bioguide, filter, page, sig), [p.bioguide, filter, String(page)]);
  const last = p.name.split(' ').at(-1);
  return (
    <section className="panel" aria-labelledby="votes-title">
      <h2 id="votes-title">How {last} voted on passing bills</h2>
      {r.state === 'loading' ? (
        <Loading what="Reading the roll calls…" reserve={700} />
      ) : r.state === 'error' ? (
        <Failure message={r.message} onRetry={r.retry} />
      ) : !r.data.available ? (
        <p className="law-text">The roll-call index is still being built.</p>
      ) : r.data.counts.all === 0 ? (
        <p className="law-text">This member cast no recorded vote on a measure’s passage from the 108th Congress on.</p>
      ) : (
        <>
          <p className="change-sentence">
            {r.data.counts.all.toLocaleString('en-US')} recorded votes on passing a bill or resolution since 2003:{' '}
            {r.data.counts.yea.toLocaleString('en-US')} yea, {r.data.counts.nay.toLocaleString('en-US')} nay
            {r.data.counts.present ? `, ${r.data.counts.present} present` : ''}, and {r.data.counts.missed.toLocaleString('en-US')}{' '}
            not voting ({((r.data.counts.missed / r.data.counts.all) * 100).toFixed(1)} percent).
          </p>
          <p className="ledger-note">
            Votes on amendments, procedure, cloture and nominations are left out, and so are Senate votes the record files as
            a general motion. The votes come from{' '}
            <a href="https://voteview.com/data" target="_blank" rel="noreferrer">
              Voteview
            </a>
            ’s compilation of the House Clerk’s and the Senate’s roll calls, and each row links to the chamber’s own record.
          </p>
          <div className="filters" role="group" aria-label="Show votes">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className="chip"
                aria-pressed={filter === f.id}
                onClick={() => {
                  setFilter(f.id);
                  setPage(0);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Measure</th>
                  <th>Question</th>
                  <th>Vote</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {(opened ? r.data.votes : r.data.votes.slice(0, 10)).map((v) => (
                  <tr key={`${v.chamber}-${v.date}-${v.roll}`}>
                    <td className="nowrap">{longDate(v.date)}</td>
                    <td>
                      <Link to={`/bill/${v.billId}/votes`}>{v.citation ?? v.billId}</Link>
                      {v.title && <span className="title-line">{clip(v.title, 110)}</span>}
                    </td>
                    <td>
                      {v.question.replace(/\bAdt\b/g, 'amendment')}
                      <span className="sub">
                        <a href={v.url} target="_blank" rel="noreferrer">
                          {v.chamber} roll call {v.roll}
                        </a>
                      </span>
                    </td>
                    <td className="cast-cell" data-cast={v.vote}>
                      <span className={v.vote === 'Yea' ? 'mark-yea' : v.vote === 'Nay' ? 'mark-nay' : undefined}>{v.vote}</span>
                    </td>
                    <td>
                      {v.result}
                      <span className="sub">
                        {v.yea} to {v.nay}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!opened && r.data.votes.length > 10 && (
            <button type="button" className="chip show-all" onClick={() => setOpened(true)}>
              Show all {num(filter === 'all' ? r.data.counts.all : r.data.counts[filter])} votes
            </button>
          )}
          {opened && <Pager
            page={page}
            total={filter === 'all' ? r.data.counts.all : r.data.counts[filter]}
            size={r.data.pageSize}
            onPage={setPage}
          />}
        </>
      )}
    </section>
  );
}

function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pages of votes">
      <button type="button" className="chip" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Newer
      </button>
      <span className="section-sub">
        Votes {page * size + 1} to {Math.min(total, (page + 1) * size)} of {total.toLocaleString('en-US')}
      </span>
      <button type="button" className="chip" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        Older
      </button>
    </nav>
  );
}

function Committees({ p }: { p: MemberProfile }) {
  const top = p.committees.filter((c) => !c.parent);
  const subs = p.committees.filter((c) => c.parent);
  return (
    <section className="panel" aria-labelledby="committees-title">
      <h2 id="committees-title">Committees today</h2>
      {p.committees.length === 0 ? (
        <p className="law-text">{p.current ? 'This member holds no committee seat on the current rosters.' : 'Committee rosters cover sitting members only.'}</p>
      ) : (
        <ul className="plain-list">
          {top.map((c) => (
            <li key={c.code}>
              <strong>{c.name}</strong>
              {c.title && <span className="sub">{c.title}</span>}
            </li>
          ))}
          {subs.length > 0 && (
            <li>
              <details className="subs">
                <summary>{subs.length} subcommittees</summary>
                <ul className="plain-list">
                  {subs.map((c) => (
                    <li key={c.code}>
                      {c.name}
                      {c.title && <span className="sub">{c.title}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** The member's terms drawn as a line: House green, Senate blue, one stop per term, the current one marked. */
function TermLine({ p }: { p: MemberProfile }) {
  const terms = p.terms.filter((t) => t.end >= '2003-01-01');
  if (terms.length === 0) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <ol className={`term-line${terms.length > 4 ? ' stacked' : ''}`} aria-label="Terms served since 2003">
      {terms.map((t) => {
        const current = p.current && t.start <= today && t.end >= today;
        return (
          <li key={t.start} className={`term ${t.type === 'sen' ? 'senate' : 'house'}`} data-current={current}>
            <span className="term-track" aria-hidden="true" />
            <span className="term-stop" aria-hidden="true" />
            <span className="term-label">
              {t.start.slice(0, 4)}–{t.end.slice(0, 4)}
              <span className="sub">
                {t.type === 'sen' ? 'Senate' : `House${t.district === 0 ? ', at large' : `, district ${t.district}`}`}
                {current ? ', current term' : ''}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The bills this member sponsored that became law, first, so legislation is never buried. */
function Laws({ p }: { p: MemberProfile }) {
  const laws = p.sponsored.bills.filter((b) => b.status === 'Became law');
  if (laws.length === 0) return null;
  return (
    <section className="laws-strip" aria-labelledby="laws-title">
      <h2 id="laws-title">
        <span className="roundel r-president" aria-hidden="true">
          L
        </span>
        {num(p.sponsored.laws)} sponsored {p.sponsored.laws === 1 ? 'bill' : 'bills'} became law
      </h2>
      <ul>
        {laws.slice(0, 8).map((b) => (
          <li key={b.id}>
            <Link to={`/bill/${b.id}`}>
              <span>
                <strong>{b.citation}</strong>, {ordinal(b.congress)} Congress
              </span>
              <span className="title-line">{clip(b.title, 120)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Money({ p, onCycle }: { p: MemberProfile; onCycle: (c: number) => void }) {
  const t = p.money.totals.find((x) => x.cycle === p.money.cycle);
  const max = p.money.gifts[0]?.total ?? 1;
  return (
    <section className="panel" aria-labelledby="money-title">
      <h2 id="money-title">Campaign money</h2>
      {p.money.totals.length === 0 ? (
        <p className="law-text">The Federal Election Commission holds no campaign totals for this member’s candidate ids.</p>
      ) : (
        <>
          <div className="filters" role="group" aria-label="Election cycle">
            {p.money.totals.map((x) => (
              <button key={x.cycle} type="button" className="chip" aria-pressed={x.cycle === p.money.cycle} onClick={() => onCycle(x.cycle)}>
                {x.cycle}
              </button>
            ))}
          </div>
          {t && (
            <ul className="counts" aria-label={`Receipts in the ${t.cycle} cycle`}>
              <li>
                <strong>{money(t.receipts)}</strong> raised in all
              </li>
              <li>
                <strong>{money(t.individual)}</strong> from individuals
              </li>
              <li>
                <strong>{money(t.pac)}</strong> from PACs and other committees
              </li>
              <li>
                <strong>{money(t.party)}</strong> from party committees
              </li>
            </ul>
          )}
          <h3 className="mini-head">Committees that gave most directly to the campaign, {p.money.cycle} cycle</h3>
          <p className="ledger-note">
            Direct contributions from PACs and other committees, summed from the FEC’s committee-to-candidate file. Joint
            fundraising committees pass on money raised from many donors, so they can top the list.
          </p>
          {p.money.gifts.length === 0 ? (
            <p className="law-text">The FEC’s file holds no committee contributions to this campaign for the cycle.</p>
          ) : (
            <div className="table-wrap">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Committee</th>
                    <th className="n">Contributions</th>
                    <th className="n">Amount reported</th>
                    <th className="bar-col" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {p.money.gifts.map((g) => (
                    <tr key={g.cmteId}>
                      <td>
                        <a href={`https://www.fec.gov/data/committee/${g.cmteId}/`} target="_blank" rel="noreferrer">
                          {titleCase(g.name)}
                        </a>
                        {g.connectedOrg && !/^(none|n\/a)$/i.test(g.connectedOrg.trim()) && <span className="sub">Connected to {titleCase(g.connectedOrg)}</span>}
                      </td>
                      <td className="n">{g.count}</td>
                      <td className="n">{money(g.total)}</td>
                      <td className="bar-col" aria-hidden="true">
                        <span className="hbar" style={{ width: `${Math.max(2, (g.total / max) * 100)}%` }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {t && (
            <div className="link-row">
              <a href={t.url} target="_blank" rel="noreferrer">
                The {t.cycle} campaign on fec.gov
              </a>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const KEEP = /^(PAC|LLC|LLP|USA|US|NRA|AFL-CIO|SEIU|UAW|IBEW|AT&T|CVS|UPS|3M|II|III|IV)$/;

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/(\s+|-|\()/)
    .map((w) => (KEEP.test(w.toUpperCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join('')
    .replace(/\b(Of|And|The|For|To|In|On)\b/g, (x, _y, i: number) => (i === 0 ? x : x.toLowerCase()));
}

/** Shortens a long title at a word boundary. */
function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '')}…`;
}
