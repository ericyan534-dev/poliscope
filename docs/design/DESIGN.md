# PoliScope design system

## Direction contract

- **THESIS**: a bill's history is a route, so every bill is drawn as a Boston transit line; it refuses the action
  table, the chat bubble and the card dashboard.
- **OWN-WORLD**: cool map-paper ground, white panels, charcoal signage bands; House green, Senate blue, President red
  used only for chambers, amber only for lobbying, greys only for campaign money; thick lines with white-cored stops,
  black-ringed pills at transfers, letter roundels for lines; Atkinson Hyperlegible Next for wayfinding, TeX Gyre
  Schola for the record, sources cited in Bluebook form.
- **STORY**: the visitor sees one real bill travel from the House to law, opens any stop, asks a question, reads a
  cited answer, compares two texts, and follows the money, with a plain next step at every turn.
- **FIRST VIEWPORT**: a short sign ("Built in Boston, at HackHarvard"), the headline and the ask field side by side,
  then the Inflation Reduction Act's real eight-stop route at full width, each stop a link into the bill.
- **FORM**: transit line map (direction 1 of 3 weighed: transit line, slip opinion, Freedom Trail).

## Direction

A bill's path through Congress is drawn as a Boston transit line, and the record is set like the law.

Three directions were weighed on 2026-12-06. **Transit line** was chosen: every bill page draws its own route map,
the House, Senate and President as coloured lines in the manner of the MBTA map, each stage a stop, each published
text marked at the stop where it appeared, untravelled track dashed. It makes the history of a bill easier to read
than a table of actions, and it is specific to Boston. United States law is carried by the second voice: answers,
summaries and statute text are set in a Century Schoolbook (the face of the Supreme Court's opinions) and sources are
cited in the manner of the Bluebook. **Slip opinion** (the whole product as a U.S. Reports page) was set aside as a
style that changes no task; **Freedom Trail** (a red line through granite and brick) pulls toward the warm
red-ruled look the owner rejected.

## Colour

Restrained: cool map-paper ground, white surfaces, charcoal signage, and the line colours used only for meaning.

| Token | Value | Use |
| --- | --- | --- |
| `--ground` | `#f2f3f5` | Page ground, a transit map's paper |
| `--surface` | `#ffffff` | Panels, the route card, sources |
| `--sign` / `--on-sign` | `#1b1f24` / `#ffffff` | Header and footer bands, primary buttons, the departure board |
| `--ink` / `--ink-2` | `#1b1f24` / `#49515d` | Text; secondary text (AA on both grounds) |
| `--house` / `--house-ink` | `#00843d` / `#006b31` | House line; added text in diffs |
| `--senate` / `--senate-ink` | `#003da5` / `#003da5` | Senate line; links; focus ring; record citations |
| `--pres` / `--pres-ink` | `#da291c` / `#b8221a` | President line; removed text; errors |
| `--lobby` / `--lobby-ink` | `#ed8b00` / `#8a4e00` | Lobbying flows and their citations (strokes; text uses `-ink`) |
| `--money` / `--money-ink` | `#7c878e` / `#4f585e` | Campaign money flows and their citations |
| `--untravelled` | `#b8bec7` | Track a bill has not reached, drawn dashed |

## Type

- **Atkinson Hyperlegible Next** (OFL, self-hosted via Fontsource) for everything you move around by: headings,
  labels, buttons, stops, numbers. Chosen for legibility at signage sizes.
- **TeX Gyre Schola** (GUST Font Licence, original files shipped unmodified in `web/public/fonts/` with the licence)
  for the record: answers, summaries, bill text in the diff reader, and source citations.
- Scale (rem): 0.8125, 0.875, 0.9375, 1.0625, 1.1875, 1.375, 1.75, 2.25, 3. Headings 800 weight, tight tracking.

## Components

- **Route map** (`RouteMap`): stops on lines, filled stop for the latest, ring for the selected stop, dashed
  untravelled track; horizontal at 720 px and wider, vertical strip below. Each stop is a button; the panel below
  explains the stage in plain words and lists its actions and texts, with "Compare with the text before it".
- **Version reader**: pick any two texts; a sentence states the change; count chips; votes and amendments in
  between; filterable section list; side by side diff at 720 px and wider, inline below.
- **Money flows** (`MoneyFlow`, d3-sankey): lobbying clients to the bill, and sources of campaign receipts to the
  sponsor and top cosponsors, kept as two diagrams because they are different kinds of money; ranked bars under
  640 px. The filing and FEC tables below carry every link.
- **Progress line**: the question's steps as stops on a short line while it runs; collapsed to a list after.
- **Citations**: round stop-numbers coloured by kind (record blue, lobbying amber, campaign grey) that light up
  their row in Sources; Sources are Bluebook-style citations in Schola.
- **Departure board**: the three featured journeys on a charcoal board with line badges.
- Radius 10 px for controls and cards, 16 to 18 px for large panels, 999 px for chips and line bullets.
- Motion: only state (a pulsing current step, 120 to 150 ms hovers); all of it off under reduced motion.
