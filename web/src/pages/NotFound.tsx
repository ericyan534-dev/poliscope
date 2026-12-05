import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="wrap empty">
      <h1>This page is missing</h1>
      <p>
        The address may be mistyped. Start again from the <Link to="/">question box</Link>.
      </p>
    </div>
  );
}
