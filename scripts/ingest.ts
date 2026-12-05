// Builds data/corpus.sqlite from GovInfo bulk BILLSTATUS data, the congress-legislators dataset and FEC bulk
// candidate summaries. Every source is public and needs no key.
//
//   npm run ingest -- [--congresses 117,118,119] [--bulk data/bulk] [--out data/corpus.sqlite] [--models data/models]
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import AdmZip from 'adm-zip';
import Database from 'better-sqlite3';
import { BILL_TYPES } from '../server/lib/bills.ts';
import { localEmbedder } from '../server/corpus/embed.ts';
import {
  buildFts,
  createIndex,
  embedBills,
  insertBills,
  insertFecSummary,
  insertMembers,
  setMeta,
} from '../server/corpus/ingest.ts';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const congresses = arg('congresses', '117,118,119').split(',').map(Number);
const bulkDir = arg('bulk', 'data/bulk');
const out = arg('out', 'data/corpus.sqlite');
const modelDir = arg('models', 'data/models');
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

async function main(): Promise<void> {
  mkdirSync(bulkDir, { recursive: true });
  mkdirSync(dirname(out), { recursive: true });
  mkdirSync(modelDir, { recursive: true });
  const tmp = `${out}.building`;
  rmSync(tmp, { force: true });
  const db = new Database(tmp);
  createIndex(db);

  for (const c of congresses) {
    await Promise.all(
      BILL_TYPES.map((t) =>
        download(
          `https://www.govinfo.gov/bulkdata/BILLSTATUS/${c}/${t}/BILLSTATUS-${c}-${t}.zip`,
          join(bulkDir, `BILLSTATUS-${c}-${t}.zip`),
        ),
      ),
    );
    for (const t of BILL_TYPES) {
      const zip = new AdmZip(join(bulkDir, `BILLSTATUS-${c}-${t}.zip`));
      const xmls = (function* () {
        for (const e of zip.getEntries()) if (e.entryName.endsWith('.xml')) yield e.getData().toString('utf8');
      })();
      const r = insertBills(db, xmls);
      log(`${c} ${t}: ${r.inserted} bills${r.failed ? `, ${r.failed} unreadable` : ''}`);
    }
  }
  buildFts(db);
  log('full-text index built');

  const legislators = [];
  for (const f of ['legislators-current', 'legislators-historical']) {
    const path = join(bulkDir, `${f}.json`);
    await download(`https://unitedstates.github.io/congress-legislators/${f}.json`, path);
    legislators.push(...(JSON.parse(readFileSync(path, 'utf8')) as Parameters<typeof insertMembers>[1]));
  }
  const firstYear = 1789 + (Math.min(...congresses) - 1) * 2;
  const members = insertMembers(db, legislators, `${firstYear}-01-01`);
  log(`${members} members with FEC ids`);

  const fecIds = new Set(
    (db.prepare('SELECT fec_ids FROM members').all() as { fec_ids: string }[]).flatMap(
      (r) => JSON.parse(r.fec_ids) as string[],
    ),
  );
  const cycles = Array.from(new Set(congresses.flatMap((c) => [1789 + (c - 1) * 2 + 1, 1789 + (c - 1) * 2 + 3])));
  for (const cycle of cycles) {
    const yy = String(cycle).slice(2);
    const path = join(bulkDir, `weball${yy}.zip`);
    try {
      await download(`https://www.fec.gov/files/bulk-downloads/${cycle}/weball${yy}.zip`, path);
    } catch {
      log(`FEC ${cycle}: no summary file yet`);
      continue;
    }
    const entry = new AdmZip(path).getEntries().find((e) => e.entryName.endsWith('.txt'));
    if (!entry) continue;
    log(`FEC ${cycle}: ${insertFecSummary(db, entry.getData().toString('latin1'), cycle, fecIds)} candidates`);
  }

  const embedder = await localEmbedder(modelDir, true);
  let last = 0;
  await embedBills(db, embedder, (done, total) => {
    if (done - last >= 5000 || done === total) {
      last = done;
      log(`embedded ${done}/${total}`);
    }
  });

  setMeta(db, {
    built_at: new Date().toISOString(),
    congresses: congresses.join(','),
    embedding_model: embedder.id,
    fec_cycles: cycles.join(','),
  });
  db.exec('VACUUM');
  db.close();
  renameSync(tmp, out);
  log(`wrote ${out}`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
