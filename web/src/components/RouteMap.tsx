import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Line } from '../lib/route.ts';
import { longDate, plainVersion } from '../lib/format.ts';

export interface Stop {
  id: string;
  label: string;
  line: Line;
  reached: boolean;
  date?: string | null;
  texts?: { code: string; label: string }[];
}

const LINE_VAR: Record<Line, string> = { house: 'var(--house)', senate: 'var(--senate)', president: 'var(--pres)' };
export const LINE_NAME: Record<Line, string> = { house: 'House', senate: 'Senate', president: 'President' };

interface RouteMapProps {
  stops: Stop[];
  /** Selected stop id; with onSelect, stops are buttons. */
  selected?: string;
  onSelect?: (id: string) => void;
  /** With hrefOf, stops are links (the home page's map into a real bill). */
  hrefOf?: (id: string) => string;
  /** The furthest stop reached, drawn filled. */
  current?: string;
  label: string;
}

/** A small page with a folded corner: a published text at this stop. */
function TextMark() {
  return (
    <svg className="text-mark" viewBox="0 0 12 14" aria-hidden="true">
      <path d="M1 1h6l4 4v8H1z" fill="currentColor" />
      <path d="M7 1v4h4" fill="none" stroke="var(--surface)" strokeWidth="1.2" />
    </svg>
  );
}

/** A bill's route drawn as a transit line: one line per chamber, a stop per stage, untravelled track dashed. */
export function RouteMap({ stops, selected, onSelect, hrefOf, current, label }: RouteMapProps) {
  const groups: { line: Line; span: number }[] = [];
  for (const s of stops) {
    const last = groups.at(-1);
    if (last && last.line === s.line) last.span += 1;
    else groups.push({ line: s.line, span: 1 });
  }
  return (
    <div className="route-map">
      <div className="lines" aria-hidden="true">
        {groups.map((g, i) => (
          <span key={i} style={{ gridColumn: `span ${g.span}` }}>
            <span className={`roundel r-${g.line}`}>{LINE_NAME[g.line][0]}</span>
            {LINE_NAME[g.line]}
          </span>
        ))}
      </div>
      <ol className="stations" aria-label={label}>
        {stops.map((s, i) => {
          const style = { '--line': LINE_VAR[s.line] } as CSSProperties;
          // Where the bill changes chambers is a transfer, drawn as a joined pill.
          const transfer = i > 0 && stops[i - 1]!.line !== s.line;
          const first = s.texts?.[0];
          const body: ReactNode = (
            <>
              <span className="track">
                <span className="stop" />
              </span>
              <span className="stop-text">
                <span className="name">{s.label}</span>
                <span className="when">
                  {s.reached ? (s.date ? longDate(s.date) : 'Reached') : 'Ahead'}
                  <span className="sr-only">, {LINE_NAME[s.line]} line</span>
                </span>
                {first ? (
                  <span className="texts">
                    <TextMark />
                    <span>
                      Text {plainVersion(first.code, first.label).replace(/^As/, 'as')}
                      {s.texts!.length > 1 ? ` and ${s.texts!.length - 1} more` : ''}
                    </span>
                  </span>
                ) : null}
              </span>
            </>
          );
          return (
            <li
              key={s.id}
              className="station"
              style={style}
              data-reached={s.reached}
              data-current={current === s.id}
              data-selected={selected === s.id}
              data-transfer={transfer}
            >
              {onSelect ? (
                <button type="button" aria-pressed={selected === s.id} onClick={() => onSelect(s.id)}>
                  {body}
                </button>
              ) : hrefOf ? (
                <Link to={hrefOf(s.id)}>{body}</Link>
              ) : (
                <div className="station-static">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
