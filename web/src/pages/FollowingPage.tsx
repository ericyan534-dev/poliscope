import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ordinal } from '../lib/format.ts';
import { readSaved, unsaveBill, type SavedBill } from '../lib/saved.ts';

/** Bills the visitor follows, kept in this browser only. */
export function FollowingPage() {
  const [list, setList] = useState<SavedBill[]>(() => readSaved());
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
          Press <strong>Follow this bill</strong> on any bill to keep it here. The list lives in this browser only. When you
          open a bill again, its status here updates, and a bill that has moved since you followed it is marked.
        </p>
      </header>
      {list.length === 0 ? (
        <section className="panel">
          <h2>You follow no bills yet</h2>
          <p className="law-text">
            Open a bill, for example the <Link to="/bill/119-hr-1">One Big Beautiful Bill Act</Link>, and press{' '}
            <strong>Follow this bill</strong> beside its title.
          </p>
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
                  {b.status !== b.statusWhenSaved && <strong className="moved"> · moved since you followed it</strong>}
                </span>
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
