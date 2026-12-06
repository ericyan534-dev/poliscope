import type { Passage } from '../../../shared/types.ts';
import { host } from '../lib/format.ts';
import { kindClass } from '../lib/kinds.ts';

interface ScheduleProps {
  cited: number[];
  passages: Passage[];
  hot: number | null;
  onHot: (n: number | null) => void;
}

/** The sources an answer cites, each opening its document; what was read and left uncited sits below. */
export function Schedule({ cited, passages, hot, onHot }: ScheduleProps) {
  const citedSet = new Set(cited);
  const first = passages.filter((p) => citedSet.has(p.n));
  const rest = passages.filter((p) => !citedSet.has(p.n));
  const row = (p: Passage) => (
    <li key={p.n}>
      <a
        className={`src ${kindClass(p.kind)}`}
        href={p.url}
        target="_blank"
        rel="noreferrer"
        data-hot={hot === p.n}
        onMouseEnter={() => onHot(p.n)}
        onMouseLeave={() => onHot(null)}
        onFocus={() => onHot(p.n)}
        onBlur={() => onHot(null)}
      >
        <span className="n">{p.n}</span>
        <span className="lbl">{p.label}</span>
        <span className="host">Opens {host(p.url)} in a new tab</span>
      </a>
    </li>
  );
  return (
    <section aria-label="Sources">
      <div className="sources-head">
        <h3>Sources</h3>
        <span>
          {first.length > 0
            ? rest.length > 0
              ? `${first.length} cited; ${rest.length} more read.`
              : `${first.length} cited.`
            : `${passages.length} read so far.`}
        </span>
      </div>
      <ul className="sources">{first.length > 0 ? first.map(row) : passages.slice(0, 6).map(row)}</ul>
      {first.length > 0 && rest.length > 0 && (
        <details className="more">
          <summary>Show the {rest.length} sources read and left uncited</summary>
          <ul className="sources">{rest.map(row)}</ul>
        </details>
      )}
    </section>
  );
}
