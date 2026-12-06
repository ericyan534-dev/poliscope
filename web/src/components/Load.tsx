import { useEffect, useState } from 'react';
import { ApiError } from '../api.ts';

export type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error'; message: string };

/** Loads data for a set of keys; a result for older keys reads as loading, so nothing stale shows. */
export function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, deps: string[]): Load<T> {
  const key = deps.join('|');
  const [s, setS] = useState<{ key: string; value: Load<T> } | null>(null);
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
  return s && s.key === key ? s.value : { state: 'loading' };
}

export function Failure({ message }: { message: string }) {
  return (
    <div className="error" role="alert">
      <span className="bullet fill c-pres" aria-hidden="true" />
      <span>
        <strong>This part could not load.</strong>
        {message}
      </span>
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <div role="status" aria-busy="true">
      <p className="section-sub">{what}</p>
      <div className="skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
