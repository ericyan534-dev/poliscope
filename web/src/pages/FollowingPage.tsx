import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';
import { useLoad } from '../components/Load.tsx';
import { longDate, ordinal } from '../lib/format.ts';
import { readSaved, touchSaved, unsaveBill, type SavedBill } from '../lib/saved.ts';

type Latest = Record<string, { date: string; text: string } | null>;

/** Bills the visitor follows, kept in this browser only. */
export function FollowingPage() {
  const [list, setList] = useState<SavedBill[]>(() => readSaved());
  const ids = list.map((b) => b.id).join(',');
  // Check every followed bill's status once when the page opens, so "moved" is current without reopening each bill.
  const check = useLoad((sig) => (ids ? api.followed(ids.split(','), sig) : Promise.resolve({ bills: [] })), [ids]);
  const checked = check.state === 'loading' ? 'checking' : check.state === 'error' ? 'failed' : 'done';
  const latest: Latest = {};
  if (check.state === 'ok') for (const b of check.data.bills) if (b.found) latest[b.id] = b.latestAction;
  useEffect(() => {
    if (check.state !== 'ok') return;
    for (const b of check.data.bills) if (b.found) touchSaved({ id: b.id, status: b.status, title: b.title });
  }, [check]);
  useEffect(() => {
    const on = () => setList(readSaved());
    window.addEventListener('poliscope:saved', on);
    window.addEventListener('storage', on);
    return () => {
      window.removeEventListener('poliscope:saved', on);
      window.removeEventListener('storage', on);
    };
  }, []);
  return (
    <div className="wrap find">
      <header className="find-head">
        <h1>Bills you follow</h1>
        <p className="lede">
          Press <strong>Follow this bill</strong> on any bill to keep it here. The list lives in this browser only. Each
          time you open this page, PoliScope checks every bill’s status and marks the ones that have moved since you
          followed them.
        </p>
      </header>
      {list.length > 0 && (
        <p className="section-sub" aria-live="polite">
          {checked === 'checking'
            ? 'Checking the latest status of each bill…'
            : checked === 'failed'
              ? 'The status check could not reach PoliScope just now; the statuses shown are from your last visit.'
              : checked === 'done'
                ? `Checked ${list.length} ${list.length === 1 ? 'bill' : 'bills'} just now.`
                : ''}
        </p>
      )}
      {list.length === 0 ? (
        <section className="panel">
          <h2>You follow no bills yet</h2>
          <p className="law-text">
            Open a bill, for example the <Link to="/bill/119-hr-1">One Big Beautiful Bill Act</Link>, and press{' '}
            <strong>Follow this bill</strong> beside its title.
          </p>
          <p className="section-sub">A followed bill appears here like this, with a mark when it moves:</p>
          <div className="recent-card example-card" aria-label="Example of a followed bill">
            <span className="cit">H.R. 5376 · 117th Congress</span>
            <span className="title">Inflation Reduction Act of 2022</span>
            <span className="meta">
              Became law<strong className="moved"> · moved since you followed it</strong>
            </span>
            <span className="meta latest">Latest action, Aug 16, 2022: Became Public Law No: 117-169.</span>
          </div>
        </section>
      ) : (
        <ul className="member-cards">
          {list.map((b) => (
            <li key={b.id} className="follow-card">
              <Link to={`/bill/${b.id}`} className="recent-card">
                <span className="cit">
                  {b.citation} · {ordinal(b.congress)} Congress
                </span>
                <span className="title">{b.title}</span>
                <span className="meta">
                  {b.status}
                  {(b.status !== b.statusWhenSaved || (latest[b.id]?.date ?? '') > new Date(b.savedAt).toISOString().slice(0, 10)) && (
                    <strong className="moved"> · moved since you followed it</strong>
                  )}
                </span>
                {latest[b.id] && (
                  <span className="meta latest">
                    Latest action, {longDate(latest[b.id]!.date)}: {latest[b.id]!.text}
                  </span>
                )}
              </Link>
              <button type="button" className="chip unfollow" onClick={() => unsaveBill(b.id)} aria-label={`Stop following ${b.citation}`}>
                Stop following
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
