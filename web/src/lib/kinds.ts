import type { PassageKind } from '../../../shared/types.ts';

/** Sources are coloured by what they are: the congressional record, lobbying filings, or campaign money. */
export function kindClass(kind: PassageKind): 'k-record' | 'k-lobby' | 'k-money' {
  if (kind === 'lobbying') return 'k-lobby';
  if (kind === 'finance') return 'k-money';
  return 'k-record';
}
