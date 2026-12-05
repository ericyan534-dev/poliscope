import { Fragment, type ReactNode } from 'react';
import type { Passage } from '../../../shared/types.ts';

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
  const re = /\[(\d+)\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push(<Fragment key={`t${last}`}>{text.slice(last, m.index)}</Fragment>);
    const n = Number(m[1]);
    const p = passages.get(n);
    if (p) {
      out.push(
        <a
          key={`c${m.index}`}
          className="cite"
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
          {n}
        </a>,
      );
    }
    last = m.index + m[0].length;
  }
  out.push(<Fragment key={`t${last}`}>{text.slice(last)}</Fragment>);
  return out;
}
