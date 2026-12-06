import { Fragment, type ReactNode } from 'react';
import type { Passage } from '../../../shared/types.ts';
import { kindClass } from '../lib/kinds.ts';

interface AnswerProps {
  text: string;
  passages: Map<number, Passage>;
  hot: number | null;
  onHot: (n: number | null) => void;
  streaming: boolean;
}

/** Renders answer text; every [n] becomes a boxed mark that opens passage n's government document. */
export function Answer({ text, passages, hot, onHot, streaming }: AnswerProps) {
  const paragraphs = text.split(/\n\n+/).filter((p) => p.trim());
  return (
    <div className="answer" aria-live={streaming ? 'polite' : undefined}>
      {paragraphs.map((p, i) => (
        <p key={i}>{withCitations(p, passages, hot, onHot)}</p>
      ))}
    </div>
  );
}

function withCitations(
  text: string,
  passages: Map<number, Passage>,
  hot: number | null,
  onHot: (n: number | null) => void,
): ReactNode[] {
  const out: ReactNode[] = [];
  // A run of marks and the punctuation after it stay together, so a period never starts a line.
  const re = /(?:\[\d+\])+[.,;:]?/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push(<Fragment key={`t${last}`}>{text.slice(last, m.index)}</Fragment>);
    const marks = Array.from(m[0].matchAll(/\[(\d+)\]/g), (x) => Number(x[1]));
    const tail = m[0].replace(/(?:\[\d+\])+/, '');
    out.push(
      <span key={`c${m.index}`} className="nowrap">
        {marks.map((n) => {
          const p = passages.get(n);
          if (!p) return null;
          return (
            <a
              key={n}
              className={`cite ${kindClass(p.kind)}`}
              href={p.url}
              target="_blank"
              rel="noreferrer"
              data-hot={hot === n}
              onMouseEnter={() => onHot(n)}
              onMouseLeave={() => onHot(null)}
              onFocus={() => onHot(n)}
              onBlur={() => onHot(null)}
              aria-label={`Source ${n}: ${p.label}, opens in a new tab`}
              title={p.label}
            >
              <span>{n}</span>
            </a>
          );
        })}
        {tail}
      </span>,
    );
    last = m.index + m[0].length;
  }
  out.push(<Fragment key={`t${last}`}>{text.slice(last)}</Fragment>);
  return out;
}
