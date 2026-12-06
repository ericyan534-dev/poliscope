import { useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Thread } from '../components/Thread.tsx';
import { FEATURED } from '../lib/featured.ts';

export function AskPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const fromState = (location.state as { q?: string } | null)?.q;
  // An older link may still carry ?q=; the question moves into page state and leaves the address at once.
  const q = (fromState ?? params.get('q') ?? '').slice(0, 500);
  useEffect(() => {
    if (params.has('q')) navigate('/ask', { replace: true, state: { q } });
  }, [params, navigate, q]);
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
