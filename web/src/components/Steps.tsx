import type { StepState } from '../lib/turn.ts';

const SHORT: Record<string, string> = {
  route: 'Question',
  resolve: 'Bill',
  record: 'Record',
  versions: 'Texts',
  influence: 'Money',
  search: 'Search',
  retrieve: 'Sources',
  compose: 'Writing',
  verify: 'Checking',
};

/** The work in progress, drawn as stops on a short line; the full step names are kept for screen readers. */
export function Steps({ steps, open }: { steps: StepState[]; open: boolean }) {
  const live = steps.find((s) => s.state === 'start');
  if (open) {
    return (
      <>
        <ol className="progress" aria-label="Progress">
          {steps.map((s) => (
            <li key={s.id} data-state={s.state}>
              <span className="dot" aria-hidden="true" />
              <span>
                {SHORT[s.id] ?? s.label}
                <span className="sr-only">
                  : {s.label}
                  {s.state === 'done' ? ', done' : ', in progress'}
                </span>
              </span>
            </li>
          ))}
        </ol>
        <p className="progress-detail" aria-live="polite">
          {live ? `${live.label}${live.detail ? `: ${live.detail}` : ''}.` : ''}
        </p>
      </>
    );
  }
  return (
    <details className="how">
      <summary>How this answer was put together, in {steps.length} steps</summary>
      <ol>
        {steps.map((s) => (
          <li key={s.id}>
            {s.label}
            {s.detail ? `: ${s.detail}` : ''}
          </li>
        ))}
      </ol>
    </details>
  );
}
