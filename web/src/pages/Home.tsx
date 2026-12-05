import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { StatusReport } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { AskField } from '../components/AskField.tsx';
import { FEATURED } from '../lib/featured.ts';
import { ordinal } from '../lib/format.ts';

const SOURCES = [
  {
    name: 'GovInfo',
    what: 'Every bill’s status file and every published text version, from the Government Publishing Office. PoliScope compares the versions section by section.',
  },
  {
    name: 'Congress.gov',
    what: 'Bill pages, action histories and cosponsor lists that each answer links to, plus the latest action on bills in the current Congress.',
  },
  {
    name: 'Senate lobbying disclosures',
    what: 'Quarterly reports filed under the Lobbying Disclosure Act, searched at lda.gov for filings whose issue descriptions name the bill.',
  },
  {
    name: 'Federal Election Commission',
    what: 'Campaign receipts for the sponsor and cosponsors in the bill’s election cycle, from OpenFEC and the FEC’s candidate summary files.',
  },
];

export function Home() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<StatusReport | null>(null);

  useEffect(() => {
    const c = new AbortController();
    api.status(c.signal).then(setStatus, () => setStatus(null));
    return () => c.abort();
  }, []);

  return (
    <div className="wrap">
      <section className="home-intro">
        <div className="lede">
          <h1>Questions about federal bills, answered from the public record.</h1>
          <p>
            Name a bill or describe a topic. PoliScope reads the bill’s versions, votes, lobbying reports and campaign
            filings, then writes an answer in which every line cites the government document behind it.
          </p>
        </div>
        <aside className="ledger-card" aria-label="What the index holds">
          <p className="label">
            <span>Bills and resolutions on file</span>
          </p>
          {status ? (
            <dl>
              {status.corpus.byCongress.map((c) => (
                <div key={c.congress}>
                  <dt>{ordinal(c.congress)} Congress</dt>
                  <dd>{c.bills.toLocaleString('en-US')}</dd>
                </div>
              ))}
              <div className="total">
                <dt>
                  <span className="wide-only">Total</span>
                  <span className="narrow-only">Bills on file, 117th to 119th Congress</span>
                </dt>
                <dd>{status.corpus.bills.toLocaleString('en-US')}</dd>
              </div>
              {status.corpus.builtAt && (
                <div>
                  <dt>Index built from GovInfo</dt>
                  <dd>{status.corpus.builtAt.slice(0, 10)}</dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="coverage">Every bill and resolution from the 117th Congress to today.</p>
          )}
        </aside>
      </section>

      <AskField
        no="01"
        label="Your question"
        hint="Type a bill number, a bill’s name or a topic."
        placeholder="What did the Senate change in H.R. 5376?"
        busy={false}
        autoFocus={false}
        onAsk={(q) => navigate(`/ask?q=${encodeURIComponent(q)}`)}
      />

      <div className="section-head">
        <h2>Filed examples</h2>
        <span className="aside">These runs were recorded earlier and open instantly.</span>
      </div>
      <ul className="schedule examples">
        {FEATURED.map((f, i) => (
          <li key={f.slug}>
            <Link className="row-link" to={`/example/${f.slug}`}>
              <span className="row-no">{String(i + 2).padStart(2, '0')}</span>
              <span className="q">{f.question}</span>
              <span className="shows">{f.shows}</span>
              <span className="row-end typed">{f.bill}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="section-head">
        <h2>Where the answers come from</h2>
        <Link className="aside" to="/about">
          How answers are checked
        </Link>
      </div>
      <ol className="schedule sources">
        {SOURCES.map((s, i) => (
          <li key={s.name}>
            <span className="row-no">{i + 1}</span>
            <span>
              <strong>{s.name}.</strong> {s.what}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
