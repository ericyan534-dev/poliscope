import { useSearchParams } from 'react-router-dom';
import { Thread } from '../components/Thread.tsx';

export function AskPage() {
  const [params] = useSearchParams();
  const q = (params.get('q') ?? '').slice(0, 500);
  return (
    <div className="wrap">
      <Thread key={q} start={q || undefined} />
    </div>
  );
}
