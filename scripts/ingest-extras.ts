// Adds members, committees and campaign committees to a built index: member profiles from congress-legislators,
// current committee rosters, FEC committee names, and each member's contributions from PACs and other committees.
//
//   npm run ingest:extras -- [--corpus data/corpus.sqlite] [--bulk data/bulk]
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import Database from 'better-sqlite3';
import { EXTRAS_SCHEMA } from '../server/corpus/extras.ts';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}
const corpusPath = arg('corpus', 'data/corpus.sqlite');
const bulkDir = arg('bulk', 'data/bulk');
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
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

interface Term {
  type: 'rep' | 'sen';
  start: string;
  end: string;
  state: string;
  district?: number;
  party?: string;
}
interface Legislator {
  id: { bioguide?: string; lis?: string; fec?: string[] };
  name: { official_full?: string; first?: string; last?: string };
  terms: Term[];
}


async function main(): Promise<void> {
  const db = new Database(corpusPath);
  db.exec(EXTRAS_SCHEMA);
  for (const t of ['people', 'committees', 'committee_members', 'fec_committees', 'member_pacs']) db.exec(`DELETE FROM ${t}`);

  // Members who served in the indexed Congresses.
  const since = `${1789 + (Math.min(...(db.prepare('SELECT DISTINCT congress FROM bills').all() as { congress: number }[]).map((r) => r.congress)) - 1) * 2}-01-01`;
  const people: { l: Legislator; current: boolean }[] = [];
  for (const f of ['legislators-current', 'legislators-historical']) {
    const path = join(bulkDir, `${f}.json`);
    await download(`https://unitedstates.github.io/congress-legislators/${f}.json`, path);
    for (const l of JSON.parse(readFileSync(path, 'utf8')) as Legislator[]) people.push({ l, current: f === 'legislators-current' });
  }
  const insertPerson = db.prepare(
    'INSERT OR REPLACE INTO people (bioguide, name, party, state, district, chamber, lis, fec_ids, terms, current) VALUES (?,?,?,?,?,?,?,?,?,?)',
  );
  let n = 0;
  db.transaction(() => {
    for (const { l, current } of people) {
      if (!l.id.bioguide || !l.terms.some((t) => t.end >= since)) continue;
      const last = l.terms.at(-1)!;
      const name = l.name.official_full ?? `${l.name.first ?? ''} ${l.name.last ?? ''}`.trim();
      const terms = l.terms
        .filter((t) => t.end >= '1990-01-01')
        .map((t) => ({ type: t.type, start: t.start, end: t.end, state: t.state, district: t.district ?? null, party: t.party ?? null }));
      insertPerson.run(
        l.id.bioguide,
        name,
        last.party ?? null,
        last.state,
        last.type === 'rep' && last.district !== undefined ? String(last.district) : null,
        last.type === 'sen' ? 'Senate' : 'House',
        l.id.lis ?? null,
        JSON.stringify(l.id.fec ?? []),
        JSON.stringify(terms),
        current ? 1 : 0,
      );
      n += 1;
    }
  })();
  log(`${n} members`);

  // Current committees and their members.
  const cPath = join(bulkDir, 'committees-current.json');
  const mPath = join(bulkDir, 'committee-membership-current.json');
  await download('https://unitedstates.github.io/congress-legislators/committees-current.json', cPath);
  await download('https://unitedstates.github.io/congress-legislators/committee-membership-current.json', mPath);
  const committees = JSON.parse(readFileSync(cPath, 'utf8')) as {
    thomas_id: string;
    name: string;
    type: string;
    subcommittees?: { thomas_id: string; name: string }[];
  }[];
  const roster = JSON.parse(readFileSync(mPath, 'utf8')) as Record<string, { bioguide: string; rank?: number; title?: string; party?: string }[]>;
  const insertCommittee = db.prepare('INSERT OR REPLACE INTO committees (code, name, chamber, parent) VALUES (?,?,?,?)');
  const insertMember = db.prepare('INSERT INTO committee_members (code, bioguide, rank, title, party) VALUES (?,?,?,?,?)');
  db.transaction(() => {
    for (const c of committees) {
      const chamber = c.type === 'senate' ? 'Senate' : c.type === 'house' ? 'House' : 'Joint';
      insertCommittee.run(c.thomas_id, c.name, chamber, null);
      for (const s of c.subcommittees ?? []) insertCommittee.run(`${c.thomas_id}${s.thomas_id}`, s.name, chamber, c.thomas_id);
    }
    for (const [code, list] of Object.entries(roster)) {
      for (const m of list) insertMember.run(code, m.bioguide, m.rank ?? null, m.title ?? null, m.party ?? null);
    }
  })();
  log(`${committees.length} committees, ${Object.values(roster).reduce((s, l) => s + l.length, 0)} seats`);

  // FEC committee names and committee-to-candidate contributions, for the members' candidate ids.
  const fecIds = new Set(
    (db.prepare('SELECT fec_ids FROM people').all() as { fec_ids: string }[]).flatMap((r) => JSON.parse(r.fec_ids) as string[]),
  );
  const cycles = (db.prepare("SELECT value FROM meta WHERE key = 'fec_cycles'").get() as { value: string } | undefined)?.value
    .split(',')
    .map(Number) ?? [];
  const insertCmte = db.prepare('INSERT OR REPLACE INTO fec_committees (cmte_id, name, type, designation, connected_org) VALUES (?,?,?,?,?)');
  const insertPac = db.prepare('INSERT INTO member_pacs (cand_id, cycle, cmte_id, total, n) VALUES (?,?,?,?,?)');
  for (const cycle of cycles) {
    const yy = String(cycle).slice(2);
    const cm = join(bulkDir, `cm${yy}.zip`);
    const pas = join(bulkDir, `pas2${yy}.zip`);
    try {
      await download(`https://www.fec.gov/files/bulk-downloads/${cycle}/cm${yy}.zip`, cm);
      await download(`https://www.fec.gov/files/bulk-downloads/${cycle}/pas2${yy}.zip`, pas);
    } catch {
      log(`FEC ${cycle}: no files yet`);
      continue;
    }
    const cmText = new AdmZip(cm).getEntries().find((e) => e.entryName.endsWith('.txt'))!.getData().toString('latin1');
    db.transaction(() => {
      for (const line of cmText.split('\n')) {
        const c = line.split('|');
        if (c.length < 14 || !c[0]) continue;
        insertCmte.run(c[0], c[1], c[9] || null, c[8] || null, c[13] || null);
      }
    })();
    // pas2: CMTE_ID|...|TRANSACTION_TP (6th)|...|TRANSACTION_AMT (15th)|OTHER_ID|CAND_ID (17th)|...
    const sums = new Map<string, { total: number; n: number }>();
    const pasText = new AdmZip(pas).getEntries().find((e) => e.entryName.endsWith('.txt'))!.getData().toString('latin1');
    for (const line of pasText.split('\n')) {
      const c = line.split('|');
      if (c.length < 17 || c[5] !== '24K') continue; // direct contributions to the candidate's committee
      const cand = c[16]!;
      if (!fecIds.has(cand)) continue;
      const key = `${cand}|${c[0]}`;
      const s = sums.get(key) ?? { total: 0, n: 0 };
      s.total += Number(c[14]) || 0;
      s.n += 1;
      sums.set(key, s);
    }
    db.transaction(() => {
      for (const [key, s] of sums) {
        const [cand, cmte] = key.split('|');
        insertPac.run(cand, cycle, cmte, s.total, s.n);
      }
    })();
    log(`FEC ${cycle}: ${sums.size} committee-to-member pairs`);
  }

  // Keep each member's 30 largest givers per cycle; the page shows the top 15.
  db.exec(`DELETE FROM member_pacs WHERE rowid IN (
    SELECT rowid FROM (SELECT rowid, row_number() OVER (PARTITION BY cand_id, cycle ORDER BY total DESC) AS r FROM member_pacs) WHERE r > 30)`);
  db.exec('DELETE FROM fec_committees WHERE cmte_id NOT IN (SELECT DISTINCT cmte_id FROM member_pacs)');
  log(`${(db.prepare('SELECT count(*) AS n FROM member_pacs').get() as { n: number }).n} giver rows kept`);
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('extras_built_at', new Date().toISOString());
  db.exec('ANALYZE');
  db.exec('VACUUM');
  db.close();
  log('done');
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
