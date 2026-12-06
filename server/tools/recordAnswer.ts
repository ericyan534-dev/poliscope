// Writes a cited answer directly from the record. Used when no model is configured, when the daily budget
// is spent, when a written answer fails validation, and for the descriptive offer after a declined request.
import type { BillSummary } from '../../shared/types.ts';
import { ordinal } from '../lib/bills.ts';
import { byReports, keyActions, longDate, money, type BillEvidence, type Focus, type PassageIndex } from './answerGrounder.ts';

const c = (...ns: (number | null | undefined)[]) =>
  ns
    .filter((n): n is number => typeof n === 'number')
    .map((n) => `[${n}]`)
    .join('');

/** The first real sentence of a CRS summary, skipping its title and section headings. */
export function firstSentence(text: string): string {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 50 && /[a-z]{3,}/.test(l) && !/^(TITLE|Subtitle|Part|Division|Sec\.|\(Sec)/.test(l));
  const body = (lines.find((l) => /^This (bill|resolution|joint resolution|concurrent resolution|act)\b/i.test(l)) ?? lines[0] ?? text).replace(/\s+/g, ' ');
  const m = /^(.{40,400}?[.;])(\s|$)/.exec(body);
  return (m?.[1] ?? body.slice(0, 300)).replace(/;$/, '.');
}

function statusSentence(e: BillEvidence, idx: PassageIndex): string {
  const b = e.bill;
  const acts = keyActions(b.actions);
  const passed = acts.filter((a) => /Passed|agreed to in (House|Senate)/i.test(a.text) && !/Motion/i.test(a.text));
  const parts: string[] = [];
  for (const chamber of ['House', 'Senate'] as const) {
    const a = passed.find((x) => x.chamber === chamber || new RegExp(chamber).test(x.text));
    if (a) {
      const tally = /(\d+\s*-\s*\d+)/.exec(a.text)?.[1]?.replace(/\s*-\s*/, ' to ');
      parts.push(`the ${chamber} passed it on ${longDate(a.date)}${tally ? ` by a vote of ${tally}` : ''}`);
    }
  }
  const law = b.law ? ` It became Public Law ${b.law}${b.latestAction ? ` on ${longDate(b.latestAction.date)}` : ''} ${c(idx.ids.actions)}.` : '';
  if (parts.length === 0) {
    const neither = b.type.endsWith('res') && !b.type.includes('j') ? 'has had no floor vote yet' : 'has passed neither chamber';
    return `${b.citation} ${neither}; its latest recorded action, on ${longDate(b.latestAction?.date)}, reads: “${b.latestAction?.text ?? ''}” ${c(idx.ids.actions ?? idx.ids.bill)}.`;
  }
  const joined = parts.length === 2 ? `${parts[0]}, and ${parts[1]}` : parts[0];
  return `In the record, ${joined} ${c(idx.ids.actions)}.${law}`;
}

