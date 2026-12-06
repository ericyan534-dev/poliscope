// Bills this visitor chose to follow, kept only in this browser. Only public facts about each bill are stored.
export interface SavedBill {
  id: string;
  citation: string;
  congress: number;
  title: string;
  status: string;
  /** The status when the visitor saved it, so the list can say when it has moved since. */
  statusWhenSaved: string;
  savedAt: number;
}

const KEY = 'poliscope.saved-bills';
const MAX = 50;

export function readSaved(): SavedBill[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedBill[]) : [];
    return Array.isArray(list) ? list.filter((b) => typeof b?.id === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function write(list: SavedBill[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    window.dispatchEvent(new Event('poliscope:saved'));
  } catch {
    // Private browsing or a full store: the page works without it.
  }
}

export function isSaved(id: string): boolean {
  return readSaved().some((b) => b.id === id);
}

export function saveBill(b: Omit<SavedBill, 'savedAt' | 'statusWhenSaved'>): void {
  const old = readSaved().find((x) => x.id === b.id);
  write([{ ...b, statusWhenSaved: old?.statusWhenSaved ?? b.status, savedAt: old?.savedAt ?? Date.now() }, ...readSaved().filter((x) => x.id !== b.id)]);
}

/** Refreshes the stored status of a saved bill when its page is opened, keeping the status it had when saved. */
export function touchSaved(b: { id: string; status: string; title: string }): void {
  const list = readSaved();
  const i = list.findIndex((x) => x.id === b.id);
  if (i < 0 || (list[i]!.status === b.status && list[i]!.title === b.title)) return;
  list[i] = { ...list[i]!, status: b.status, title: b.title };
  write(list);
}

export function unsaveBill(id: string): void {
  write(readSaved().filter((b) => b.id !== id));
}
