# PoliScope

<a href="https://poliscope.liqianyan.com"><img src="docs/media/route.gif" alt="The Inflation Reduction Act's route through Congress in PoliScope: introduced in the House, passed the House, passed the Senate, became law" width="100%"></a>

PoliScope answers questions about US federal bills and shows where every sentence comes from. Ask about a bill by
number, name or topic and you get its route through Congress, how its text changed between versions, who lobbied on
it and what its sponsors raised, with each claim linked to GovInfo, Congress.gov, the Senate's lobbying filings or
the FEC.

**Try it at [poliscope.liqianyan.com](https://poliscope.liqianyan.com).** No account; it covers every bill and
resolution from the 108th to the 119th Congress (2003 to today), 174,090 in all, with every member's votes on passing
them, lobbying reports from 1999 and campaign money from 2004.

[![Live app](https://img.shields.io/badge/live-poliscope.liqianyan.com-003da5)](https://poliscope.liqianyan.com)
[![ci](https://github.com/ericyan534-dev/poliscope/actions/workflows/ci.yml/badge.svg?branch=v1)](https://github.com/ericyan534-dev/poliscope/actions/workflows/ci.yml)
[![Congresses](https://img.shields.io/badge/Congress-108th%E2%80%93119th-00843d)](https://poliscope.liqianyan.com/about)
[![License: MIT](https://img.shields.io/badge/license-MIT-49515d)](LICENSE)

## Ask it something

Here is a question and the answer the live app gave on December 5, 2026, with its sources as it cited them:

> **What changed in the Inflation Reduction Act between the House and the Senate?**
>
> Comparing the text placed on the Senate calendar (identical to the version passed by the House, containing 590
> sections) with the version amended and passed by the Senate (containing 154 sections), 43 sections were added, 479
> sections were removed, 104 sections were changed, and 7 sections remained unchanged [1][2][3].
>
> Added provisions include a special rule to delay selection and negotiation of biologics for biosimilar market entry,
> an excise tax on drug manufacturers during noncompliance periods, an extension of a moratorium relating to
> anti-kickback statute safe harbor protection for prescription drug rebates, expanded eligibility for low-income
> subsidies under Medicare part D, and appropriate cost-sharing for covered insulin products under Medicare part D [3].
> Removed provisions include non-Federal land forest restoration projects, rural water programs and grants, the rural
> energy savings and partnership programs, and assistance for certain farm loan borrowers [3]. Changed provisions
> include the corporate alternative minimum tax, the excise tax on corporate stock repurchases, Internal Revenue
> Service resource enhancements, drug pricing provisions, funding, and the Medicare part B rebate [3].
>
> Recorded votes taken between these versions in the Senate include the motion to proceed to consideration, agreed
> to by a vote of 51 to 50 (Record Vote Number: 287), and passage of the Senate amendment, agreed to by a vote of 51
> to 50 (Record Vote Number: 325) [4][3].
>
> 1. [H.R. 5376, 117th Cong. (as placed on Senate calendar, Aug. 3, 2022)](https://www.govinfo.gov/app/details/BILLS-117hr5376pcs)
> 2. [H.R. 5376, 117th Cong. (as amended and passed by Senate, Aug. 7, 2022)](https://www.govinfo.gov/app/details/BILLS-117hr5376eas)
> 3. [Comparison of H.R. 5376, 117th Cong. (as placed on Senate calendar) with the text as amended and passed by Senate (computed from GovInfo texts)](https://www.govinfo.gov/app/details/BILLS-117hr5376eas)
> 4. [H.R. 5376, 117th Cong., All Actions](https://www.congress.gov/bill/117th-congress/house-bill/5376/all-actions)

[Open this answer in the app](https://poliscope.liqianyan.com/example/inflation-reduction-act), then follow the bill
to [its version reader](https://poliscope.liqianyan.com/bill/117-hr-5376/changes), where any two texts can be
compared section by section:

<img src="docs/media/version-reader.png" alt="PoliScope's version reader comparing the House-passed and Senate-passed texts of H.R. 5376, with the corporate alternative minimum tax section open side by side" width="100%">

## Why I built it

Following one bill means reading four government sites: GovInfo holds the texts, Congress.gov the votes, the Senate
the lobbying reports and the FEC the campaign money. I started PoliScope at HackHarvard 2025 in Boston to put them on
one page. Afterwards I rebuilt it so that every sentence it writes points at the document it came from, and drew each
bill's history the way Boston draws its subway: as a line with stops.

## Where the answers come from

| Source | What PoliScope takes from it | Key |
| --- | --- | --- |
| [GovInfo](https://www.govinfo.gov/bulkdata/BILLSTATUS) | Bulk bill status files for the index; each bill's titles, summary, actions, votes, amendments and cosponsors; the XML of every published text, which PoliScope splits into sections and compares | none |
| [Congress.gov API](https://api.congress.gov/) | The latest action on bills in the current Congress; all 14,295 CRS reports, of which 9,259 name an indexed bill or law; every committee meeting from the 113th Congress (2013) on, more than 18,000, of which 3,287 hearings and markups took up an indexed bill | `DATA_GOV_API_KEY` in a header, `DEMO_KEY` by default |
| [Senate lobbying disclosures](https://lda.gov/api/v1/) | LD-2 reports whose issue descriptions name the bill, grouped by client, each linked to the filing | `LDA_API_KEY`, optional |
| [FEC](https://api.open.fec.gov/developers/) | The sponsor's campaign totals from OpenFEC; every member's totals and the committees that gave to each campaign from the FEC's bulk files | `DATA_GOV_API_KEY` in a header, `DEMO_KEY` by default |
| [congress-legislators](https://github.com/unitedstates/congress-legislators) | Members' terms and ids (Bioguide, Senate LIS, FEC) and current committee rosters | none |
| [House Clerk](https://clerk.house.gov/Votes) and [Senate](https://www.senate.gov/legislative/votes_new.htm) roll calls | Each decisive roll call on a bill, with every member's vote, read from the chamber's own XML | none |
| [Voteview](https://voteview.com/data) | Every member's votes on passing bills and resolutions since 2003, compiled from the House Clerk's and Senate's records; each vote links back to the chamber's page. No Voteview scores are used | none |
| [Federal Register API](https://www.federalregister.gov/developers/documentation/api/v1) | Rules and notices that contain a public law's number | none |
| [Census Bureau geocoder](https://geocoding.geo.census.gov/geocoder/) | The 119th Congress district for an address a visitor types; the address is kept nowhere | none |

Answers are written by a language model from these records only; set `GEMINI_API_KEY` to turn that on. Without it,
PoliScope composes each answer straight from the record.

## How a question becomes a cited answer

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/how-it-answers-dark.svg">
  <img src="docs/media/how-it-answers-light.svg" alt="A transit-map diagram: a question is routed either to one bill, where the bill record, its text versions and its lobbying and campaign money are read in parallel, or to a search of 174,090 bills; both lines meet at numbered passages, then the answer is written and every citation checked." width="100%">
</picture>

The question runs through a LangGraph graph (`server/graph/graph.ts`). A question about one bill reads only the
branches it needs, in parallel; a topic question searches the index, which fuses SQLite FTS5 keyword ranking with
embeddings from a small model that runs on the server. Whatever was read becomes numbered passages, each with a
public URL. As the answer streams, the server checks every sentence: a citation to a passage that does not exist is
removed, a sentence of substance with no valid citation is held back, and a question asking whether to support a bill
gets what the bill does and who backs it instead of advice.

The public site allows eight questions per address every ten minutes and a daily budget of written answers, after
which it answers straight from the record and says so.

## Run it yourself

Node 22 or later.

```sh
git clone https://github.com/ericyan534-dev/poliscope.git
cd poliscope
npm ci
npm run ingest -- --congresses 119   # the current Congress, about six minutes; leave out the flag for all three
npm run dev:server                   # http://localhost:4510
npm run dev:web                      # in a second terminal: http://localhost:4511
```

`npm run ingest` downloads GovInfo's bulk files and the FEC summaries, then builds `data/corpus.sqlite`. Copy
`.env.example` to `.env` to add any of the keys above.

CRS reports and committee meetings come from the Congress.gov API and load separately, onto an index that is already
built:

```sh
npm run ingest:crs        # every CRS report and the bills and laws it names
npm run ingest:meetings   # hearings and markups, and the bills each one took up
```

Both keep each fetched record under `data/bulk`, so a run that stops picks up where it left off, and a later run
fetches only what is new or updated. Congress.gov answers these detail requests slowly: the first full load takes
several hours at a polite pace. `-- --link-only` writes the tables from what is already on disk, so a partial load
can be used while the rest arrives.

```sh
npm test            # unit tests and the three journeys against recorded upstream responses
npm run lint && npm run typecheck
npm run build && npm start
```

## What's in the repository

`server/` is the API: the graph, the source clients, the index and the citation check. `web/` is the React app,
including the route map (`web/src/components/RouteMap.tsx`) and the money flows drawn with d3-sankey. `shared/` holds
the types both sides use, `scripts/` the ingest and the recorders for the featured journeys, `edge/` the Cloudflare
Worker in front of the API, and `tests/` the suite with its recorded fixtures. The app runs on Fly.io from
`Dockerfile` and `fly.toml`. The image carries the index, so `data/corpus.sqlite` and `data/models` must be in the
working copy when `fly deploy` builds it; the build stops if either is missing.

## Licence

MIT. See [LICENSE](LICENSE).
