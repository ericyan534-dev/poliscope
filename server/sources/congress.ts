// Congress.gov API v3: the latest action on a bill in the current Congress, newer than the daily bulk file.
import { z } from 'zod';
import type { BillDetail } from '../../shared/types.ts';
import { getJson } from '../lib/http.ts';

const BillResponse = z.object({
  bill: z.object({
    latestAction: z.object({ actionDate: z.string(), text: z.string() }).optional(),
    updateDate: z.string().optional(),
  }),
});

export async function freshen(bill: BillDetail, apiKey: string): Promise<BillDetail> {
  // The key travels in a header, never in the URL, so it cannot reach a log or the response cache key.
  const url = `https://api.congress.gov/v3/bill/${bill.congress}/${bill.type}/${bill.number}?format=json`;
  try {
    const data = await getJson(url, BillResponse, { ttlMs: 6 * 3600_000, timeoutMs: 6000, retries: 0, headers: { 'x-api-key': apiKey } });
    const latest = data.bill.latestAction;
    if (latest && (!bill.latestAction || latest.actionDate > bill.latestAction.date)) {
      return {
        ...bill,
        latestAction: { date: latest.actionDate, text: latest.text },
        source: { ...bill.source, freshness: `Latest action from the Congress.gov API, ${latest.actionDate}` },
      };
    }
    return bill;
  } catch {
    // The bulk record stands on its own; freshness is a bonus.
    return bill;
  }
}
