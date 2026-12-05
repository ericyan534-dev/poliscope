// A bill's path through Congress as stations on lines: the chamber it started in, the other chamber, the President.
import type { Action, BillDetail, TextVersion } from '../../../shared/types.ts';

export type Line = 'house' | 'senate' | 'president';

export interface Station {
  id: 'introduced' | 'committee' | 'passed-origin' | 'other-chamber' | 'passed-other' | 'resolving' | 'president' | 'law';
  label: string;
  line: Line;
  reached: boolean;
  date: string | null;
  actions: Action[];
  versions: TextVersion[];
}

const CHAMBER_NAME: Record<'house' | 'senate', string> = { house: 'House', senate: 'Senate' };

/** Passage of the bill itself; rules, motions to proceed and cloture votes do not count. */
const PASSED = (c: string) =>
  new RegExp(
    c === 'House'
      ? '^(Passed/agreed to in House|Passed House|Resolution agreed to in House|On passage Passed|On motion to suspend the rules and (pass|agree to))'
      : '^(Passed/agreed to in Senate|Passed Senate|Resolution agreed to in Senate)',
    'i',
  );

const VERSION_STATION: Record<string, Station['id']> = {
  ih: 'introduced',
  is: 'introduced',
  rih: 'committee',
  ris: 'committee',
  rh: 'committee',
  rs: 'committee',
  rch: 'committee',
  rcs: 'committee',
  eh: 'passed-origin',
  es: 'passed-origin',
  ath: 'passed-origin',
  ats: 'passed-origin',
  rfs: 'other-chamber',
  rfh: 'other-chamber',
  rds: 'other-chamber',
  rdh: 'other-chamber',
  pcs: 'other-chamber',
  pch: 'other-chamber',
  eas: 'passed-other',
  eah: 'passed-other',
  enr: 'president',
  publ: 'law',
};

export function routeOf(bill: BillDetail): Station[] {
  const origin: 'house' | 'senate' = bill.type.startsWith('h') ? 'house' : 'senate';
  const other: 'house' | 'senate' = origin === 'house' ? 'senate' : 'house';
  const O = CHAMBER_NAME[origin];
  const T = CHAMBER_NAME[other];
  const simple = bill.type === 'hres' || bill.type === 'sres';
  const concurrent = bill.type === 'hconres' || bill.type === 'sconres';

  const stations: Station[] = [
    { id: 'introduced', label: `Introduced in the ${O}`, line: origin, reached: true, date: bill.introduced || null, actions: [], versions: [] },
    { id: 'committee', label: 'In committee', line: origin, reached: false, date: null, actions: [], versions: [] },
    { id: 'passed-origin', label: simple ? `Agreed to in the ${O}` : `Passed the ${O}`, line: origin, reached: false, date: null, actions: [], versions: [] },
  ];
  if (!simple) {
    stations.push(
      { id: 'other-chamber', label: `In the ${T}`, line: other, reached: false, date: null, actions: [], versions: [] },
      { id: 'passed-other', label: `Passed the ${T}`, line: other, reached: false, date: null, actions: [], versions: [] },
      { id: 'resolving', label: 'Both chambers agree', line: other, reached: false, date: null, actions: [], versions: [] },
    );
    if (!concurrent) {
      stations.push(
        { id: 'president', label: 'To the President', line: 'president', reached: false, date: null, actions: [], versions: [] },
        { id: 'law', label: bill.status === 'Vetoed' ? 'Vetoed' : 'Became law', line: 'president', reached: false, date: null, actions: [], versions: [] },
      );
    }
  }
  const at = (id: Station['id']) => stations.findIndex((s) => s.id === id);

  // Each action moves the bill forward to the station it marks, never back; it is filed at the current station.
  const markers: [Station['id'], RegExp][] = [
    ['law', /Became Public Law|Became Private Law|Signed by President|Vetoed by President/i],
    ['president', /Presented to President/i],
    ['resolving', /Resolving differences|agree to the (Senate|House) amendment|agreed to the (Senate|House) amendment|Conference report.*agreed/i],
    ['passed-other', PASSED(T)],
    ['other-chamber', new RegExp(`Received in the ${T}|Message on ${O} action received in ${T}|in ${T}.*(referred|Read twice)`, 'i')],
    ['passed-origin', PASSED(O)],
    ['committee', /Referred to|Committee|Reported|Subcommittee/i],
  ];
  let current = 0;
  for (const a of bill.actions) {
    for (const [id, re] of markers) {
      const k = at(id);
      if (k < 0 || !re.test(a.text)) continue;
      // A chamber marker only counts for actions in that chamber, when the record says which.
      const chamberOf = stations[k]!.line;
      if ((id === 'passed-origin' || id === 'passed-other' || id === 'other-chamber') && a.chamber && chamberOf !== 'president' && CHAMBER_NAME[chamberOf] !== a.chamber) continue;
      if (k > current) {
        current = k;
        stations[k]!.date = a.date;
      }
      break;
    }
    stations[current]!.actions.push(a);
  }
  for (let k = 0; k <= current; k += 1) stations[k]!.reached = true;
  // A station passed through without its own action (a bill reported straight to the floor) takes the next date.
  for (let k = current; k >= 0; k -= 1) {
    if (!stations[k]!.date) stations[k]!.date = stations[k + 1]?.date ?? null;
  }
  for (let k = current + 1; k < stations.length; k += 1) stations[k]!.date = null;

  for (const v of bill.versions) {
    const k = at(VERSION_STATION[v.code] ?? 'introduced');
    stations[k >= 0 ? k : 0]!.versions.push(v);
  }
  return stations;
}

/** The station a bill has reached: where its route currently ends. */
export function currentStation(route: Station[]): Station {
  return [...route].reverse().find((s) => s.reached) ?? route[0]!;
}
