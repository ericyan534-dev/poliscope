import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { FeaturedRun } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { Thread } from '../components/Thread.tsx';
import { replay } from '../lib/turn.ts';

export function ExamplePage() {
  const { slug = '' } = useParams();
  const [loaded, setLoaded] = useState<{ slug: string; run: FeaturedRun | null } | null>(null);

  useEffect(() => {
    const c = new AbortController();
    api.featured(slug.replace(/[^a-z0-9-]/g, ''), c.signal).then(
      (run) => setLoaded({ slug, run }),
      (err: Error) => {
        if (err.name !== 'AbortError') setLoaded({ slug, run: null });
      },
    );
    return () => c.abort();
  }, [slug]);
  const current = loaded && loaded.slug === slug ? loaded : null;
  const run = current?.run ?? null;
  const failed = current !== null && current.run === null;

  if (failed) {
    return (
      <div className="wrap empty">
        <h1>That journey could not be opened</h1>
        <p className="section-sub">The recorded journeys are listed on the home page, and any question can be asked live.</p>
        <div className="offer">
          <Link className="btn btn-link" to="/">
            Back to the start
          </Link>
        </div>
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
