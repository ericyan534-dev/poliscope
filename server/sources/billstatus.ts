// Parses GovInfo BILLSTATUS XML (bulkdata/BILLSTATUS) into typed bill records.
import { XMLParser } from 'fast-xml-parser';
import type {
  Action,
  Amendment,
  BillDetail,
  BillStatus,
  BillType,
  Cosponsor,
  Member,
  TextVersion,
} from '../../shared/types.ts';
import {
  billPageUrl,
  citationFor,
  isBillType,
  versionLabel,
  versionPageUrl,
  versionCodeFromUrl,
  stageRank,
  ordinal,
  nameCase,
} from '../lib/bills.ts';

const ARRAY_PATHS = new Set([
  'billStatus.bill.actions.item',
  'billStatus.bill.cosponsors.item',
  'billStatus.bill.sponsors.item',
  'billStatus.bill.titles.item',
  'billStatus.bill.summaries.summary',
  'billStatus.bill.textVersions.item',
  'billStatus.bill.textVersions.item.formats.item',
  'billStatus.bill.amendments.amendment',
  'billStatus.bill.amendments.amendment.sponsors.item',
  'billStatus.bill.amendments.amendment.latestAction.links.link',
  'billStatus.bill.subjects.legislativeSubjects.item',
  'billStatus.bill.laws.item',
  'billStatus.bill.actions.item.recordedVotes.recordedVote',
  'billStatus.bill.committees.item',
  'billStatus.bill.committees.item.activities.item',
  'billStatus.bill.committeeReports.committeeReport',
  'billStatus.bill.cboCostEstimates.item',
  'billStatus.bill.relatedBills.item',
  'billStatus.bill.relatedBills.item.relationshipDetails.item',
]);

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (_name, jpath) => ARRAY_PATHS.has(String(jpath)),
});

type Node = Record<string, unknown>;

function str(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

function obj(v: unknown): Node {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : {};
}

function arr(v: unknown): Node[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Node[]) : [];
}

