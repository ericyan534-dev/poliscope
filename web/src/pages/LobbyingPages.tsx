import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { Ld203Summary, OrgProfile } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { FindForm } from '../components/FindForm.tsx';
import { Failure, Loading, useLoad } from '../components/Load.tsx';
import { money, num } from '../lib/format.ts';

const THIS_YEAR = new Date().getFullYear();

/** Find an organisation that hired lobbyists or lobbied for itself. */
export function LobbyingPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  return (
    <div className="wrap find">
      <header className="find-head">
        <h1>Who lobbies Congress</h1>
        <p className="lede">
          Look up a company, trade group or union by name. Its page shows what it lobbied on each year from the reports filed
          under the Lobbying Disclosure Act since 1999, the bills those reports name and the firms it hired.
        </p>
        <FindForm
          key={q}
          id="org-q"
          label="Organisation name"
          placeholder="An organisation, such as Pfizer or National Rifle Association"
          initial={q}
          onFind={(v) => setParams({ q: v })}
        />
      </header>
      {q ? (
        <OrgResults q={q} />
      ) : (
        <section className="panel">
          <h2>Start from a bill</h2>
          <p className="law-text">
            Every bill’s <strong>Lobbying and money</strong> tab lists the clients whose reports name it. Try the{' '}
            <Link to="/bill/118-hr-7521/money">TikTok bill, H.R. 7521</Link> or the{' '}
            <Link to="/bill/117-hr-4346/money">CHIPS and Science Act</Link>.
          </p>
        </section>
      )}
    </div>
  );
}

