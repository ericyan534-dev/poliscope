// Adds every member's vote on passing bills and resolutions, 113th Congress on, to a built index. The roll calls come
// from Voteview's per-Congress files, which compile the House Clerk's and the Senate's own records; each roll call
// keeps the chamber's roll number, so every vote links back to the chamber's record.
//
//   npm run ingest:votes -- [--corpus data/corpus.sqlite] [--bulk data/bulk]
import { createReadStream, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import Database from 'better-sqlite3';
import { VOTES_SCHEMA } from '../server/corpus/extras.ts';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}
const corpusPath = arg('corpus', 'data/corpus.sqlite');
const bulkDir = join(arg('bulk', 'data/bulk'), 'voteview');
const log = (msg: string) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${msg}\n`);

async function download(url: string, path: string): Promise<void> {
  if (existsSync(path)) return;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'PoliScope ingest' } });
      if (!res.ok) throw new Error(`${res.status}`);
      writeFileSync(`${path}.part`, Buffer.from(await res.arrayBuffer()));
      renameSync(`${path}.part`, path);
      return;
    } catch (err) {
      if (attempt === 4) throw new Error(`Download failed for ${url}`, { cause: err });
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

/** Splits one CSV line, honouring double quotes. */
export function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i]!;
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

async function* rows(path: string): AsyncGenerator<Record<string, string>> {
  const rl = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity });
  let head: string[] | null = null;
  for await (const line of rl) {
    if (!line) continue;
    const cells = csvLine(line);
    if (!head) {
      head = cells;
      continue;
    }
    const r: Record<string, string> = {};
    head.forEach((h, i) => (r[h] = cells[i] ?? ''));
    yield r;
  }
}

/** Questions that decide whether a measure passes. Amendments, cloture, nominations and motions are left out. */
export const PASSAGE =
  /^(On Passage|On Passage of the Bill|On Motion to Suspend the Rules and (Pass|Agree|Concur)|On Agreeing to the Resolution|On Agreeing to the Conference Report|On the Conference Report|On Motion to Concur|On the Joint Resolution|On the Resolution|On the Concurrent Resolution|On Overriding the Veto|Passage, Objections of the President)/i;

const TYPES: [RegExp, string][] = [
  [/^HCONRES/, 'hconres'],
  [/^SCONRES/, 'sconres'],
  [/^HJRES/, 'hjres'],
  [/^SJRES/, 'sjres'],
  [/^HRES/, 'hres'],
  [/^SRES/, 'sres'],
  [/^HR/, 'hr'],
  [/^S/, 's'],
];

/** "HJRES7" in the 118th Congress to "118-hjres-7". */
export function billIdOf(congress: number, billNumber: string): string | null {
  const m = /^([A-Z]+)(\d+)$/.exec(billNumber.trim().toUpperCase());
  if (!m) return null;
  const type = TYPES.find(([re]) => re.test(m[1]!))?.[1];
  if (!type || type.toUpperCase() !== m[1]) return null;
  return `${congress}-${type}-${Number(m[2])}`;
}

/** Voteview cast codes: 1 to 3 are yea, 4 to 6 nay, 7 and 8 present, 9 not voting. 0 means not a member then. */
export function castOf(code: number): number | null {
  if (code >= 1 && code <= 3) return 1;
  if (code >= 4 && code <= 6) return 2;
  if (code === 7 || code === 8) return 3;
  if (code === 9) return 4;
  return null;
}

async function main(): Promise<void> {
  mkdirSync(bulkDir, { recursive: true });
  const db = new Database(corpusPath);
  db.exec(VOTES_SCHEMA);
  db.exec('DELETE FROM roll_calls; DELETE FROM member_votes;');
  const congresses = (db.prepare('SELECT DISTINCT congress FROM bills ORDER BY congress').all() as { congress: number }[]).map((r) => r.congress);
  const hasBill = db.prepare('SELECT title FROM bills WHERE id = ?');
  const insertRoll = db.prepare(
    'INSERT INTO roll_calls (key, chamber, congress, session, roll, date, bill_id, question, result, yea, nay) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  );
  const insertVote = db.prepare('INSERT OR REPLACE INTO member_votes (bioguide, roll_key, cast) VALUES (?,?,?)');
  let rollsKept = 0;
  let votesKept = 0;
  for (const congress of congresses) {
    for (const ch of ['H', 'S'] as const) {
      const files = ['rollcalls', 'members', 'votes'].map((k) => {
        const f = `${ch}${congress}_${k}.csv`;
        return { k, f, path: join(bulkDir, f) };
      });
      for (const { k, f, path } of files) await download(`https://voteview.com/static/data/out/${k}/${f}`, path);
      const chamber = ch === 'H' ? 'House' : 'Senate';
      const keyOf = new Map<number, number>();
      const rollRows: unknown[][] = [];
      for await (const r of rows(files[0]!.path)) {
        if (!PASSAGE.test(r.vote_question ?? '')) continue;
        const billId = billIdOf(congress, r.bill_number ?? '');
        if (!billId) continue;
        const bill = hasBill.get(billId) as { title: string } | undefined;
        // A House rule ("Providing for consideration of ...") is procedure, not a measure's own passage.
        if (!bill || /^Providing for (the )?consideration/i.test(bill.title)) continue;
        const rollnumber = Number(r.rollnumber);
        const key = congress * 100_000 + (ch === 'H' ? 0 : 50_000) + rollnumber;
        keyOf.set(rollnumber, key);
        rollRows.push([
          key,
          chamber,
          congress,
          Number(r.session) || null,
          Number(r.clerk_rollnumber) || rollnumber,
          r.date,
          billId,
          r.vote_question,
          r.vote_result,
          Number(r.yea_count) || 0,
          Number(r.nay_count) || 0,
        ]);
      }
      const bioOf = new Map<number, string>();
      for await (const r of rows(files[1]!.path)) if (r.bioguide_id) bioOf.set(Number(r.icpsr), r.bioguide_id);
      const voteRows: [string, number, number][] = [];
      for await (const r of rows(files[2]!.path)) {
        const key = keyOf.get(Number(r.rollnumber));
        if (!key) continue;
        const bio = bioOf.get(Number(r.icpsr));
        const cast = castOf(Number(r.cast_code));
        if (bio && cast) voteRows.push([bio, key, cast]);
      }
      db.transaction(() => {
        for (const r of rollRows) insertRoll.run(...r);
        for (const v of voteRows) insertVote.run(...v);
      })();
      rollsKept += rollRows.length;
      votesKept += voteRows.length;
      log(`${congress} ${chamber}: ${rollRows.length} passage roll calls, ${voteRows.length} member votes`);
    }
  }
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('votes_built_at', new Date().toISOString());
  db.exec('ANALYZE');
  db.exec('VACUUM');
  db.close();
  log(`done: ${rollsKept} roll calls, ${votesKept} member votes`);
}

if (process.argv[1]?.endsWith('ingest-votes.ts')) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
