import type { CSSProperties } from 'react';
import type { Line } from '../lib/route.ts';
import { longDate } from '../lib/format.ts';

export interface Stop {
  id: string;
  label: string;
  line: Line;
  reached: boolean;
  date?: string | null;
  texts?: number;
}

const LINE_VAR: Record<Line, string> = { house: 'var(--house)', senate: 'var(--senate)', president: 'var(--pres)' };
const LINE_NAME: Record<Line, string> = { house: 'House', senate: 'Senate', president: 'President' };

interface RouteMapProps {
  stops: Stop[];
  /** Selected stop id; when set with onSelect, stops are buttons. */
  selected?: string;
  onSelect?: (id: string) => void;
  /** The furthest stop reached, drawn filled. */
  current?: string;
  label: string;
  /** A diagram of the process rather than a bill: no dates. */
  plain?: boolean;
}

/** A bill's route drawn as a transit line: one line per chamber, a stop per stage, untravelled track dashed. */
export function RouteMap({ stops, selected, onSelect, current, label, plain }: RouteMapProps) {
  // Group consecutive stops by line for the line names above the track.
  const groups: { line: Line; span: number }[] = [];
  for (const s of stops) {
    const last = groups.at(-1);
    if (last && last.line === s.line) last.span += 1;
    else groups.push({ line: s.line, span: 1 });
  }
  return (
    <div>
      <div className="lines" aria-hidden="true">
        {groups.map((g, i) => (
          <span key={i} style={{ gridColumn: `span ${g.span}` }}>
            <span className={`bullet fill c-${g.line === 'president' ? 'pres' : g.line}`} />
            {LINE_NAME[g.line]}
          </span>
        ))}
      </div>
      <ol className="stations" aria-label={label}>
        {stops.map((s) => {
          const style = { '--line': LINE_VAR[s.line] } as CSSProperties;
          const body = (
            <>
              <span className="track">
                <span className="stop" />
              </span>
              <span>
                <span className="name">{s.label}</span>
                {plain ? (
                  <span className="sr-only">, {LINE_NAME[s.line]} line</span>
                ) : (
                  <span className="when">
                    {s.reached ? (s.date ? longDate(s.date) : 'Reached') : 'Ahead'}
                    <span className="sr-only">, {LINE_NAME[s.line]} line</span>
                  </span>
                )}
                {s.texts ? (
                  <span className="texts">
                    {s.texts} published {s.texts === 1 ? 'text' : 'texts'}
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
            >
              {onSelect ? (
                <button type="button" aria-pressed={selected === s.id} onClick={() => onSelect(s.id)}>
                  {body}
                </button>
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
