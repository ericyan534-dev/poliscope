// Bill identifiers, citations and public URLs.
import type { BillType } from '../../shared/types.ts';

export const BILL_TYPES: readonly BillType[] = ['hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres'];

export function isBillType(t: string): t is BillType {
  return (BILL_TYPES as readonly string[]).includes(t);
}

const CITATION: Record<BillType, string> = {
  hr: 'H.R.',
  s: 'S.',
  hjres: 'H.J.Res.',
  sjres: 'S.J.Res.',
  hconres: 'H.Con.Res.',
  sconres: 'S.Con.Res.',
  hres: 'H.Res.',
  sres: 'S.Res.',
};

const URL_KIND: Record<BillType, string> = {
  hr: 'house-bill',
  s: 'senate-bill',
  hjres: 'house-joint-resolution',
  sjres: 'senate-joint-resolution',
  hconres: 'house-concurrent-resolution',
  sconres: 'senate-concurrent-resolution',
  hres: 'house-resolution',
  sres: 'senate-resolution',
};

export function citationFor(type: BillType, number: number): string {
  return `${CITATION[type]} ${number}`;
}

export function ordinal(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`;
}

export function billPageUrl(congress: number, type: BillType, number: number): string {
  return `https://www.congress.gov/bill/${ordinal(congress)}-congress/${URL_KIND[type]}/${number}`;
}

export function billStatusUrl(congress: number, type: BillType, number: number): string {
  return `https://www.govinfo.gov/bulkdata/BILLSTATUS/${congress}/${type}/BILLSTATUS-${congress}${type}${number}.xml`;
}

const BILL_ID = /^(\d{2,3})-(hr|s|hjres|sjres|hconres|sconres|hres|sres)-(\d{1,5})$/;

export interface BillKey {
  congress: number;
  type: BillType;
  number: number;
}

/** Validates an id such as "117-hr-5376". Returns null for anything else. */
export function parseBillId(id: string): BillKey | null {
  const m = BILL_ID.exec(id);
  if (!m) return null;
  const congress = Number(m[1]);
  const type = m[2] as BillType;
  const number = Number(m[3]);
  if (congress < 93 || congress > 130 || number < 1) return null;
  return { congress, type, number };
}

export function billId(k: BillKey): string {
  return `${k.congress}-${k.type}-${k.number}`;
}

const VERSION_LABELS: Record<string, string> = {
  ih: 'Introduced in House',
  is: 'Introduced in Senate',
  rh: 'Reported in House',
  rs: 'Reported in Senate',
  rfs: 'Referred in Senate',
  rfh: 'Referred in House',
  rds: 'Received in Senate',
  rdh: 'Received in House',
  eh: 'Engrossed in House',
  es: 'Engrossed in Senate',
  pcs: 'Placed on Calendar Senate',
  pch: 'Placed on Calendar House',
  eas: 'Engrossed Amendment Senate',
  eah: 'Engrossed Amendment House',
  ats: 'Agreed to Senate',
  ath: 'Agreed to House',
  enr: 'Enrolled Bill',
  publ: 'Public Law',
};

export function versionLabel(code: string): string {
  return VERSION_LABELS[code] ?? code.toUpperCase();
}

const STAGE_RANK: Record<string, number> = {
  ih: 10,
  is: 10,
  rih: 15,
  ris: 15,
  rh: 20,
  rs: 20,
  rch: 22,
  rcs: 22,
  eh: 30,
  es: 30,
  ath: 30,
  ats: 30,
  rfs: 34,
  rfh: 34,
  rds: 34,
  rdh: 34,
  pcs: 35,
  pch: 35,
  eas: 40,
  eah: 40,
  enr: 60,
  publ: 70,
};

export function stageRank(code: string): number {
  return STAGE_RANK[code] ?? 50;
}

/** "https://www.govinfo.gov/content/pkg/BILLS-117hr5376eas/xml/BILLS-117hr5376eas.xml" -> "eas"; PLAW -> "publ". */
export function versionCodeFromUrl(url: string): string | null {
  const bills = /BILLS-\d+[a-z]+\d+([a-z]+)\//.exec(url);
  if (bills?.[1]) return bills[1];
  if (/PLAW-\d+publ\d+/.test(url)) return 'publ';
  return null;
}

/** The human-readable govinfo page for a version's XML URL. */
export function versionPageUrl(xmlUrl: string): string {
  const pkg = /\/pkg\/([A-Za-z0-9-]+)\//.exec(xmlUrl);
  return pkg?.[1] ? `https://www.govinfo.gov/app/details/${pkg[1]}` : xmlUrl;
}

/** "TIM" -> "Tim", "McCARTHY" stays as written when it already mixes case. */
export function nameCase(s: string): string {
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase()) : s;
}

