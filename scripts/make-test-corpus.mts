// Copies a small, real subset of data/corpus.sqlite into tests/fixtures/corpus.sqlite for the test suite.
import { rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { buildFts, createIndex } from '../server/corpus/ingest.ts';

const out = 'tests/fixtures/corpus.sqlite';
rmSync(out, { force: true });
const db = new Database(out);
createIndex(db);
db.exec(`ATTACH 'data/corpus.sqlite' AS src`);
db.exec(`INSERT INTO bills SELECT * FROM src.bills WHERE
  id IN ('117-hr-5376','118-hr-5376','119-hr-5376','118-hr-7521','117-hr-7521','119-hr-7521','117-hr-4346','118-hr-815')
  OR title LIKE '%insulin%' OR title LIKE '%tiktok%' OR title LIKE '%drug pric%' OR title LIKE '%foreign adversar%'
  OR rowid IN (SELECT rowid FROM src.bills WHERE rowid % 211 = 0)`);
db.exec(`INSERT INTO names SELECT * FROM src.names WHERE bill IN (SELECT rowid FROM bills)`);
db.exec(`INSERT INTO members SELECT * FROM src.members`);
db.exec(`INSERT INTO fec_totals SELECT * FROM src.fec_totals`);
db.exec(`INSERT INTO meta SELECT * FROM src.meta`);
buildFts(db);
db.exec('DETACH src');
db.exec('VACUUM');
const n = (db.prepare('SELECT count(*) AS n FROM bills').get() as { n: number }).n;
db.close();
process.stdout.write(`wrote ${out} with ${n} bills\n`);
