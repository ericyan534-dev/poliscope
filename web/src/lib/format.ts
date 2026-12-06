import type { BillSummary } from '../../../shared/types.ts';

export function ordinal(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`;
}

export function longDate(iso: string | null | undefined): string {
  if (!iso) return 'Undated';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** A count with thousands separators. */
export function num(n: number): string {
  return n.toLocaleString('en-US');
}

export function money(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function host(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function memberLine(m: BillSummary['sponsor']): string {
  if (!m) return 'No sponsor recorded';
  // Non-breaking hyphens keep a party code such as R‑LA‑3 on one line.
  return `${m.name} (${m.party}\u2011${m.state}${m.district ? `\u2011${m.district}` : ''})`;
}

export function billLine(b: BillSummary): string {
  return `${b.citation} · ${ordinal(b.congress)} Congress`;
}

const PLAIN: Record<string, string> = {
  ih: 'As introduced',
  is: 'As introduced',
  rh: 'As reported by committee',
  rs: 'As reported by committee',
  eh: 'As passed by the House',
  es: 'As passed by the Senate',
  rfs: 'As received in the Senate',
  rds: 'As received in the Senate',
  rfh: 'As received in the House',
  rdh: 'As received in the House',
  pcs: 'As placed on the Senate calendar',
  pch: 'As placed on the House calendar',
  eas: 'As amended and passed by the Senate',
  eah: 'As amended and passed by the House',
  ats: 'As agreed to in the Senate',
  ath: 'As agreed to in the House',
  enr: 'As enrolled for the President',
  publ: 'As enacted into law',
};

/** A text version in plain words ("As passed by the House"), for readers who do not know GPO's version names. */
export function plainVersion(code: string, official: string): string {
  return PLAIN[code] ?? official;
}

/** Lowercases only the first letter, so "As passed by the House" reads "as passed by the House" mid-sentence. */
export function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