function OrgResults({ q }: { q: string }) {
  const r = useLoad((s) => api.orgs(q, s), [q]);
  if (r.state === 'loading') return <Loading what="Searching lobbying clients at lda.gov…" />;
  if (r.state === 'error') return <Failure message={r.message} onRetry={r.retry} />;
  if (r.data.hits.length === 0) {
    return (
      <section className="panel">
        <h2>No lobbying client matches “{q}”</h2>
        <p className="law-text">Clients are filed under their legal names. Try a shorter part of the name, such as one word.</p>
      </section>
    );
  }
  return (
    <ul className="member-cards">
      {r.data.hits.map((h) => (
        <li key={h.name}>
          <Link to={`/org?name=${encodeURIComponent(h.name)}`} className="recent-card">
            <span className="cit">
              <span className="bullet fill c-lobby" aria-hidden="true" />
              Lobbying client{h.state ? `, ${h.state}` : ''}
            </span>
            <span className="title">{h.name}</span>
            <span className="meta">
              {h.description ? h.description.slice(0, 120) : `${h.ids.length} ${h.ids.length === 1 ? 'registration' : 'registrations'} at lda.gov`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Four-year spans from this year back to 1999, plus the span being shown if it is another. */
function spans(from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  for (let t = THIS_YEAR; t >= 1999; t -= 4) out.push([Math.max(1999, t - 3), t]);
  if (!out.some(([f, t]) => f === from && t === to)) out.unshift([from, to]);
  return out;
}

/** One organisation's lobbying across years. */
export function OrgPage() {
  const [params, setParams] = useSearchParams();
  const name = params.get('name') ?? '';
  const fromBill = params.get('bill');
  const to = Math.min(THIS_YEAR, Number(params.get('to')) || THIS_YEAR);
  const from = Math.max(1999, Number(params.get('from')) || to - 3);
  const r = useLoad((s) => api.org(name, from, to, s), [name, String(from), String(to)]);
  const setSpan = (f: number, t: number) =>
    setParams({ name, from: String(f), to: String(t), ...(fromBill ? { bill: fromBill } : {}) }, { replace: true });
  return (
    <div className="wrap">
      <header className="bill-head member-head">
        <p className="cit">
          <span className="roundel r-lobby" aria-hidden="true">
            L
          </span>
          Lobbying client
        </p>
        <h1>{r.state === 'ok' ? r.data.name : name}</h1>
        {fromBill && citationOf(fromBill) && (
          <p>
            <Link to={`/bill/${fromBill}/money`} className="strong-link back-link">
              Back to {citationOf(fromBill)} and who lobbied on it
            </Link>
          </p>
        )}
        <label className="area-pick">
          Years
          <select value={`${from}-${to}`} onChange={(e) => setSpan(...(e.target.value.split('-').map(Number) as [number, number]))}>
            {spans(from, to).map(([f, t]) => (
              <option key={f} value={`${f}-${t}`}>
                {f} to {t}
              </option>
            ))}
          </select>
        </label>
      </header>
      {r.state === 'loading' ? (
        <Loading what={`Reading every lobbying report filed for this client from ${from} to ${to}…`} reserve={900} />
      ) : r.state === 'error' ? (
        <Failure message={r.message} onRetry={r.retry} />
      ) : (
        <OrgBody p={r.data} onRetry={r.retry} />
      )}
    </div>
  );
}

function OrgBody({ p, onRetry }: { p: OrgProfile; onRetry: () => void }) {
  if (p.filingCount === 0) {
    return (
      <section className="panel">
        <h2>No reports in these years</h2>
        <p className="law-text">
          No lobbying report filed from {p.years.at(-1)} to {p.years[0]} names {p.name} as the client. Try the four years
          before.
        </p>
      </section>
    );
  }
  const maxIssue = p.issues[0]?.count ?? 1;
  return (
    <>
      {!p.complete && (
        <p className="ledger-note">
          lda.gov sent only part of these reports in time; the rest are still on their way.{' '}
          <button type="button" className="chip retry" onClick={onRetry}>
            Load the rest
          </button>
        </p>
      )}
      <div className="overview">
        <section className="panel" aria-labelledby="bills-title">
          <h2 id="bills-title">Bills its reports name</h2>
          {p.bills.length === 0 ? (
            <p className="law-text">Its reports describe issues in general terms and name no bill by number.</p>
          ) : (
            <>
              <p className="ledger-note">Bill numbers written in the reports’ issue descriptions, most often named first.</p>
              <ul className="plain-list">
                {p.bills.map((b) => (
                  <li key={b.id}>
                    <Link to={`/bill/${b.id}/money`}>{b.citation ?? b.id}</Link>
                    {b.title && <span className="title-line">{b.title}</span>}
                    <span className="sub">
                      Named in {num(b.filings)} {b.filings === 1 ? 'activity' : 'activities'}, {b.years.join(', ')}
                      {b.matched === false ? '. The reports give the number without its title, so check the match' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <div className="stack">
          <section className="panel" aria-labelledby="years-title">
            <h2 id="years-title">Reports by year</h2>
            <div className="table-wrap">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Year</th>
                    <th className="n">Reports</th>
                    <th className="n">Amount reported</th>
                  </tr>
                </thead>
                <tbody>
                  {p.byYear.map((y) => (
                    <tr key={y.year}>
                      <td>{y.year}</td>
                      <td className="n">{num(y.filings)}</td>
                      <td className="n">{money(y.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="ledger-note">
              A firm reports its income from the client and the client reports its own lobbying expenses, so the two can
              overlap within a year.
            </p>
          </section>
          <section className="panel" aria-labelledby="firms-title">
            <h2 id="firms-title">Who filed</h2>
            <ul className="plain-list">
              {p.registrants.map((r) => (
                <li key={r.name}>
                  {r.name}
                  <span className="sub">
                    {num(r.filings)} {r.filings === 1 ? 'report' : 'reports'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="panel" aria-labelledby="issues-title">
            <h2 id="issues-title">Issues</h2>
            <ul className="issue-bars">
              {p.issues.map((i) => (
                <li key={i.issue}>
                  <span>{i.issue}</span>
                  <span className="hbar lobby" style={{ width: `${Math.max(4, (i.count / maxIssue) * 100)}%` }} aria-hidden="true" />
                  <span className="n">{num(i.count)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <section className="panel" aria-labelledby="recent-title">
        <h2 id="recent-title">Latest reports</h2>
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Period</th>
                <th>Filed by</th>
                <th className="n">Amount</th>
                <th>Report</th>
              </tr>
            </thead>
            <tbody>
              {p.recent.map((f) => (
                <tr key={f.url}>
                  <td>
                    {f.period.replace(/\s*\(.*\)$/, '')} {f.year}
                  </td>
                  <td>{f.registrant}</td>
                  <td className="n">{f.amount === null ? 'Under $5,000 or none' : money(f.amount)}</td>
                  <td>
                    <a href={f.url} target="_blank" rel="noreferrer" aria-label={`Report for ${f.period} ${f.year} by ${f.registrant} at lda.gov`}>
                      lda.gov
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** A lobbying firm's LD-203 reports: the campaign contributions it and its lobbyists disclosed. */
export function FirmPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const year = Math.min(THIS_YEAR, Math.max(2008, Number(params.get('year')) || THIS_YEAR - 1));
  const r = useLoad((s) => api.firm(Number(id), year, s), [id, String(year)]);
  const yrs = useLoad((s) => api.firmYears(Number(id), s), [id]);
  // Ten first in each list, so the page stays a few swipes long; the rest one tap away.
  const [allPayees, setAllPayees] = useState(false);
  const [allFilers, setAllFilers] = useState(false);
  const years = yrs.state === 'ok' ? yrs.data.years : null;
  return (
    <div className="wrap">
      <header className="bill-head member-head firm-head">
        <p className="cit">
          <span className="roundel r-money" aria-hidden="true">
            $
          </span>
          Lobbying firm’s contribution reports
        </p>
        <h1>{r.state === 'ok' && r.data.registrant ? r.data.registrant : 'Lobbying firm'}</h1>
        <p className="lede-small">
          Twice a year every registered lobbying firm, and each of its lobbyists, files an LD-203 report listing the
          contributions they made to candidates, PACs and events honouring members of Congress.
        </p>
        <div className="filters year-row" role="group" aria-label="Year">
          {/* The last eight years are always drawn, so the row keeps its shape; a year with no reports is greyed. */}
          {[...Array.from({ length: 8 }, (_, i) => THIS_YEAR - i), ...(year < THIS_YEAR - 7 ? [year] : [])].map((y) => {
            const empty = years !== null && !years.some((x) => x.year === y);
            return (
              <button
                key={y}
                type="button"
                className="chip"
                aria-pressed={y === year}
                disabled={empty && y !== year}
                title={empty ? `No contribution reports for ${y}` : undefined}
                onClick={() => setParams({ year: String(y) }, { replace: true })}
              >
                {y}
              </button>
            );
          })}
        </div>
        <p className="section-sub">A year in grey has no contribution reports from this firm.</p>
      </header>
      {r.state === 'loading' ? (
        <Loading what={`Reading the firm’s ${year} contribution reports at lda.gov…`} reserve={700} />
      ) : r.state === 'error' ? (
        <Failure message={r.message} onRetry={r.retry} />
      ) : r.data.reports === 0 ? (
        <section className="panel">
          <h2>No reports for {year}</h2>
          <p className="law-text">The firm filed no LD-203 report for {year}. Pick another year.</p>
        </section>
      ) : (
        <section className="panel" aria-labelledby="payees-title">
          <h2 id="payees-title">Who they gave to in {year}</h2>
          <p className="change-sentence">
            {r.data.reportsWithContributions === 0
              ? `None of the firm’s ${num(r.data.reports)} reports for ${year} lists a contribution.`
              : `${num(r.data.reportsWithContributions)} of ${num(r.data.reports)} reports for ${year} list contributions. Together they list ${num(r.data.contributions)} contributions totalling ${money(r.data.total)}.`}
            {r.data.complete ? '' : ' lda.gov did not send every report in time, so this covers the ones that arrived.'}
            {!r.data.complete && (
              <button type="button" className="chip retry" onClick={r.retry}>
                Load the rest
              </button>
            )}
          </p>
          {r.data.payees.length > 0 && (
            <div className="table-wrap">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Paid to</th>
                    <th>Honoree the filing names</th>
                    <th className="n">Contributions</th>
                    <th className="n">Amount reported</th>
                  </tr>
                </thead>
                <tbody>
                  {(allPayees ? r.data.payees : r.data.payees.slice(0, 10)).map((p) => (
                    <tr key={p.payee}>
                      <td>
                        <a href={p.reportUrl} target="_blank" rel="noreferrer" aria-label={`A report listing ${p.payee} at lda.gov`}>
                          {p.payee}
                        </a>
                      </td>
                      <td>
                        {p.honorees.join('; ') || <span className="sub">None named</span>}
                        {(p.members ?? []).map((m) => (
                          <span key={m.bioguide} className="sub">
                            <Link to={`/member/${m.bioguide}`}>{m.name}’s page</Link>
                          </span>
                        ))}
                      </td>
                      <td className="n">{num(p.count)}</td>
                      <td className="n">{money(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {r.data.payees.length > 10 && (
            <button type="button" className="chip show-all" onClick={() => setAllPayees((v) => !v)}>
              {allPayees ? 'Show the first ten' : `Show all ${r.data.payees.length} payees`}
            </button>
          )}
          {r.data.payees.length === 25 && allPayees && <p className="ledger-note">These are the firm’s 25 largest payees.</p>}
          <div className="link-row">
            <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(firmCsv(r.data))}`} download={`ld203-${id}-${year}.csv`}>
              Download these payees (CSV)
            </a>
          </div>
          {r.data.filers.length > 1 && (
            <>
              <h3 className="mini-head">Who in the firm gave</h3>
              <div className="table-wrap">
                <table className="ledger">
                  <thead>
                    <tr>
                      <th>Filed by</th>
                      <th className="n">Contributions</th>
                      <th className="n">Amount reported</th>
                      <th>Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(allFilers ? r.data.filers : r.data.filers.slice(0, 10)).map((f) => (
                      <tr key={f.filer}>
                        <td>{f.filer}</td>
                        <td className="n">{num(f.count)}</td>
                        <td className="n">{money(f.total)}</td>
                        <td>
                          <a href={f.reportUrl} target="_blank" rel="noreferrer" aria-label={`${f.filer}’s report at lda.gov`}>
                            lda.gov
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.data.filers.length > 10 && (
                <button type="button" className="chip show-all" onClick={() => setAllFilers((v) => !v)}>
                  {allFilers ? 'Show the first ten' : `Show all ${r.data.filers.length} filers`}
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function firmCsv(d: Ld203Summary): string {
  const q = (x: string) => `"${x.replace(/"/g, '""')}"`;
  const rows = d.payees.map((p) => [q(p.payee), q(p.honorees.join('; ')), String(p.count), p.total.toFixed(2), q(p.reportUrl)].join(','));
  return [`# LD-203 contributions reported by ${d.registrant} for ${d.year}, from lda.gov`, 'payee,honorees,contributions,total,report', ...rows].join('\n');
}

const CITE: Record<string, string> = {
  hr: 'H.R.',
  s: 'S.',
  hjres: 'H.J.Res.',
  sjres: 'S.J.Res.',
  hres: 'H.Res.',
  sres: 'S.Res.',
  hconres: 'H.Con.Res.',
  sconres: 'S.Con.Res.',
};

/** "117-hr-5376" to "H.R. 5376"; null for anything else. */
function citationOf(id: string): string | null {
  const m = /^(\d{3})-([a-z]+)-(\d+)$/.exec(id);
  return m && CITE[m[2]!] ? `${CITE[m[2]!]} ${m[3]}` : null;
}
