# PoliScope

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <img src=".github/assets/banner-light.svg" alt="PoliScope: A source-grounded legislative intelligence platform for US federal legislation." width="1200" height="200">
</picture>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2F4A8A?style=flat-square&labelColor=17181A" alt="License" height="20"></a>
  <a href="https://github.com/ericyan534-dev/poliscope/commits/main"><img src="https://img.shields.io/github/last-commit/ericyan534-dev/poliscope?style=flat-square&labelColor=17181A&color=2F4A8A" alt="Last commit" height="20"></a>
  <img src="https://img.shields.io/github/languages/top/ericyan534-dev/poliscope?style=flat-square&labelColor=17181A&color=2F4A8A" alt="Top language" height="20">
  <a href="https://github.com/ericyan534-dev/poliscope/stargazers"><img src="https://img.shields.io/github/stars/ericyan534-dev/poliscope?style=flat-square&labelColor=17181A&color=2F4A8A" alt="Stars" height="20"></a>
</p>

PoliScope answers plain-language questions about United States federal bills from the public record. It finds
the bill, reads how its text changed between versions, who lobbied on it and who funds its sponsors, and writes
an answer in which every sentence cites a government document: GovInfo, Congress.gov, the Senate's lobbying
disclosures at lda.gov, or the Federal Election Commission.

Live at **https://poliscope.liqianyan.com**. It covers every bill and resolution of the 117th, 118th and 119th
Congresses (2021 to today), about 57,000 in all.

## What you can ask

- **How a bill changed.** "What changed in the Inflation Reduction Act between the House and the Senate?"
  PoliScope finds H.R. 5376, compares its six published versions section by section, ties each step to the votes
  and amendments recorded in between, and opens any section as a word-level diff.
- **Who is behind it.** "Who lobbied on this bill, and who funds its sponsors?" Lobbying reports that name the
  bill, grouped by client with a link to each filing, and the campaign receipts of its sponsor and cosponsors,
  each linked to fec.gov.
- **What exists on a topic.** "What bills in this Congress deal with insulin prices?" Then follow up about one
  of them: "Has it passed either chamber?"

PoliScope describes and leaves judgement to the reader. "Should I support it?" is declined before any model is called, and the
reply offers what the bill does and who backs it.

## How it works

```
question
   │
   ▼
 route ──► resolve ──┬──► record     (GovInfo bill status, Congress.gov latest action)
   │                 ├──► versions   (every text version from GovInfo, aligned and diffed)
   │                 └──► influence  (lda.gov filings, OpenFEC and FEC bulk totals)
   │                          │  run in parallel
   └──► search ───────────────┤  (hybrid: SQLite FTS5 BM25 + sentence embeddings, fused by rank)
                              ▼
                         retrieve ──► compose (Gemini, streamed) ──► verify
```

The graph is a [LangGraph](https://github.com/langchain-ai/langgraphjs) `StateGraph` in
[`server/graph/graph.ts`](server/graph/graph.ts). The router sends a question about one bill to `resolve`, which
fans out to only the branches the question needs; a question about a topic goes to `search`. Progress for each
node streams to the page as server-sent events.

**The bill index** is built from GovInfo's keyless bulk `BILLSTATUS` files by
[`scripts/ingest.ts`](scripts/ingest.ts): titles, summaries, sponsors, status and latest action for every bill,
in SQLite with an FTS5 table for BM25 ranking, plus a 384-dimension embedding of each bill from
`bge-small-en-v1.5`, run locally through transformers.js. Search runs both rankings and fuses them by reciprocal
rank, so a query finds bills that share its words and bills that share its meaning. Each result states why it
matched. Bill citations in any common form (`H.R. 5376`, `hr5376`, `S. 1409`) and bill names (`the CHIPS and
Science Act`) resolve directly.

**Version comparison** ([`server/dna/`](server/dna/)) splits each version's XML into the bill's own sections (bill
DTD and USLM both; provisions quoted into existing law stay with the section that quotes them), matches sections
across versions by heading and then by number, and diffs changed sections word by word, ignoring typesetting
differences between the two schemas.

**Grounded answers.** Retrieval turns the record into numbered passages, each with a public URL. The model must
cite a passage on every sentence. As the answer streams, the server checks each sentence: citations to passages
that do not exist are removed, and a sentence of substance without a valid citation is withheld. When too much
is withheld, or a sentence recommends or judges, the answer is replaced by one composed directly from the record
([`server/tools/recordAnswer.ts`](server/tools/recordAnswer.ts)), and the page says so. The same composer answers
when no model key is configured.

## Run it

Node 22 or later.

```sh
npm ci
npm run ingest          # about 15 minutes: downloads GovInfo bulk data and builds data/corpus.sqlite
npm run dev:server      # API on http://localhost:4510
npm run dev:web         # the site on http://localhost:4511
```

Every key is optional; copy `.env.example` to `.env` to set them.

| Variable | Used for | Where to get it |
| --- | --- | --- |
| `GEMINI_API_KEY` | Written answers (`gemini-3.5-flash-lite` by default) | [Google AI Studio](https://aistudio.google.com/apikey) |
| `CONGRESS_API_KEY` | Latest actions on current bills | [api.data.gov](https://api.data.gov/signup/) |
| `FEC_API_KEY` | Live campaign totals for sponsors | [api.data.gov](https://api.data.gov/signup/) (the same key works) |
| `LDA_API_KEY` | A higher rate on lda.gov | [lda.gov API](https://lda.gov/api/v1/) |

Without the api.data.gov keys PoliScope uses the shared `DEMO_KEY` and falls back to the FEC's bulk candidate
summaries already in the index. Lobbying data comes from lda.gov, which answers requests from the United States.

`npm run precompute` records the three featured journeys into `web/public/featured/`, so the home page opens them
with no API call.

## Tests

```sh
npm run lint && npm run typecheck && npm test
```

Unit tests cover the BILLSTATUS and bill-text parsers, section alignment and diffs, citation parsing and bill
resolution, hybrid ranking, citation validation, the advice guardrail, the lobbying and finance helpers and the
Gemini stream parser. End-to-end tests run each featured journey through the graph against upstream responses
recorded in `tests/fixtures/http/`. The HTTP tests check the public-demo limits: per-address rate limits, the
daily model budget, the edge secret, the kill switch and input caps.

## Deployment

The API runs on Fly.io ([`fly.toml`](fly.toml), [`Dockerfile`](Dockerfile)). Run `npm run ingest` before
`fly deploy`: the index and the embedding model travel in the build context and ship inside the image. The site is a Cloudflare Worker with static assets ([`edge/`](edge/)) that
serves the built front end and forwards `/api/*` to Fly with a shared secret. `GET /api/status` reports the
index, the model and today's remaining budget.

## Data sources

- [GovInfo](https://www.govinfo.gov/) bulk data: bill status and bill text, from the Government Publishing Office
- [Congress.gov API](https://api.congress.gov/), from the Library of Congress
- [Lobbying Disclosure Act filings](https://lda.gov/), from the Secretary of the Senate and the Clerk of the House
- [OpenFEC](https://api.open.fec.gov/developers/) and [FEC bulk data](https://www.fec.gov/data/browse-data/?tab=bulk-data)
- [congress-legislators](https://github.com/unitedstates/congress-legislators), to match members to FEC candidate ids

PoliScope began at HackHarvard in October 2025.

## Licence

MIT. See [LICENSE](LICENSE).

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg">
  <img src=".github/assets/divider-light.svg" alt="Decorative wave divider" width="1200" height="40">
</picture>
</p>
