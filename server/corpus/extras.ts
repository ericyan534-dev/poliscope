// Tables added to the index by scripts/ingest-extras.ts: members, committees and campaign committees.
export const EXTRAS_SCHEMA = `
CREATE TABLE IF NOT EXISTS people (
  bioguide TEXT PRIMARY KEY, name TEXT NOT NULL, party TEXT, state TEXT, district TEXT, chamber TEXT,
  lis TEXT, fec_ids TEXT NOT NULL, terms TEXT NOT NULL, current INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS people_by_lis ON people(lis);
CREATE TABLE IF NOT EXISTS committees (code TEXT PRIMARY KEY, name TEXT NOT NULL, chamber TEXT NOT NULL, parent TEXT);
CREATE TABLE IF NOT EXISTS committee_members (code TEXT NOT NULL, bioguide TEXT NOT NULL, rank INTEGER, title TEXT, party TEXT);
CREATE INDEX IF NOT EXISTS committee_members_by_person ON committee_members(bioguide);
CREATE TABLE IF NOT EXISTS fec_committees (cmte_id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT, designation TEXT, connected_org TEXT);
CREATE TABLE IF NOT EXISTS member_pacs (cand_id TEXT NOT NULL, cycle INTEGER NOT NULL, cmte_id TEXT NOT NULL, total REAL NOT NULL, n INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS member_pacs_by_cand ON member_pacs(cand_id, cycle);
CREATE INDEX IF NOT EXISTS bills_by_sponsor ON bills(json_extract(sponsor, '$.bioguideId'));
`;
