// Bills this visitor opened, kept only in this browser so a returning visitor can pick up where they left off.
// Only public facts about the bill are stored: its id, citation, title and status. Questions are never stored.
export interface RecentBill {
  id: string;
  citation: string;
  congress: number;
  title: string;
  status: string;
  viewedAt: number;
}

const KEY = 'poliscope.recent-bills';
const MAX = 6;

export function readRecent(): RecentBill[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as RecentBill[]) : [];
    return Array.isArray(list) ? list.filter((b) => typeof b?.id === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberBill(b: Omit<RecentBill, 'viewedAt'>): void {
  try {
    const list = [{ ...b, viewedAt: Date.now() }, ...readRecent().filter((x) => x.id !== b.id)].slice(0, MAX);
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private browsing or a full store: the page works without it.
  }
}

export function clearRecent(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