export function stripHtml(html: string): string {
  return html
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function memberFrom(n: Node): Member {
  const district = str(n.district);
  return {
    bioguideId: str(n.bioguideId),
    name: displayName(n),
    party: str(n.party),
    state: str(n.state),
    ...(district ? { district } : {}),
  };
}

/** "Rep. Yarmuth, John A. [D-KY-3]" -> "John A. Yarmuth"; falls back to the full name. */
function displayName(n: Node): string {
  const first = nameCase(str(n.firstName));
  const last = nameCase(str(n.lastName));
  const middle = nameCase(str(n.middleName));
  if (first && last) return [first, middle, last].filter(Boolean).join(' ');
  return str(n.fullName);
}

function chamberOf(text: string, sourceChamber: string): 'House' | 'Senate' | null {
  if (sourceChamber === 'House' || sourceChamber === 'Senate') return sourceChamber;
  if (/\bSenate\b/.test(text)) return 'Senate';
  if (/\bHouse\b/.test(text)) return 'House';
  return null;
}

/** Derives the furthest point a bill reached from its action history. */
export function deriveStatus(actions: Pick<Action, 'text'>[], laws: string[]): BillStatus {
  const texts = actions.map((a) => a.text);
  if (laws.length > 0 || texts.some((t) => /Became Public Law|Became Private Law/i.test(t))) return 'Became law';
  if (texts.some((t) => /Vetoed by President/i.test(t))) return 'Vetoed';
  const house = texts.some((t) =>
    /Passed\/agreed to in House|Passed House|agreed to in House|Resolution agreed to in House/i.test(t),
  );
  const senate = texts.some((t) =>
    /Passed\/agreed to in Senate|Passed Senate|Resolution agreed to in Senate|agreed to in Senate without amendment/i.test(
      t,
    ),
  );
  if (house && senate) return 'Passed both chambers';
  if (house) return 'Passed House';
  if (senate) return 'Passed Senate';
  return 'Introduced';
}

export interface ParsedBill extends Omit<BillDetail, 'source'> {
  updated: string;
}

export function parseBillStatus(xml: string): ParsedBill {
  const root = obj(parser.parse(xml));
  const bill = obj(obj(root.billStatus).bill);
  const congress = Number(str(bill.congress));
  const type = str(bill.type).toLowerCase();
  const number = Number(str(bill.number));
  if (!congress || !number || !isBillType(type)) {
    throw new Error('BILLSTATUS document has no recognisable bill number');
  }
  const billType: BillType = type;
  const id = `${congress}-${billType}-${number}`;
  const pageUrl = billPageUrl(congress, billType, number);

  const titles = arr(obj(bill.titles).item).map((t) => ({ type: str(t.titleType), title: str(t.title) }));
  const displayTitle = str(bill.title) || titles.find((t) => t.type === 'Display Title')?.title || '';
  const officialTitle =
    titles.find((t) => /^Official Title as Introduced/.test(t.type))?.title ||
    titles.find((t) => /^Official Title/.test(t.type))?.title ||
    displayTitle;
  const shortTitles = Array.from(
    new Set(
      titles
        .filter((t) => /Short Title|Display Title|Popular Title/.test(t.type))
        .map((t) => t.title)
        .filter(Boolean),
    ),
  );

  const sponsorNode = arr(obj(bill.sponsors).item)[0];
  const sponsor = sponsorNode ? memberFrom(sponsorNode) : null;

  const cosponsors: Cosponsor[] = arr(obj(bill.cosponsors).item)
    .filter((c) => !str(c.sponsorshipWithdrawnDate))
    .map((c) => ({
      ...memberFrom(c),
      date: str(c.sponsorshipDate),
      original: /^true$/i.test(str(c.isOriginalCosponsor)),
    }));

  // The Library of Congress and the chambers both record some actions; keep one of each.
  const seen = new Set<string>();
  const actions: Action[] = [];
  const rawActionTexts = arr(obj(bill.actions).item).map((a) => ({ text: str(a.text) }));
  for (const a of arr(obj(bill.actions).item)) {
    const date = str(a.actionDate);
    const text = str(a.text).replace(/\s+/g, ' ').trim();
    const sourceName = str(obj(a.sourceSystem).name);
    const sourceChamber = /House/.test(sourceName) ? 'House' : /Senate/.test(sourceName) ? 'Senate' : '';
    const rv = arr(obj(a.recordedVotes).recordedVote)[0];
    const vote = rv
      ? { chamber: str(rv.chamber), roll: Number(str(rv.rollNumber)), url: str(rv.url) }
      : null;
    const dedupeKey = `${date}|${text.replace(/^Passed\/agreed to in (House|Senate): /, '')}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    actions.push({ date, text, chamber: chamberOf(text, sourceChamber), vote });
  }
  actions.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));

  const laws = arr(obj(bill.laws).item).map((l) => str(l.number)).filter(Boolean);

  const summaries = arr(obj(bill.summaries).summary)
    .map((s) => ({ date: str(s.actionDate), updated: str(s.updateDate), text: stripHtml(str(s.text)) }))
    .sort((x, y) => (x.date + x.updated < y.date + y.updated ? -1 : 1));
  const summary = summaries.at(-1)?.text ?? '';

  const versions: TextVersion[] = arr(obj(bill.textVersions).item)
    .map((v): TextVersion | null => {
      const xmlUrl = arr(obj(v.formats).item)
        .map((f) => str(f.url))
        .find((u) => /\.xml$/.test(u));
      if (!xmlUrl) return null;
      const code = versionCodeFromUrl(xmlUrl);
      if (!code) return null;
      const date = str(v.date).slice(0, 10) || null;
      return {
        code,
        label: str(v.type) || versionLabel(code),
        date,
        xmlUrl,
        url: versionPageUrl(xmlUrl),
      };
    })
    .filter((v): v is TextVersion => v !== null)
    .sort((a, b) => stageRank(a.code) - stageRank(b.code) || (a.date ?? '').localeCompare(b.date ?? ''));

  const amendments: Amendment[] = arr(obj(bill.amendments).amendment).map((m) => {
    const t = str(m.type).toLowerCase();
    const n = str(m.number);
    const chamber = str(m.chamber);
    const sp = arr(obj(m.sponsors).item)[0];
    const label = t === 'samdt' ? `S.Amdt. ${n}` : t === 'hamdt' ? `H.Amdt. ${n}` : `${str(m.type)} ${n}`;
    const urlKind = t === 'samdt' ? 'senate-amendment' : 'house-amendment';
    return {
      id: `${congress}-${t}-${n}`,
      label,
      purpose: str(m.purpose) || str(m.description),
      sponsor: sp && displayName(sp) ? `${displayName(sp)}${str(sp.party) ? ` (${str(sp.party)}-${str(sp.state)})` : ''}` : '',
      chamber,
      date: (str(m.proposedDate) || str(m.submittedDate)).slice(0, 10),
      latestAction: str(obj(m.latestAction).text),
      url: `https://www.congress.gov/amendment/${ordinal(congress)}-congress/${urlKind}/${n}`,
    };
  });

  const committees = arr(obj(bill.committees).item).map((c) => ({
    name: str(c.name),
    chamber: str(c.chamber),
    code: str(c.systemCode),
    activities: arr(obj(c.activities).item)
      .map((a) => ({ name: str(a.name), date: str(a.date).slice(0, 10) }))
      .sort((x, y) => x.date.localeCompare(y.date)),
  }));
  const reports = arr(obj(bill.committeeReports).committeeReport)
    .map((r) => str(r.citation))
    .filter((c, i, all) => c && all.indexOf(c) === i)
    .map((citation) => ({ citation, url: reportUrl(citation) }));
  const costEstimates = arr(obj(bill.cboCostEstimates).item)
    .map((e) => ({ title: str(e.title), date: str(e.pubDate).slice(0, 10), description: str(e.description), url: str(e.url) }))
    .filter((e) => /^https:\/\/www\.cbo\.gov\//.test(e.url))
    .sort((x, y) => x.date.localeCompare(y.date));

  const relatedBills = arr(obj(bill.relatedBills).item)
    .map((r) => {
      const type = str(r.type).toLowerCase() as BillType;
      const congress = Number(str(r.congress));
      const number = Number(str(r.number));
      const la = obj(r.latestAction);
      return {
        id: `${congress}-${type}-${number}`,
        congress,
        citation: citationFor(type, number),
        title: str(r.title),
        relationships: Array.from(new Set(arr(obj(r.relationshipDetails).item).map((d) => str(d.type)).filter(Boolean))),
        latestAction: { date: str(la.actionDate), text: str(la.text) },
      };
    })
    .filter((r) => r.congress > 0 && isBillType(r.id.split('-')[1] ?? ''));

  const latest = obj(bill.latestAction);
  const latestAction = str(latest.actionDate)
    ? { date: str(latest.actionDate), text: str(latest.text) }
    : (actions.at(-1) ?? null);

  return {
    id,
    congress,
    type: billType,
    number,
    citation: citationFor(billType, number),
    title: displayTitle || officialTitle,
    officialTitle,
    shortTitles,
    committees,
    reports,
    costEstimates,
    relatedBills,
    sponsor,
    cosponsorCount: cosponsors.length,
    cosponsors,
    policyArea: str(obj(bill.policyArea).name),
    subjects: arr(obj(obj(bill.subjects).legislativeSubjects).item).map((s) => str(s.name)).filter(Boolean),
    introduced: str(bill.introducedDate),
    latestAction: latestAction ? { date: latestAction.date, text: latestAction.text } : null,
    status: deriveStatus(rawActionTexts, laws),
    law: laws[0] ?? null,
    summary,
    url: pageUrl,
    summaryUrl: `${pageUrl}/summary`,
    actionsUrl: `${pageUrl}/all-actions`,
    cosponsorsUrl: `${pageUrl}/cosponsors`,
    actions,
    versions,
    amendments,
    updated: str(bill.updateDate),
  };
}


/** "H. Rept. 117-130,Book 1" -> its Congress.gov page. */
export function reportUrl(citation: string): string {
  const m = /^(H|S)\.\s*Rept\.\s*(\d+)-(\d+)(?:,\s*Book\s*(\d+))?/i.exec(citation);
  if (!m) return 'https://www.congress.gov/congressional-reports';
  const chamber = m[1]!.toUpperCase() === 'H' ? 'house-report' : 'senate-report';
  return `https://www.congress.gov/congressional-report/${ordinal(Number(m[2]))}-congress/${chamber}/${m[3]}${m[4] ? `/${m[4]}` : ''}`;
}
