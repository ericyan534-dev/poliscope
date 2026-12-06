import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RollCall } from '../../../shared/types.ts';
import { STATES, stateCode } from '../../../shared/states.ts';
import { longDate } from '../lib/format.ts';

const PARTY: Record<string, string> = { D: 'Democrats', R: 'Republicans', I: 'Independents', ID: 'Independents' };
const CAST = ['Yea', 'Nay', 'Present', 'Not Voting'] as const;
type Cast = (typeof CAST)[number];

/** House roll calls say Aye and No on some questions; the tally treats them as Yea and Nay. */
function castOf(vote: string): Cast {
  if (/^(Yea|Aye|Yes)$/i.test(vote)) return 'Yea';
  if (/^(Nay|No)$/i.test(vote)) return 'Nay';
  if (/^Present$/i.test(vote)) return 'Present';
  return 'Not Voting';
}

/** One party's split as a bar: yeas in ink, nays hatched, absences in grey; the numbers sit beside it. */
function PartyBar({ party, yea, nay, present, notVoting }: RollCall['byParty'][number]) {
  const total = yea + nay + present + notVoting || 1;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <li className="party-row">
      <span className="party-name">{PARTY[party] ?? party}</span>
      <span className="party-bar" aria-hidden="true">
        <span className="seg yea" style={{ width: pct(yea) }} />
        <span className="seg nay" style={{ width: pct(nay) }} />
        <span className="seg other" style={{ width: pct(present + notVoting) }} />
      </span>
      <span className="party-nums">
        {yea} yea, {nay} nay{present ? `, ${present} present` : ''}
        {notVoting ? `, ${notVoting} absent` : ''}
      </span>
    </li>
  );
}

function RollCallCard({ v }: { v: RollCall }) {
  const [cast, setCast] = useState<Cast | 'all'>('all');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState(false);
  const state = stateCode(find);
  const members = useMemo(
    () =>
      v.members
        .filter((m) => cast === 'all' || castOf(m.vote) === cast)
        .filter((m) => !find || (state ? m.state === state : m.name.toLowerCase().includes(find.trim().toLowerCase())))
        .sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name)),
    [v.members, cast, find, state],
  );
  const passed = /pass|agreed|concurred/i.test(v.result);
  return (
    <article className="panel vote" aria-labelledby={`vote-${v.chamber}-${v.roll}`}>
      <header className="vote-head">
        <h3 id={`vote-${v.chamber}-${v.roll}`}>
          <span className={`roundel r-${v.chamber === 'House' ? 'house' : 'senate'}`} aria-hidden="true">
            {v.chamber[0]}
          </span>
          {v.chamber} roll call {v.roll}, {longDate(v.date)}
        </h3>
        <p className="vote-q">{v.question.replace(/\bAdt\b/g, 'amendment')}</p>
        <p className={`vote-result ${passed ? 'is-passed' : 'is-failed'}`}>
          <strong>{v.result.replace(/\s*\(.*\)\s*$/, '')}</strong>, {v.overall.yea} to {v.overall.nay}
          {v.tieBreaker ? `. The ${v.tieBreaker.replace(/^Vice President of the United States/, 'Vice President')}.` : '.'}
        </p>
      </header>
      <ul className="party-list" aria-label="How each party voted">
        {v.byParty.map((p) => (
          <PartyBar key={p.party} {...p} />
        ))}
      </ul>
      <div className="link-row">
        <a href={v.url} target="_blank" rel="noreferrer">
          The {v.chamber === 'House' ? 'Clerk’s' : 'Senate’s'} record of roll call {v.roll}
        </a>
      </div>
      <button type="button" className="chip show-all" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide how each member voted' : `See how each of the ${v.members.length} members voted`}
      </button>
      {open && (
        <div className="vote-members">
          <div className="filters" role="group" aria-label="Show members who voted">
            {(['all', ...CAST] as const).map((c) => (
              <button key={c} type="button" className="chip" aria-pressed={cast === c} onClick={() => setCast(c)}>
                {c === 'all' ? 'Everyone' : c === 'Not Voting' ? 'Absent' : c}
              </button>
            ))}
            <input
              type="search"
              placeholder="Your state, or a name"
              aria-label="Filter by state or name"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
          </div>
          <p className="section-sub" aria-live="polite">
            {members.length} {members.length === 1 ? 'member' : 'members'}
            {state ? ` from ${STATES[state]}` : ''}
          </p>
          <ul className="member-votes">
            {members.map((m) => (
              <li key={`${m.id}-${m.name}`}>
                {/^[A-Z]\d{6}$/.test(m.id) ? <Link to={`/member/${m.id}`}>{m.name}</Link> : <span>{m.name}</span>}
                <span className="sub">
                  {m.party}-{m.state}
                </span>
                <span className="cast" data-cast={castOf(m.vote)}>
                  {m.vote}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export function VotesList({ votes, citation }: { votes: RollCall[]; citation: string }) {
  if (votes.length === 0) {
    return (
      <section className="panel">
        <h2>Recorded votes</h2>
        <p className="law-text">
          Neither chamber has held a recorded roll call on passing {citation}. Bills often pass by voice vote or unanimous
          consent, which leave no list of names.
        </p>
      </section>
    );
  }
  return (
    <div>
      <p className="ledger-note">
        The roll calls that decided {citation}, in order: passage in each chamber and any vote to agree to the other
        chamber’s text. Procedural votes are left out. Each list comes straight from the chamber’s own record.
      </p>
      {votes.map((v) => (
        <RollCallCard key={`${v.chamber}-${v.roll}-${v.date}`} v={v} />
      ))}
    </div>
  );
}
