import type { StepState } from '../lib/turn.ts';

export function Steps({ steps, open }: { steps: StepState[]; open: boolean }) {
  const list = (
    <ol className="steps" aria-label="Progress">
      {steps.map((s) => (
        <li key={s.id} data-state={s.state}>
          <span className="box" aria-hidden="true" />
          <span>
            <span className="step-label">{s.label}</span>
            {s.detail && <span className="detail"> · {s.detail}</span>}
            <span className="sr-only">{s.state === 'done' ? ', done' : ', in progress'}</span>
          </span>
        </li>
      ))}
    </ol>
  );
  if (open) return list;
  return (
    <details className="also steps-toggle">
      <summary>How this answer was assembled ({steps.length} steps)</summary>
      {list}
    </details>
  );
}
