import { useEffect, useMemo, useState } from 'react';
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

/** Totals by party as a table, with a bar for each party's split: yeas in ink, nays hatched, absences in grey. */
function PartyTable({ v }: { v: RollCall }) {
  const rows = [...v.byParty, { party: 'All', ...v.overall }];
  return (
    <div className="table-wrap">
      <table className="ledger party-table">
        <caption className="sr-only">How each party voted on roll call {v.roll}</caption>
        <thead>
          <tr>
            <th>Party</th>
            <th className="n">Yea</th>
            <th className="n">Nay</th>
            <th className="n">Present</th>
            <th className="n">Not voting</th>
            <th className="bar-col" aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const total = p.yea + p.nay + p.present + p.notVoting || 1;
            const pct = (n: number) => `${(n / total) * 100}%`;
            return (
              <tr key={p.party} className={p.party === 'All' ? 'total-row' : undefined}>
                <th scope="row">{p.party === 'All' ? 'All members' : (PARTY[p.party] ?? p.party)}</th>
                <td className="n">{p.yea}</td>
                <td className="n">{p.nay}</td>
                <td className="n">{p.present}</td>
                <td className="n">{p.notVoting}</td>
                <td className="bar-col" aria-hidden="true">
                  <span className="party-bar">
                    <span className="seg yea" style={{ width: pct(p.yea) }} />
                    <span className="seg nay" style={{ width: pct(p.nay) }} />
                    <span className="seg other" style={{ width: pct(p.present + p.notVoting) }} />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type SortKey = 'name' | 'party' | 'state' | 'vote';

function csvOf(v: RollCall): string {
  const q = (x: string) => `"${x.replace(/"/g, '""')}"`;
  const head = ['name', 'bioguide_or_lis_id', 'party', 'state', 'vote'].join(',');
  const rows = v.members.map((m) => [q(m.name), q(m.id), q(m.party), q(m.state), q(m.vote)].join(','));
  return [`# ${v.chamber} roll call ${v.roll}, ${v.date}. Source: ${v.source}`, head, ...rows].join('\n');
}

function RollCallCard({ v }: { v: RollCall }) {
  const [cast, setCast] = useState<Cast | 'all'>('all');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<SortKey>('state');
  const state = stateCode(find);
  const members = useMemo(
    () =>
      v.members
        .filter((m) => cast === 'all' || castOf(m.vote) === cast)
        .filter((m) => !find || (state ? m.state === state : m.name.toLowerCase().includes(find.trim().toLowerCase())))
        .sort((a, b) => {
          const key = (m: typeof a) => (sort === 'vote' ? castOf(m.vote) : m[sort]);
          return key(a).localeCompare(key(b)) || a.state.localeCompare(b.state) || a.name.localeCompare(b.name);
        }),
    [v.members, cast, find, state, sort],
  );
  const passed = /pass|agreed|concurred/i.test(v.result);
  return (
    <article className="panel vote" id={`vote-${v.chamber}-${v.roll}`} aria-labelledby={`vote-title-${v.chamber}-${v.roll}`}>
      <header className="vote-head">
        <h3 id={`vote-title-${v.chamber}-${v.roll}`}>
          <span className={`roundel r-${v.chamber === 'House' ? 'house' : 'senate'}`} aria-hidden="true">
            {v.chamber[0]}
          </span>
          {v.chamber} roll call {v.roll}, {longDate(v.date)}
        </h3>
        <p className="vote-q">{v.question.replace(/\bAdt\b/g, 'amendment').replace(/,\)$/, ')')}</p>
        <p className={`vote-result ${passed ? 'is-passed' : 'is-failed'}`}>
          <strong>{v.result.replace(/\s*\(.*\)\s*$/, '')}</strong>, {v.overall.yea} to {v.overall.nay}
          {v.tieBreaker ? `. The ${v.tieBreaker.replace(/^Vice President of the United States/, 'Vice President')}.` : '.'}
        </p>
      </header>
      <PartyTable v={v} />
      <div className="link-row">
        <a href={v.url} target="_blank" rel="noreferrer">
          The {v.chamber === 'House' ? 'Clerk’s' : 'Senate’s'} record of roll call {v.roll}
        </a>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(csvOf(v))}`}
          download={`${v.chamber.toLowerCase()}-${v.congress}-roll-${v.roll}.csv`}
        >
          Download every member’s vote (CSV)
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
                {c === 'all' ? 'Everyone' : c === 'Not Voting' ? 'Not voting' : c}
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
          <div className="table-wrap member-votes-wrap">
            <table className="ledger member-votes-table">
              <caption className="sr-only">How each member voted, sorted by {sort}</caption>
              <thead>
                <tr>
                  {(
                    [
                      ['name', 'Member'],
                      ['party', 'Party'],
                      ['state', 'State'],
                      ['vote', 'Vote'],
                    ] as [SortKey, string][]
                  ).map(([k, label]) => (
                    <th key={k} aria-sort={sort === k ? 'ascending' : 'none'}>
                      <button type="button" className="sort" onClick={() => setSort(k)}>
                        {label}
                        <span aria-hidden="true">{sort === k ? ' ▲' : ''}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={`${m.id}-${m.name}`}>
                    <td>{/^[A-Z]\d{6}$/.test(m.id) ? <Link to={`/member/${m.id}`}>{m.name}</Link> : m.name}</td>
                    <td>{m.party}</td>
                    <td>{m.state}</td>
                    <td className="cast" data-cast={castOf(m.vote)}>
                      <span className={castOf(m.vote) === 'Yea' ? 'mark-yea' : castOf(m.vote) === 'Nay' ? 'mark-nay' : undefined}>
                        {castOf(m.vote) === 'Not Voting' ? 'Not voting' : m.vote}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </article>
  );
}

export function VotesList({ votes, citation }: { votes: RollCall[]; citation: string }) {
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash) document.getElementById(hash)?.scrollIntoView({ block: 'start' });
  }, []);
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
