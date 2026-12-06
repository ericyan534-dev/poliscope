import type React from 'react';
import { useEffect, useState } from 'react';
import { ApiError } from '../api.ts';

export type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error'; message: string };

/** Loads data for a set of keys; a result for older keys reads as loading, so nothing stale shows. */
export function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, deps: string[]): Load<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = `${deps.join('|')}#${attempt}`;
  const [s, setS] = useState<{ key: string; value: Load<T> } | null>(null);
  const retry = () => setAttempt((n) => n + 1);
  useEffect(() => {
    const c = new AbortController();
    fn(c.signal).then(
      (data) => setS({ key, value: { state: 'ok', data } }),
      (err: Error) => {
        if (err.name !== 'AbortError') {
          setS({ key, value: { state: 'error', message: err instanceof ApiError ? err.message : 'Something went wrong.' } });
        }
      },
    );
    return () => c.abort();
    // fn closes over the same keys that make up `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { ...(s && s.key === key ? s.value : { state: 'loading' as const }), retry };
}

/** A part that could not load says why, keeps the rest of the page, and offers to try that part again. */
export function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error" role="alert">
      <span className="bullet fill c-pres" aria-hidden="true" />
      <span>
        <strong>This part could not load.</strong> {message}
        {onRetry && (
          <button type="button" className="chip retry" onClick={onRetry}>
            Try again
          </button>
        )}
      </span>
    </div>
  );
}

/** A loading state that holds roughly the space of what replaces it, so the page does not jump. */
export function Loading({ what, reserve }: { what: string; reserve?: number }) {
  return (
    <div role="status" aria-busy="true" className={reserve ? 'loading-block' : undefined} style={reserve ? ({ '--reserve': `${reserve}px` } as React.CSSProperties) : undefined}>
      <p className="section-sub">{what}</p>
      <div className="skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
