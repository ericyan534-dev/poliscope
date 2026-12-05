// Policy DNA: a bill's text versions, what changed between each consecutive pair, and what happened in between.
import type { Action, Amendment, BillDetail, SectionDiff, VersionChange, VersionsReport } from '../../shared/types.ts';
import { alignSections, wordDiff } from '../dna/align.ts';
import type { Section } from '../dna/sections.ts';
import { versionSections } from '../sources/govinfo.ts';

const SIGNIFICANT = /Passed|agreed to|Reported|Became Public Law|Presented to President|Signed by President|Cloture|Motion to proceed|Vetoed|Resolving differences|conference/i;

const PROCEDURAL = /^Motion by Senator .* to (commit|table|waive|recommit)|^Motion to (table|reconsider)|point of order/i;
const DECISIVE = /Passed|Became Public Law|Signed by President|agreed to the Senate amendment|agree to the Senate amendment|Vetoed/i;

/** Floor and committee actions in (from, to], decisive votes first; procedural motions are left out. */
export function actionsBetween(actions: Action[], from: string | null, to: string | null): Action[] {
  const inRange = actions.filter(
    (a) =>
      (!from || a.date > from) &&
      (!to || a.date <= to) &&
      (a.vote !== null || SIGNIFICANT.test(a.text)) &&
      !PROCEDURAL.test(a.text),
  );
  // The chamber and the Library of Congress record the same vote in different words; keep one per roll call.
  const seen = new Set<string>();
  const unique = inRange.filter((a) => {
    const key = a.vote ? `${a.vote.chamber}|${a.vote.roll}` : `${a.date}|${a.text.replace(/^[^:]+: /, '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...unique.filter((a) => DECISIVE.test(a.text)), ...unique.filter((a) => !DECISIVE.test(a.text))];
}

export function amendmentsAdopted(amendments: Amendment[], from: string | null, to: string | null): Amendment[] {
  return amendments.filter(
    (m) => /agreed to/i.test(m.latestAction) && (!from || m.date > from) && (!to || m.date <= to),
  );
}

const reportCache = new Map<string, VersionsReport>();

export async function versionsReport(bill: BillDetail): Promise<VersionsReport> {
  const cacheKey = `${bill.id}|${bill.versions.map((v) => v.code).join(',')}`;
  const hit = reportCache.get(cacheKey);
  if (hit) return hit;

  const texts = await Promise.all(bill.versions.map((v) => versionSections(v)));
  const changes: VersionChange[] = [];
  for (let i = 1; i < bill.versions.length; i += 1) {
    const from = bill.versions[i - 1]!;
    const to = bill.versions[i]!;
    const a = texts[i - 1]!;
    const b = texts[i]!;
    const aligned = alignSections(a, b);
    // An undated version (the enrolled bill) closes at the next dated one.
    const toDate = to.date ?? bill.versions.slice(i + 1).find((v) => v.date)?.date ?? null;
    // An undated earlier version (the enrolled bill) opens at the last dated one before it.
    const fromDate = from.date ?? [...bill.versions.slice(0, i)].reverse().find((v) => v.date)?.date ?? null;
    changes.push({
      from: from.code,
      to: to.code,
      fromLabel: from.label,
      toLabel: to.label,
      counts: aligned.counts,
      sectionsFrom: a.length,
      sectionsTo: b.length,
      sections: aligned.sections,
      between: actionsBetween(bill.actions, fromDate, toDate).slice(0, 12),
      amendmentsAdopted: amendmentsAdopted(bill.amendments, fromDate, toDate).slice(0, 12),
    });
  }
  const report = { billId: bill.id, versions: bill.versions, changes };
  reportCache.set(cacheKey, report);
  if (reportCache.size > 24) reportCache.delete(reportCache.keys().next().value as string);
  return report;
}

/** Compares any two published versions, earlier first, with what was recorded in between. */
export async function compareVersions(bill: BillDetail, fromCode: string, toCode: string): Promise<VersionChange | null> {
  const i = bill.versions.findIndex((v) => v.code === fromCode);
  const j = bill.versions.findIndex((v) => v.code === toCode);
  if (i < 0 || j < 0 || i === j) return null;
  const [a, b] = i < j ? [i, j] : [j, i];
  const from = bill.versions[a]!;
  const to = bill.versions[b]!;
  const [x, y] = await Promise.all([versionSections(from), versionSections(to)]);
  const aligned = alignSections(x, y);
  const fromDate = from.date ?? [...bill.versions.slice(0, a)].reverse().find((v) => v.date)?.date ?? null;
  const toDate = to.date ?? bill.versions.slice(b + 1).find((v) => v.date)?.date ?? null;
  return {
    from: from.code,
    to: to.code,
    fromLabel: from.label,
    toLabel: to.label,
    counts: aligned.counts,
    sectionsFrom: x.length,
    sectionsTo: y.length,
    sections: aligned.sections,
    between: actionsBetween(bill.actions, fromDate, toDate).slice(0, 12),
    amendmentsAdopted: amendmentsAdopted(bill.amendments, fromDate, toDate).slice(0, 12),
  };
}

function find(sections: Section[], key: string): Section | undefined {
  return sections.find((s) => s.key === key);
}

/** The word-level diff of one section between two versions. `key` is the section's key in either version. */
export async function sectionDiff(
  bill: BillDetail,
  fromCode: string,
  toCode: string,
  key: string,
): Promise<SectionDiff | null> {
  const from = bill.versions.find((v) => v.code === fromCode);
  const to = bill.versions.find((v) => v.code === toCode);
  if (!from || !to) return null;
  const [a, b] = await Promise.all([versionSections(from), versionSections(to)]);
  const aligned = alignSections(a, b);
  const pair = aligned.pairs.find((p) => p.to?.key === key || p.from?.key === key);
  if (!pair) return null;
  const before = pair.from ? find(a, pair.from.key)?.text ?? '' : '';
  const after = pair.to ? find(b, pair.to.key)?.text ?? '' : '';
  return {
    billId: bill.id,
    from: fromCode,
    to: toCode,
    heading: (pair.to ?? pair.from)!.heading || 'Untitled section',
    status: pair.status,
    ops: wordDiff(before, after),
    fromUrl: from.url,
    toUrl: to.url,
  };
}

/** Sections of a version, for retrieval of passages relevant to a question. */
export async function latestSections(bill: BillDetail): Promise<{ sections: Section[]; url: string; label: string } | null> {
  const v = bill.versions.at(-1);
  if (!v) return null;
  return { sections: await versionSections(v), url: v.url, label: v.label };
}
