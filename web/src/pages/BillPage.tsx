import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom';
import type {
  BillDetail,
  ChangedSection,
  InfluenceReport,
  SectionDiff,
  VersionChange,
  VersionsReport,
} from '../../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { Thread } from '../components/Thread.tsx';
import { longDate, memberLine, money, ordinal } from '../lib/format.ts';

type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error'; message: string };

/** Loads data for a set of keys; a result for older keys reads as loading, so nothing stale shows. */
function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, deps: string[]): Load<T> {
  const key = deps.join('|');
  const [s, setS] = useState<{ key: string; value: Load<T> } | null>(null);
  useEffect(() => {
    const c = new AbortController();
    fn(c.signal).then(
      (data) => setS({ key, value: { state: 'ok', data } }),
      (err: Error) => {
        if (err.name !== 'AbortError') {
          setS({ key, value: { state: 'error', message: err instanceof ApiError ? err.message : 'Something went wrong.' } });
        }
      },
    );
    return () => c.abort();
    // fn closes over the same keys that make up `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return s && s.key === key ? s.value : { state: 'loading' };
}

function Failure({ message }: { message: string }) {
  return (
    <div className="error" role="alert">
      <strong>This part could not load</strong>
      {message}
    </div>
  );
}

function Loading({ what }: { what: string }) {
  return (
    <div>
      <p className="answer-mode">{what}</p>
      <div className="skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

export function BillPage() {
  const { id = '', tab = 'overview' } = useParams();
  const bill = useLoad((s) => api.bill(id, s), [id]);

  if (bill.state === 'loading') {
    return (
      <div className="wrap" style={{ paddingTop: 32 }}>
        <Loading what="Reading the bill’s status file on GovInfo…" />
      </div>
    );
  }
  if (bill.state === 'error') {
    return (
      <div className="wrap empty">
        <Failure message={bill.message} />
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
        <dl className="facts">
          <div>
            <dt>Sponsor</dt>
            <dd>{memberLine(b.sponsor)}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              {b.status}
              {b.law ? <span className="nowrap">, Pub.&nbsp;L.&nbsp;{b.law}</span> : ''}
            </dd>
          </div>
          <div>
            <dt>Introduced</dt>
            <dd>{longDate(b.introduced)}</dd>
          </div>
          <div>
            <dt>Cosponsors</dt>
            <dd>{b.cosponsorCount}</dd>
          </div>
        </dl>
      </header>
      <nav className="tabs" aria-label="Bill record">
        <NavLink to={`/bill/${b.id}`} end>
          Overview
        </NavLink>
        <NavLink to={`/bill/${b.id}/versions`}>Versions ({b.versions.length})</NavLink>
        <NavLink to={`/bill/${b.id}/money`}>
          <span className="wide-only">Lobbying and money</span>
          <span className="narrow-only">Money</span>
        </NavLink>
      </nav>
      <div className="tab-body">
        {tab === 'versions' ? <Versions bill={b} /> : tab === 'money' ? <Money bill={b} /> : <Overview bill={b} />}
      </div>
      <Thread key={b.id} billId={b.id} billCitation={b.citation} />
    </div>
  );
}

function Overview({ bill: b }: { bill: BillDetail }) {
  const [all, setAll] = useState(false);
  const actions = [...b.actions].reverse();
  const shown = all ? actions : actions.slice(0, 8);
  return (
    <div className="prose-grid">
      <section className="prose">
        <p className="label">
          <span className="no">1</span>
          <span>Summary by the Congressional Research Service</span>
        </p>
        {b.summary ? (
          b.summary.split('\n').map((p, i) => <p key={i}>{p}</p>)
        ) : (
          <p>The Congressional Research Service has yet to publish a summary of this bill.</p>
        )}
        <p>
          <a href={b.summaryUrl} target="_blank" rel="noreferrer">
            Read the summary on Congress.gov ↗
          </a>
        </p>
      </section>
      <section style={{ marginTop: 32 }}>
        <p className="label">
          <span className="no">2</span>
          <span>Action history, latest first</span>
          {b.source.freshness && <span className="hint">{b.source.freshness}</span>}
        </p>
        <ol className="actions-list">
          {shown.map((a, i) => (
            <li key={i}>
              <time dateTime={a.date}>{a.date}</time>
              <span>
                {a.text}
                {a.vote && (
                  <>
                    {' '}
                    <a href={a.vote.url} target="_blank" rel="noreferrer">
                      Roll call {a.vote.roll} ↗
                    </a>
                  </>
                )}
              </span>
            </li>
          ))}
        </ol>
        {actions.length > 8 && (
          <button className="btn-quiet" type="button" style={{ marginTop: 12 }} onClick={() => setAll((v) => !v)}>
            {all ? 'Show the latest eight actions' : `Show all ${actions.length} actions`}
          </button>
        )}
        <p style={{ fontSize: 'var(--t-15)' }}>
          <a href={b.actionsUrl} target="_blank" rel="noreferrer">
            All actions on Congress.gov ↗
          </a>{' '}
          ·{' '}
          <a href={b.source.billStatusUrl} target="_blank" rel="noreferrer">
            Status file on GovInfo ↗
          </a>
        </p>
      </section>
    </div>
  );
}

function Versions({ bill }: { bill: BillDetail }) {
  const [params, setParams] = useSearchParams();
  const report = useLoad((s) => api.versions(bill.id, s), [bill.id]);
  const open = params.get('change');
  if (bill.versions.length === 0) {
    return <p className="prose">GovInfo has published no text of this bill yet.</p>;
  }
  if (report.state === 'loading') return <Loading what={`Reading ${bill.versions.length} text versions from GovInfo and comparing them…`} />;
  if (report.state === 'error') return <Failure message={report.message} />;
  const r: VersionsReport = report.data;
  return (
    <ol className="versions" aria-label="Text versions">
      {r.versions.map((v, i) => {
        const change = r.changes.find((c) => c.to === v.code);
        const key = change ? `${change.from}..${change.to}` : '';
        return (
          <li key={v.code}>
            {change && (
              <ChangeRow
                change={change}
                open={open === key}
                onToggle={() => {
                  const next = new URLSearchParams(params);
                  if (open === key) next.delete('change');
                  else next.set('change', key);
                  next.delete('sec');
                  setParams(next, { replace: true });
                }}
                billId={bill.id}
              />
            )}
            <div className="version">
              <time dateTime={v.date ?? undefined}>{v.date ?? 'No date on file'}</time>
              <span>
                <span className="vlabel">{v.label}</span>
                <span className="row-sub">
                  Version {i + 1} of {r.versions.length}
                  {change ? ` · ${change.sectionsTo} sections` : r.changes[0] ? ` · ${r.changes[0].sectionsFrom} sections` : ''}
                </span>
              </span>
              <a href={v.url} target="_blank" rel="noreferrer">
                GovInfo ↗
              </a>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ChangeRow({
  change: c,
  open,
  onToggle,
  billId,
}: {
  change: VersionChange;
  open: boolean;
  onToggle: () => void;
  billId: string;
}) {
  const total = c.counts.added + c.counts.removed + c.counts.changed;
  return (
    <div className="change">
      <p className="change-title">
        From {c.fromLabel} to {c.toLabel}
      </p>
      <div className="counts">
        <span className="add">+{c.counts.added} added</span>
        <span className="del">−{c.counts.removed} removed</span>
        <span className="chg">~{c.counts.changed} changed</span>
        <span className="same">={c.counts.unchanged} unchanged</span>
      </div>
      {(c.between.length > 0 || c.amendmentsAdopted.length > 0) && (
        <ul className="between">
          {c.between
            .filter((a) => a.vote || /Passed|Became|agreed/i.test(a.text))
            .slice(0, 3)
            .map((a, i) => (
              <li key={i}>
                <span className="typed">{a.date}</span> {a.text}
              </li>
            ))}
          {c.amendmentsAdopted.length > 0 && (
            <li>
              Amendments adopted in between: {c.amendmentsAdopted.length}, including{' '}
              <a href={c.amendmentsAdopted[0]!.url} target="_blank" rel="noreferrer">
                {c.amendmentsAdopted[0]!.label}
              </a>
              {c.amendmentsAdopted[0]!.sponsor ? ` by ${c.amendmentsAdopted[0]!.sponsor}` : ''}
            </li>
          )}
        </ul>
      )}
      {total > 0 && (
        <button className="btn-quiet" type="button" aria-expanded={open} onClick={onToggle}>
          {open ? 'Close the section list' : total === 1 ? 'Read the changed section' : `Read the ${total} changed sections`}
        </button>
      )}
      {open && <Sections change={c} billId={billId} />}
    </div>
  );
}

const FILTERS: { id: 'all' | ChangedSection['status']; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'changed', label: 'Changed' },
  { id: 'added', label: 'Added' },
  { id: 'removed', label: 'Removed' },
];

function Sections({ change: c, billId }: { change: VersionChange; billId: string }) {
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [text, setText] = useState('');
  const sec = params.get('sec');
  const list = useMemo(
    () =>
      c.sections.filter(
        (s) =>
          (filter === 'all' || s.status === filter) &&
          (!text || `${s.num} ${s.heading} ${s.path}`.toLowerCase().includes(text.toLowerCase())),
      ),
    [c.sections, filter, text],
  );
  return (
    <div className="sections-panel">
      <div className="filters" role="group" aria-label="Filter sections">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="btn-quiet" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        <input
          type="search"
          placeholder="Filter by heading or number"
          aria-label="Filter sections by heading or number"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <ul className="sec-list">
        {list.slice(0, 300).map((s) => (
          <li key={`${s.status}-${s.key}`}>
            <button
              type="button"
              aria-pressed={sec === s.key}
              onClick={() => {
                const next = new URLSearchParams(params);
                next.set('sec', s.key);
                setParams(next, { replace: true });
              }}
            >
              <span className="num">§ {s.num || '—'}</span>
              <span>
                {s.heading || 'Untitled section'}
                <span className="path">{s.path}</span>
              </span>
              <span className="tag" data-s={s.status}>
                {s.status === 'changed' ? `+${s.wordsAdded ?? 0} −${s.wordsRemoved ?? 0} words` : s.status}
              </span>
            </button>
          </li>
        ))}
        {list.length === 0 && <li style={{ padding: 12 }}>No section matches this filter.</li>}
      </ul>
      {sec && <DiffView billId={billId} from={c.from} to={c.to} sectionKey={sec} />}
    </div>
  );
}

function DiffView({ billId, from, to, sectionKey }: { billId: string; from: string; to: string; sectionKey: string }) {
  const d = useLoad((s) => api.diff(billId, from, to, sectionKey, s), [billId, from, to, sectionKey]);
  if (d.state === 'loading') return <div className="diff"><Loading what="Comparing the section word by word…" /></div>;
  if (d.state === 'error') return <div className="diff"><Failure message={d.message} /></div>;
  const diff: SectionDiff = d.data;
  return (
    <section className="diff" aria-label={`Changes to ${diff.heading}`}>
      <h4>{diff.heading}</h4>
      <div className="links">
        <span>
          <del>struck</del> text left the bill; <ins>marked</ins> text entered it.
        </span>
        <a href={diff.fromUrl} target="_blank" rel="noreferrer">
          Earlier text on GovInfo ↗
        </a>
        <a href={diff.toUrl} target="_blank" rel="noreferrer">
          Later text on GovInfo ↗
        </a>
      </div>
      <div className="diff-text" tabIndex={0}>
        {diff.ops.map((o, i) => {
          const text = breakAtEnumerators(o.text);
          return o.op === 'eq' ? <span key={i}>{text}</span> : o.op === 'ins' ? <ins key={i}>{text}</ins> : <del key={i}>{text}</del>;
        })}
      </div>
    </section>
  );
}

function Money({ bill }: { bill: BillDetail }) {
  const inf = useLoad((s) => api.influence(bill.id, s), [bill.id]);
  if (inf.state === 'loading') return <Loading what="Searching Senate lobbying reports and FEC records…" />;
  if (inf.state === 'error') return <Failure message={inf.message} />;
  const r: InfluenceReport = inf.data;
  const l = r.lobbying;
  return (
    <div>
      <p className="label">
        <span className="no">1</span>
        <span>Lobbying reports that name {bill.citation}</span>
        <span className="hint">
          {l.available ? `${l.filingCount} reports filed in ${l.years.join(' and ')}, from lda.gov` : ''}
        </span>
      </p>
      {!l.available ? (
        <Failure message={l.note ?? 'The lobbying database did not answer.'} />
      ) : l.clients.length === 0 ? (
        <p className="prose">
          None of the lobbying reports filed in {l.years.join(' or ')} name {bill.citation} in their issue descriptions.
        </p>
      ) : (
        <>
          <p className="ledger-note">
            Sums are the income or expenses as filed. An outside firm reports its income from a client and a client
            lobbying for itself reports its expenses, so the two can overlap; each figure covers every issue on its
            filing, this bill among them.
          </p>
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Client</th>
                <th>Filed by</th>
                <th className="n">Reports</th>
                <th className="n">Sum as filed</th>
                <th>Filings</th>
              </tr>
            </thead>
            <tbody>
              {l.clients.map((c) => (
                <tr key={c.client}>
                  <td>{c.client}</td>
                  <td>{c.registrants.join('; ')}</td>
                  <td className="n">{c.filings.length}</td>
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
        </>
      )}

      <p className="label" style={{ marginTop: 36 }}>
        <span className="no">2</span>
        <span>Campaign money raised by the sponsor and cosponsors, {r.finance.cycle} cycle</span>
        <span className="hint">From the Federal Election Commission</span>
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
            {r.finance.rows.map((row) => (
              <tr key={row.member.bioguideId}>
                <td>
                  {row.member.name}
                  <span className="sub">
                    {row.role} · {row.member.party}-{row.member.state}
                    {row.member.district ? `-${row.member.district}` : ''}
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
                      fec.gov ↗
                    </a>
                  ) : (
                    <span className="sub">No FEC candidate id on record</span>
                  )}
                  {row.source !== 'none' && <span className="sub">{row.source}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Starts a new line at each subsection marker, "(a)", "(1)", "(A)", "(ii)", so a long section reads like the bill. */
function breakAtEnumerators(text: string): string {
  return text.replace(/ (?=\((?:[a-z]{1,4}|[0-9]{1,3}|[A-Z]{1,3})\) )/g, '\n');
}
