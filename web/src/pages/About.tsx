import { Link } from 'react-router-dom';

export function About() {
  return (
    <div className="wrap about prose">
      <h1>How PoliScope answers a question</h1>
      <p>
        PoliScope answers questions about United States federal bills from the 117th Congress to today. Each answer is
        written from numbered passages of the public record, and each line cites the passage it rests on, with a link
        to the government document.
      </p>

      <h2><span className="no">1</span> Finding the bill</h2>
      <p>
        A bill number in any common form (H.R. 5376, hr5376, S. 1409) or a bill’s name finds it directly. A topic runs
        a search over the titles and summaries of every bill in the index, combining keyword ranking (BM25) with a
        comparison of meaning (sentence embeddings computed by a small model that runs on PoliScope’s own server). Each
        result says why it matched.
      </p>

      <h2><span className="no">2</span> Reading the record</h2>
      <p>
        PoliScope reads the bill’s status file from GovInfo, the Government Publishing Office’s official library: its
        titles, summary, actions, votes, amendments, cosponsors and the list of published text versions. To answer what
        changed, it downloads every version, splits each into sections, matches sections across versions by heading and
        number, and compares the words. To answer who lobbied, it searches the Senate’s Lobbying Disclosure Act
        database for reports whose issue descriptions name the bill. To answer who funds the sponsors, it reads the
        Federal Election Commission’s totals for the sponsor and cosponsors in the bill’s election cycle. These steps
        run in parallel.
      </p>

      <h2><span className="no">3</span> Writing and checking the answer</h2>
      <p>
        A language model writes the answer from the numbered passages only, and must cite one on
        every sentence. The server checks each sentence as it arrives: a citation to a passage that does not exist is
        removed, and a sentence of substance left without a valid citation is withheld. When too much is withheld, or
        when the day’s budget for model calls is spent, PoliScope assembles the answer directly from the record instead
        and says so.
      </p>

      <h2><span className="no">4</span> Describing, never advising</h2>
      <p>
        PoliScope describes what a bill does and what the record shows about it. When a question asks whether to
        support or oppose a bill, it declines before any model is called and offers what the bill does and who backs
        it. Sentences in which the model recommends or judges are withheld as well.
      </p>

      <h2><span className="no">5</span> Reading the money</h2>
      <p>
        Lobbying reports list every issue a client paid to lobby on in a quarter, with one income or expense figure for
        the whole report. PoliScope shows the reports that name a bill and their reported totals; the share spent on
        any one bill is never stated in the filings. Campaign totals are for each member’s committee over the whole
        cycle, from all donors, and say nothing about this bill in particular.
      </p>

      <h2><span className="no">6</span> Origin</h2>
      <p>
        PoliScope began at HackHarvard in October 2025 and was rebuilt in December 2026 with a local bill index, version
        comparison and server-side citation checks. The source code is on{' '}
        <a href="https://github.com/ericyan534-dev/poliscope">GitHub</a>.
      </p>
      <p>
        <Link to="/">Ask a question</Link>
      </p>
    </div>
  );
}
