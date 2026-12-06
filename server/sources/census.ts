// Finds the congressional district for a street address with the US Census Bureau's geocoder (keyless).
// The address is sent once and never cached, recorded in a log or stored.
import { z } from 'zod';
import { getJson } from '../lib/http.ts';

const FIPS: Record<string, string> = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC', '12': 'FL',
  '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME',
  '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH',
  '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI',
  '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI',
  '56': 'WY', '60': 'AS', '66': 'GU', '69': 'MP', '72': 'PR', '78': 'VI',
};

const Geo = z.object({ GEOID: z.string(), NAME: z.string().optional() });
const Response = z.object({
  result: z.object({
    addressMatches: z.array(
      z.object({ matchedAddress: z.string(), geographies: z.record(z.string(), z.array(Geo).optional()) }),
    ),
  }),
});

export interface DistrictMatch {
  matchedAddress: string;
  state: string;
  /** "0" for an at-large seat; null for a territory or DC delegate seat read as such. */
  district: string;
}

/** Reads the 119th Congress district from a geocoder answer. */
export function districtOf(data: z.infer<typeof Response>): DistrictMatch | null {
  const m = data.result.addressMatches[0];
  if (!m) return null;
  const layer = Object.entries(m.geographies).find(([k]) => /^119th Congressional Districts$/i.test(k))?.[1]?.[0];
  if (!layer) return null;
  const state = FIPS[layer.GEOID.slice(0, 2)];
  if (!state) return null;
  const cd = layer.GEOID.slice(2);
  // The Census codes at-large seats 00 and delegate seats 98.
  const district = cd === '00' || cd === '98' ? '0' : String(Number(cd));
  return { matchedAddress: m.matchedAddress, state, district };
}

export async function districtFor(address: string): Promise<DistrictMatch | null> {
  const p = new URLSearchParams({
    address,
    benchmark: 'Public_AR_Current',
    // The 2025 vintage carries the 119th Congress's districts; the current one already has the lines for 2026.
    vintage: 'ACS2025_Current',
    layers: 'all',
    format: 'json',
  });
  const data = await getJson(`https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress?${p.toString()}`, Response, {
    ttlMs: 0,
    timeoutMs: 10_000,
    retries: 1,
  });
  return districtOf(data);
}
