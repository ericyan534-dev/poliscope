// GovInfo is PoliScope's backbone: bill status and every text version come from its keyless bulk data and packages.
import type { BillDetail, TextVersion } from '../../shared/types.ts';
import { billStatusUrl, type BillKey } from '../lib/bills.ts';
import { getText } from '../lib/http.ts';
import { parseSections, type Section } from '../dna/sections.ts';
import { parseBillStatus } from './billstatus.ts';
import { CURRENT_CONGRESS } from '../corpus/resolve.ts';

const DAY = 24 * 3600_000;

export async function fetchBill(key: BillKey): Promise<BillDetail> {
  const url = billStatusUrl(key.congress, key.type, key.number);
  // Bill status for a finished Congress is frozen; the current one is refreshed every few hours.
  const xml = await getText(url, { ttlMs: key.congress < CURRENT_CONGRESS ? 30 * DAY : 6 * 3600_000, maxBytes: 8 << 20 });
  const parsed = parseBillStatus(xml);
  const { updated, ...rest } = parsed;
  return { ...rest, source: { billStatusUrl: url, fetched: updated, freshness: null } };
}

const sectionCache = new Map<string, Section[]>();
const SECTION_CACHE_LIMIT = 16;

/** The sections of one published text version. Published text never changes, so it is cached for a year. */
export async function versionSections(version: TextVersion): Promise<Section[]> {
  const hit = sectionCache.get(version.xmlUrl);
  if (hit) return hit;
  const xml = await getText(version.xmlUrl, { ttlMs: 365 * DAY, maxBytes: 24 << 20, timeoutMs: 30_000 });
  const sections = parseSections(xml);
  sectionCache.set(version.xmlUrl, sections);
  while (sectionCache.size > SECTION_CACHE_LIMIT) sectionCache.delete(sectionCache.keys().next().value as string);
  return sections;
}
