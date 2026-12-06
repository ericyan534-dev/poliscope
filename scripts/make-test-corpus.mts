// Copies a small, real subset of data/corpus.sqlite into tests/fixtures/corpus.sqlite for the test suite.
import { rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { buildFts, createIndex } from '../server/corpus/ingest.ts';
import { EXTRAS_SCHEMA, VOTES_SCHEMA } from '../server/corpus/extras.ts';

const src = process.argv[2] ?? 'data/corpus.sqlite';
// Members whose campaign money the tests read.
const MEMBERS = ['S001196', 'K000391', 'G000583'];

const out = 'tests/fixtures/corpus.sqlite';
rmSync(out, { force: true });
const db = new Database(out);
createIndex(db);
db.exec(`ATTACH '${src}' AS src`);
db.exec(`INSERT INTO bills SELECT * FROM src.bills WHERE
  id IN ('117-hr-5376','118-hr-5376','119-hr-5376','118-hr-7521','117-hr-7521','119-hr-7521','117-hr-4346','118-hr-815')
  OR json_extract(sponsor, '$.bioguideId') IN ('S001196', 'K000391', 'G000583')
  OR title LIKE '%insulin%' OR title LIKE '%tiktok%' OR title LIKE '%drug pric%' OR title LIKE '%foreign adversar%'
  OR rowid IN (SELECT rowid FROM src.bills WHERE rowid % 211 = 0 AND type NOT IN ('hres', 'sres'))`);
db.exec(`INSERT INTO names SELECT * FROM src.names WHERE bill IN (SELECT rowid FROM bills)`);
db.exec(`INSERT INTO members SELECT * FROM src.members`);
db.exec(`INSERT INTO fec_totals SELECT * FROM src.fec_totals`);
db.exec(`INSERT INTO meta SELECT * FROM src.meta`);
db.exec(EXTRAS_SCHEMA);
const hasExtras = db.prepare("SELECT 1 FROM src.sqlite_master WHERE name = 'people'").get();
if (hasExtras) {
  db.exec(`INSERT INTO people SELECT * FROM src.people`);
  db.exec(`INSERT INTO committees SELECT * FROM src.committees`);
  db.exec(`INSERT INTO committee_members SELECT * FROM src.committee_members`);
  const ids = MEMBERS.map((m) => `'${m}'`).join(',');
  db.exec(`INSERT INTO member_pacs SELECT * FROM src.member_pacs WHERE cand_id IN (SELECT value FROM src.people, json_each(src.people.fec_ids) WHERE bioguide IN (${ids}))`);
  db.exec(`INSERT INTO fec_committees SELECT * FROM src.fec_committees WHERE cmte_id IN (SELECT cmte_id FROM member_pacs)`);
}
db.exec(VOTES_SCHEMA);
if (db.prepare("SELECT 1 FROM src.sqlite_master WHERE name = 'member_votes'").get()) {
  const ids = MEMBERS.map((m) => `'${m}'`).join(',');
  db.exec(`INSERT INTO member_votes SELECT * FROM src.member_votes WHERE bioguide IN (${ids})`);
  db.exec(`INSERT INTO roll_calls SELECT * FROM src.roll_calls WHERE key IN (SELECT roll_key FROM member_votes)`);
}
buildFts(db);
db.exec('DETACH src');
db.exec('VACUUM');
const n = (db.prepare('SELECT count(*) AS n FROM bills').get() as { n: number }).n;
db.close();
process.stdout.write(`wrote ${out} with ${n} bills\n`);
