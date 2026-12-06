import { Link } from 'react-router-dom';

const STEPS = [
  {
    title: 'Finding the bill',
    body: [
      'A bill number in any common form (H.R. 5376, hr5376, S. 1409) or a bill’s name finds it directly. A topic runs a search over the titles and summaries of every bill in the index, combining keyword ranking with a comparison of meaning computed on PoliScope’s own server. Each result says why it matched.',
    ],
  },
  {
    title: 'Drawing its route',
    body: [
      'PoliScope reads the bill’s status file from GovInfo, the Government Publishing Office’s official library: its titles, summary, every action and vote, amendments, cosponsors and published texts. From the actions it draws the route the bill has travelled through the House, the Senate and the President, with each published text as a stop.',
    ],
  },
  {
    title: 'Reading what changed',
    body: [
      'To compare two texts, PoliScope downloads both, splits each into its sections, matches sections by heading and number, and compares the words. Any two stops can be compared, and any section opened side by side.',
    ],
  },
  {
    title: 'Following the money',
    body: [
      'Lobbying comes from LD-2 reports filed with the Secretary of the Senate whose issue descriptions name the bill. A report lists every issue a client paid to lobby on in a quarter, with one figure for the whole report, so a sum says how much was reported on filings that name the bill, and the share spent on the bill itself is never stated. A firm’s income from a client and the client’s own expenses can overlap.',
      'Campaign money comes from the Federal Election Commission: each member’s committee totals over the cycle, from all donors. They describe the members and say nothing about the bill in particular.',
    ],
  },
  {
    title: 'Writing and checking the answer',
    body: [
      'A language model writes the answer from numbered passages of the record and must cite one in every sentence. The server checks each sentence as it arrives: a citation to a passage that does not exist is removed, and a sentence of substance left without a valid citation is withheld. When too much is withheld, or the day’s budget is spent, PoliScope assembles the answer from the record itself and says so.',
    ],
  },
  {
    title: 'Describing, never advising',
    body: [
      'PoliScope describes what a bill does and what the record shows about it. When a question asks whether to support or oppose a bill, it answers with what the bill does and who backs it, and leaves the judgement to the reader.',
    ],
  },
];

export function About() {
  return (
    <div className="wrap about">
      <h1>How PoliScope answers a question</h1>
      <p className="lede">
        PoliScope began at HackHarvard in Boston in October 2025. It answers questions about federal bills of the 108th
        to 119th Congress from the public record, and every sentence links to the document behind it.
      </p>
      <ol className="steps-list">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <span className="stopno" aria-hidden="true">
              {i + 1}
            </span>
            <div>
              <h2>{s.title}</h2>
              {s.body.map((p) => (
                <p key={p.slice(0, 20)}>{p}</p>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <section className="kept" aria-labelledby="kept-title">
        <h2 id="kept-title">What is kept</h2>
        <p>
          Questions and street addresses go to PoliScope’s server, are answered, and are kept nowhere; an address goes on
          to the US Census Bureau’s geocoder to find its district. The bills you open and follow are listed in this
          browser only.
        </p>
        <p>
          Page visits are counted with Cloudflare Web Analytics, without cookies: the page’s address, the page that led
          there, how long it took to load, the browser and the country. Questions and addresses never appear in a
          page’s address, so they are never part of that count.
        </p>
      </section>
      <p>
        The source code is on <a href="https://github.com/ericyan534-dev/poliscope">GitHub</a>. <Link to="/">Ask a question</Link>.
      </p>
    </div>
  );
}
