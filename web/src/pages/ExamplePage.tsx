import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { FeaturedRun } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { Thread } from '../components/Thread.tsx';
import { replay } from '../lib/turn.ts';

export function ExamplePage() {
  const { slug = '' } = useParams();
  const [run, setRun] = useState<FeaturedRun | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    setRun(null);
    setFailed(false);
    api.featured(slug.replace(/[^a-z0-9-]/g, ''), c.signal).then(setRun, (err: Error) => {
      if (err.name !== 'AbortError') setFailed(true);
    });
    return () => c.abort();
  }, [slug]);

  if (failed) {
    return (
      <div className="wrap empty">
        <h1>That example is missing</h1>
        <p>
          The filed examples are listed on the <Link to="/">home page</Link>.
        </p>
      </div>
    );
  }
  if (!run) {
    return (
      <div className="wrap" style={{ paddingTop: 32 }}>
        <div className="skeleton" aria-label="Loading the example">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }
  const turns = run.turns.map((t) => replay(t.question, t.context ?? {}, t.events));
  return (
    <div className="wrap">
      <Thread key={slug} initialTurns={turns} />
    </div>
  );
}