export function recordBillAnswer(e: BillEvidence, idx: PassageIndex, focus: Focus): string {
  const b = e.bill;
  const out: string[] = [];
  const sponsor = b.sponsor ? `${b.sponsor.name} (${b.sponsor.party}-${b.sponsor.state})` : 'a sponsor the record leaves unnamed';
  out.push(
    `${b.citation} in the ${ordinal(b.congress)} Congress is the ${b.title}, introduced by ${sponsor} on ${longDate(b.introduced)} ${c(idx.ids.bill)}.`,
  );
  if (b.summary && !focus.influence) out.push(`${firstSentence(b.summary)} ${c(idx.ids.summary)}`.replace(/\.\s*(\[\d+\])$/, ' $1.'));

  if (focus.versions && e.versions && e.versions.versions.length > 0) {
    const vs = e.versions.versions;
    const first = vs[0]!;
    const last = vs.at(-1)!;
    out.push(
      `\n\nGovInfo holds ${vs.length} published text versions, from “${first.label}” (${longDate(first.date)}) to “${last.label}” ${c(idx.ids.versions.get(first.code), idx.ids.versions.get(last.code))}.`,
    );
    const changes = e.versions.changes
      .filter((x) => x.counts.added + x.counts.removed + x.counts.changed > 0)
      .sort((x, y) => y.counts.added + y.counts.removed + y.counts.changed - (x.counts.added + x.counts.removed + x.counts.changed));
    for (const ch of changes.slice(0, 2)) {
      const id = idx.ids.changes.get(`${ch.from}>${ch.to}`);
      out.push(
        `Between “${ch.fromLabel}” and “${ch.toLabel}”, ${ch.counts.added} sections were added, ${ch.counts.removed} removed and ${ch.counts.changed} changed, leaving ${ch.sectionsTo} sections in place of ${ch.sectionsFrom} ${c(id)}.`,
      );
      const vote = ch.between.find((a) => a.vote && /Passed/i.test(a.text));
      if (vote) out.push(`That step came with this recorded vote on ${longDate(vote.date)}: “${vote.text}” ${c(id, idx.ids.actions)}.`);
    }
  }

  if (focus.influence && e.influence) {
    const l = e.influence.lobbying;
    out.push('\n\n');
    if (!l.available) {
      out.push(`${l.note ?? ''}`);
    } else if (l.clients.length === 0) {
      out.push(`The Senate lobbying database holds no report from ${l.years.join(' or ')} whose issue descriptions name ${b.citation} ${c(idx.ids.lobbying[0])}.`);
    } else {
      out.push(
        `${l.filingCount} lobbying reports filed in ${l.years.join(' and ')} name ${b.citation}, on behalf of ${l.clients.length} clients ${c(idx.ids.lobbyingTotal ?? idx.ids.lobbying[0])}.`,
      );
      const top = byReports(l.clients).slice(0, 3);
      out.push(
        `The clients named on the most reports are ${top
          .map((x, i) => `${x.client} (${x.filings.length} ${x.filings.length === 1 ? 'report' : 'reports'}) ${c(idx.ids.lobbying[i])}`)
          .join(', ')}.`,
      );
    }
    const rows = e.influence.finance.rows.filter((r) => r.receipts !== null);
    if (rows.length > 0) {
      const s = rows.find((r) => r.role === 'Sponsor');
      if (s) {
        out.push(
          `In the ${s.cycle} cycle, sponsor ${s.member.name}'s campaign reported ${money(s.receipts)} in receipts, ${money(s.individual)} of it from individuals and ${money(s.pac)} from political action committees and other committees ${c(idx.ids.finance[0])}.`,
        );
      }
      const co = rows.filter((r) => r.role === 'Cosponsor').slice(0, 2);
      if (co.length > 0) {
        out.push(
          `Among cosponsors, the largest totals belong to ${co.map((r) => `${r.member.name} (${money(r.receipts)})`).join(' and ')} ${c(...idx.ids.finance.slice(s ? 1 : 0, (s ? 1 : 0) + co.length))}.`,
        );
      }
    }
  }

  if (focus.status || (!focus.versions && !focus.influence)) out.push(statusSentence(e, idx));
  if (focus.content && idx.ids.sections.length > 0) {
    const firstSec = e.sections[0]!.section;
    out.push(`The closest section to the question is section ${firstSec.num}, “${firstSec.heading}” ${c(idx.ids.sections[0])}.`);
  }
  return tidy(out.join(' '));
}

export function recordTopicAnswer(hits: (BillSummary & { why: string })[], congress: number | undefined): string {
  if (hits.length === 0) return '';
  const where = congress ? `the ${ordinal(congress)} Congress` : 'the 117th to 119th Congresses';
  const lines = hits.slice(0, 5).map((h, i) => {
    const by = h.sponsor ? `, sponsored by ${h.sponsor.name} (${h.sponsor.party}-${h.sponsor.state})` : '';
    return `${h.citation}, the ${h.title}${by}, stands at “${h.status}” [${i + 1}].`;
  });
  return tidy(`These are the closest matches in ${where}, closest first. ${lines.join(' ')}`);
}

export function declinedOffer(e: BillEvidence, idx: PassageIndex): string {
  const b = e.bill;
  const parts = [
    `What the record can show is what ${b.citation} does and who stands behind it ${c(idx.ids.bill)}.`,
  ];
  if (b.summary) parts.push(`${firstSentence(b.summary)} ${c(idx.ids.summary)}`.replace(/\.\s*(\[\d+\])$/, ' $1.'));
  const sponsor = b.sponsor ? `${b.sponsor.name} (${b.sponsor.party}-${b.sponsor.state})` : 'an unnamed sponsor';
  const parties = new Map<string, number>();
  for (const x of b.cosponsors) parties.set(x.party, (parties.get(x.party) ?? 0) + 1);
  const mix = Array.from(parties, ([p, n]) => `${n} ${p === 'D' ? 'Democrats' : p === 'R' ? 'Republicans' : 'others'}`).join(' and ');
  parts.push(
    `It was introduced by ${sponsor}${b.cosponsors.length ? ` and has ${b.cosponsors.length} cosponsors, ${mix}` : ''} ${c(idx.ids.cosponsors ?? idx.ids.bill)}.`,
  );
  parts.push(statusSentence(e, idx));
  return tidy(parts.join(' '));
}

function tidy(s: string): string {
  return s
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n\n ?/g, '\n\n')
    .replace(/\s+([.,;])/g, '$1')
    .replace(/\n\n\s*\n\n/g, '\n\n')
    .replace(/^\s+|\s+$/g, '');
}
