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

// Tables added by scripts/ingest-votes.ts: passage roll calls and each member's vote on them.
export const VOTES_SCHEMA = `
CREATE TABLE IF NOT EXISTS roll_calls (
  key INTEGER PRIMARY KEY, chamber TEXT NOT NULL, congress INTEGER NOT NULL, session INTEGER, roll INTEGER NOT NULL,
  date TEXT NOT NULL, bill_id TEXT NOT NULL, question TEXT NOT NULL, result TEXT, yea INTEGER, nay INTEGER
);
CREATE INDEX IF NOT EXISTS roll_calls_by_bill ON roll_calls(bill_id);
CREATE TABLE IF NOT EXISTS member_votes (
  bioguide TEXT NOT NULL, roll_key INTEGER NOT NULL, cast INTEGER NOT NULL, PRIMARY KEY (bioguide, roll_key)
) WITHOUT ROWID;
`;
