import type { Passage } from '../../../shared/types.ts';
import { host } from '../lib/format.ts';

interface ScheduleProps {
  cited: number[];
  passages: Passage[];
  hot: number | null;
  onHot: (n: number | null) => void;
}

/** Schedule A: the sources the answer cites, each opening its document; the rest of what was read below. */
export function Schedule({ cited, passages, hot, onHot }: ScheduleProps) {
  const citedSet = new Set(cited);
  const first = passages.filter((p) => citedSet.has(p.n));
  const rest = passages.filter((p) => !citedSet.has(p.n));
  const row = (p: Passage) => (
    <li key={p.n}>
      <a
        className="src"
        href={p.url}
        target="_blank"
        rel="noreferrer"
        data-hot={hot === p.n}
        onMouseEnter={() => onHot(p.n)}
        onMouseLeave={() => onHot(null)}
      >
        <span className="row-no">{p.n}</span>
        <span className="lbl">{p.label}</span>
        <span className="host">{host(p.url)} ↗</span>
      </a>
    </li>
  );
  return (
    <section aria-label="Sources">
      <div className="sched-title">
        <h3>Schedule A · Sources cited</h3>
        <span>
          {first.length > 0
            ? rest.length > 0
              ? `${first.length} cited; ${rest.length} more read.`
              : `${first.length} cited.`
            : `${passages.length} passages read so far.`}
        </span>
      </div>
      <ul className="schedule">{first.length > 0 ? first.map(row) : passages.slice(0, 6).map(row)}</ul>
      {first.length > 0 && rest.length > 0 && (
        <details className="also">
          <summary>Schedule A, continued: {rest.length} sources read and left uncited</summary>
          <ul className="schedule">{rest.map(row)}</ul>
        </details>
      )}
    </section>
  );
}
