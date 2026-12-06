import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { STATES, stateCode } from '../../../shared/states.ts';
import { api, type MemberHit } from '../api.ts';
import { Failure, Loading, useLoad } from '../components/Load.tsx';
import { ordinal } from '../lib/format.ts';

function seatLine(m: MemberHit): string {
  if (m.chamber === 'Senate') return `Senator, ${STATES[m.state ?? ''] ?? m.state}`;
  if (m.district === '0') return `Representative, ${m.state} at large`;
  return `Representative, ${m.state}’s ${ordinal(Number(m.district))} district`;
}

export function MembersPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  return (
    <div className="wrap find">
      <header className="find-head">
        <h1>Find a member of Congress</h1>
        <p className="lede">
          Type your state to see who represents it today, or a name to find any member who has served since 2013. Each
          member’s page lists the bills they sponsored, their committees and the money behind their campaigns.
        </p>
        <form
          className="find-form"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim().length >= 2) setParams({ q: text.trim() });
          }}
        >
          <label htmlFor="member-q" className="sr-only">
            State or name
          </label>
          <input
            id="member-q"
            type="search"
            list="state-names"
            placeholder="Massachusetts, or a name such as Warren"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
          <datalist id="state-names">
            {Object.values(STATES).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <button className="btn" type="submit">
            Find
          </button>
        </form>
      </header>
      {q ? <Results q={q} /> : <StatePicker />}
    </div>
  );
}

function StatePicker() {
  return (
    <section className="panel" aria-labelledby="states-title">
      <h2 id="states-title">Or pick a state</h2>
      <ul className="state-grid">
        {Object.entries(STATES).map(([code, name]) => (
          <li key={code}>
            <Link to={`/members?q=${code}`}>{name}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Results({ q }: { q: string }) {
  const r = useLoad((s) => api.members(q, s), [q]);
  const state = stateCode(q);
  if (r.state === 'loading') return <Loading what="Looking up members…" />;
  if (r.state === 'error') return <Failure message={r.message} />;
  const hits = r.data.hits;
  if (hits.length === 0) {
    return (
      <section className="panel">
        <h2>No member matches “{q}”</h2>
        <p className="law-text">PoliScope knows the members who have served since the 113th Congress, in 2013. Try a last name or a state.</p>
      </section>
    );
  }
  const senate = hits.filter((h) => h.chamber === 'Senate');
  const house = hits.filter((h) => h.chamber !== 'Senate');
  const list = (rows: MemberHit[]) => (
    <ul className="member-cards">
      {rows.map((m) => (
        <li key={m.bioguide}>
          <Link to={`/member/${m.bioguide}`} className="recent-card">
            <span className="cit">
              <span className={`bullet fill c-${m.chamber === 'Senate' ? 'senate' : 'house'}`} aria-hidden="true" />
              {seatLine(m)}
            </span>
            <span className="title">{m.name}</span>
            <span className="meta">
              {m.party ?? 'Party unrecorded'}
              {m.current ? '' : ' · former member'}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <div>
      <p className="section-sub" aria-live="polite">
        {state ? `${STATES[state]} sends ${senate.length} senators and ${house.length} representatives to the 119th Congress.` : `${hits.length} members match “${q}”.`}
      </p>
      {senate.length > 0 && (
        <section aria-labelledby="sen-title" className="member-group">
          <h2 id="sen-title">Senate</h2>
          {list(senate)}
        </section>
      )}
      {house.length > 0 && (
        <section aria-labelledby="house-title" className="member-group">
          <h2 id="house-title">House</h2>
          {list(house)}
        </section>
      )}
    </div>
  );
}
