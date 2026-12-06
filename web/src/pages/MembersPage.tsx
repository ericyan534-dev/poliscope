import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { STATES, stateCode } from '../../../shared/states.ts';
import { api, type MemberHit } from '../api.ts';
import { FindForm } from '../components/FindForm.tsx';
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
  return (
    <div className="wrap find">
      <header className="find-head">
        <h1>Find a member of Congress</h1>
        <p className="lede">
          Enter your address to find your two senators and your representative, or type a state or a name. Each member’s
          page lists the bills they sponsored, how they voted, their committees and the money behind their campaigns.
        </p>
        <AddressLookup />
        <p className="or-line">Or look up a state or any member since 2003 by name</p>
        <FindForm key={q} id="member-q" label="State or name" placeholder="Massachusetts, or a name such as Warren" initial={q} onFind={(v) => setParams({ q: v })}>
          <datalist id="member-q-list">
            {Object.values(STATES).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </FindForm>
      </header>
      {q ? <Results q={q} /> : <StatePicker />}
    </div>
  );
}

type Lookup =
  | { state: 'idle' }
  | { state: 'busy' }
  | { state: 'error'; message: string }
  | { state: 'none' }
  | { state: 'ok'; matchedAddress: string; st: string; district: string; members: MemberHit[] };

/** Address to district through the Census Bureau's geocoder. The address is sent once and kept nowhere. */
function AddressLookup() {
  const [text, setText] = useState('');
  const [r, setR] = useState<Lookup>({ state: 'idle' });
  return (
    <section className="address" aria-labelledby="address-title">
      <h2 id="address-title" className="sr-only">
        Find your members by address
      </h2>
      <form
        className="find-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim().length < 6) return;
          setR({ state: 'busy' });
          try {
            const d = await api.district(text.trim());
            setR(d.found ? { state: 'ok', matchedAddress: d.matchedAddress, st: d.state, district: d.district, members: d.members } : { state: 'none' });
          } catch (err) {
            setR({ state: 'error', message: err instanceof Error ? err.message : 'The address lookup failed.' });
          }
        }}
      >
        <label htmlFor="address-q" className="sr-only">
          Street address
        </label>
        <input
          id="address-q"
          type="text"
          autoComplete="street-address"
          placeholder="Street address, city and state, such as 24 Beacon St, Boston, MA"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn" type="submit" disabled={r.state === 'busy'}>
          {r.state === 'busy' ? 'Finding…' : 'Find mine'}
        </button>
      </form>
      <p className="section-sub">
        Your address goes to the US Census Bureau’s geocoder to find your district, and PoliScope keeps no copy of it.
      </p>
      <div aria-live="polite">
        {r.state === 'error' && <Failure message={r.message} />}
        {r.state === 'none' && (
          <p className="change-sentence">The Census Bureau found no match for that address. Check the street number and add the ZIP code.</p>
        )}
        {r.state === 'ok' && (
          <div className="member-group">
            <p className="change-sentence">
              {r.matchedAddress} is in {STATES[r.st]}
              {r.district === '0' ? ', which elects one representative at large' : `’s ${ordinal(Number(r.district))} district`}{' '}
              of the 119th Congress. Some states have new district lines for the 2026 election.
            </p>
            <ul className="member-cards">
              {r.members.map((m) => (
                <li key={m.bioguide}>
                  <Link to={`/member/${m.bioguide}`} className="recent-card">
                    <span className="cit">
                      <span className={`bullet fill c-${m.chamber === 'Senate' ? 'senate' : 'house'}`} aria-hidden="true" />
                      {seatLine(m)}
                    </span>
                    <span className="title">{m.name}</span>
                    <span className="meta">{m.party ?? 'Party unrecorded'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function StatePicker() {
  return (
    <details className="panel state-list">
      <summary>
        <h2>Or pick a state from the list</h2>
      </summary>
      <ul className="state-grid">
        {Object.entries(STATES).map(([code, name]) => (
          <li key={code}>
            <Link to={`/members?q=${code}`}>{name}</Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Results({ q }: { q: string }) {
  const r = useLoad((s) => api.members(q, s), [q]);
  const state = stateCode(q);
  if (r.state === 'loading') return <Loading what="Looking up members…" />;
  if (r.state === 'error') return <Failure message={r.message} onRetry={r.retry} />;
  const hits = r.data.hits;
  if (hits.length === 0) {
    return (
      <section className="panel">
        <h2>No member matches “{q}”</h2>
        <p className="law-text">PoliScope knows the members who have served since the 108th Congress, in 2003. Try a last name or a state.</p>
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
