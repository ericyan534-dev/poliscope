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
