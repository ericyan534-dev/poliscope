// Roll-call votes from the House Clerk's and the Senate's XML, with how each member voted.
import { XMLParser } from 'fast-xml-parser';
import type { Action, RollCall, RollCallMember } from '../../shared/types.ts';
import { getText } from '../lib/http.ts';
import { LATE, within } from './lda.ts';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ['totals-by-party', 'recorded-vote', 'member'].includes(name),
});

type Node = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : v && typeof v === 'object' && '#text' in v ? String((v as Node)['#text']) : '');
const obj = (v: unknown): Node => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : {});
const arr = (v: unknown): Node[] => (Array.isArray(v) ? (v as Node[]) : []);


function tally(members: RollCallMember[]): RollCall['byParty'] {
  const parties = Array.from(new Set(members.map((m) => m.party))).sort();
  return parties.map((party) => {
    const of = members.filter((m) => m.party === party);
    const n = (v: RegExp) => of.filter((m) => v.test(m.vote)).length;
    return { party, yea: n(/^(Yea|Aye|Yes)$/i), nay: n(/^(Nay|No)$/i), present: n(/^Present$/i), notVoting: n(/^Not Voting$/i) };
  });
}

function overall(byParty: RollCall['byParty']): RollCall['overall'] {
  return byParty.reduce(
    (t, p) => ({ yea: t.yea + p.yea, nay: t.nay + p.nay, present: t.present + p.present, notVoting: t.notVoting + p.notVoting }),
    { yea: 0, nay: 0, present: 0, notVoting: 0 },
  );
}

const MONTHS: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

/** "12-Aug-2022" or "August 7, 2022,  07:18 PM" to "2022-08-12". */
function isoDate(s: string): string {
  const a = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(s);
  if (a) return `${a[3]}-${MONTHS[a[2]!] ?? '01'}-${a[1]!.padStart(2, '0')}`;
  const b = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})/.exec(s);
  if (b) return `${b[3]}-${MONTHS[b[1]!] ?? '01'}-${b[2]!.padStart(2, '0')}`;
  return '';
}

export function parseHouseRoll(xml: string, url: string): RollCall {
  const root = obj(obj(parser.parse(xml))['rollcall-vote']);
  const meta = obj(root['vote-metadata']);
  const members: RollCallMember[] = arr(obj(root['vote-data'])['recorded-vote']).map((r) => {
    const leg = obj(r.legislator);
    return {
      id: str(leg['@name-id']),
      name: str(leg['#text']) || str(leg['@unaccented-name']),
      party: str(leg['@party']),
      state: str(leg['@state']),
      vote: str(r.vote),
    };
  });
  const byParty = tally(members);
  const congress = Number(str(meta.congress));
  const roll = Number(str(meta['rollcall-num']));
  const year = /\/evs\/(\d{4})\//.exec(url)?.[1] ?? '';
  return {
    chamber: 'House',
    congress,
    session: str(meta.session),
    roll,
    date: isoDate(str(meta['action-date'])),
    question: str(meta['vote-question']),
    result: str(meta['vote-result']),
    description: str(meta['vote-desc']),
    byParty,
    overall: overall(byParty),
    tieBreaker: null,
    members,
    url: `https://clerk.house.gov/Votes/${year}${roll}`,
    source: url,
  };
}

export function parseSenateRoll(xml: string, url: string): RollCall {
  const root = obj(obj(parser.parse(xml)).roll_call_vote);
  const members: RollCallMember[] = arr(obj(root.members).member).map((m) => ({
    id: str(m.lis_member_id),
    name: `${str(m.first_name)} ${str(m.last_name)}`.trim(),
    party: str(m.party),
    state: str(m.state),
    vote: str(m.vote_cast),
  }));
  const byParty = tally(members);
  const tb = obj(root.tie_breaker);
  const by = str(tb.by_whom);
  return {
    chamber: 'Senate',
    congress: Number(str(root.congress)),
    session: str(root.session),
    roll: Number(str(root.vote_number)),
    date: isoDate(str(root.vote_date)),
    question: str(root.vote_question_text) || str(root.question),
    result: str(root.vote_result_text) || str(root.vote_result),
    description: str(root.vote_title) || str(root.vote_document_text),
    byParty,
    overall: overall(byParty),
    tieBreaker: by ? `${by} voted ${str(tb.tie_breaker_vote)} to break the tie` : null,
    members,
    url: url.replace(/\.xml$/, '.htm'),
    source: url,
  };
}

const HOUSE_XML = /^https:\/\/clerk\.house\.gov\/evs\/\d{4}\/roll\d+\.xml$/;
const SENATE_XML = /^https:\/\/www\.senate\.gov\/legislative\/LIS\/roll_call_votes\/vote\d+\/vote_\d+_\d_\d+\.xml$/;
const DECISIVE = /Passed|concurred|agreed to|agree to|On passage|Conference report|override|Motion to suspend the rules and pass/i;
const YEAR_MS = 365 * 24 * 3600_000;

export async function fetchRollCall(url: string): Promise<RollCall | null> {
  if (HOUSE_XML.test(url)) return parseHouseRoll(await getText(url, { ttlMs: YEAR_MS, timeoutMs: 10_000 }), url);
  if (SENATE_XML.test(url)) return parseSenateRoll(await getText(url, { ttlMs: YEAR_MS, timeoutMs: 10_000 }), url);
  return null;
}

/** The bill's passage-type roll calls (at most six), with each member's vote. Procedural motions are left out. */
export async function decisiveVotes(actions: Action[], budgetMs = 8_000): Promise<{ votes: RollCall[]; complete: boolean }> {
  const seen = new Set<string>();
  const picks = actions.filter((a) => {
    if (!a.vote || !DECISIVE.test(a.text) || /^Motion (to|by)|Cloture|to table|to commit|point of order/i.test(a.text)) return false;
    const k = `${a.vote.chamber}|${a.vote.roll}|${a.date.slice(0, 4)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const deadline = Date.now() + budgetMs;
  // Each roll call that arrives in time is shown; one still loading fills the cache for the next visit.
  const results = await Promise.all(
    picks.slice(-6).map((a) => within(fetchRollCall(a.vote!.url).catch(() => null), deadline)),
  );
  const late = results.some((r) => r === LATE);
  return { votes: results.filter((v): v is RollCall => v !== null && v !== LATE), complete: !late };
}
