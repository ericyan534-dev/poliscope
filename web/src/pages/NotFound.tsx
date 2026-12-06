import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="wrap empty">
      <h1>This address leads nowhere on the map</h1>
      <p className="section-sub">The link may be mistyped, or the page may have moved.</p>
      <div className="offer">
        <Link className="btn btn-link" to="/">
          Back to the start
        </Link>
        <Link className="chip" to="/about">
          How PoliScope works
        </Link>
      </div>
    </div>
  );
}
