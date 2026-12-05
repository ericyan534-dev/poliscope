import { Link, useSearchParams } from 'react-router-dom';
import { Thread } from '../components/Thread.tsx';
import { FEATURED } from '../lib/featured.ts';

export function AskPage() {
  const [params] = useSearchParams();
  const q = (params.get('q') ?? '').slice(0, 500);
  return (
    <div className="wrap">
      {!q && (
        <section className="start" aria-labelledby="start-title">
          <h1 id="start-title">Ask about a federal bill</h1>
          <p className="section-sub">
            Type a bill number, a bill’s name or a topic below, or open one of these recorded journeys.
          </p>
          <div className="offer">
            {FEATURED.map((f) => (
              <Link key={f.slug} className="chip" to={`/example/${f.slug}`}>
                {f.question}
              </Link>
            ))}
          </div>
        </section>
      )}
      <Thread key={q} start={q || undefined} />
    </div>
  );
}
