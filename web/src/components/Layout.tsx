import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';

/** The mark: a station stop on a line. */
export function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 26 26" aria-hidden="true">
      <rect x="0" y="10" width="26" height="6" rx="3" fill="#da291c" />
      <circle cx="13" cy="13" r="9" fill="#ffffff" stroke="#da291c" strokeWidth="4.5" />
    </svg>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="band">
        <div className="wrap band-row">
          <Link to="/" className="brand" aria-label="PoliScope home">
            <Mark />
            PoliScope
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Ask
            </NavLink>
            <NavLink to="/members">Members</NavLink>
            <NavLink to="/lobbying">Lobbying</NavLink>
            <NavLink to="/following">Following</NavLink>
            <NavLink to="/about">
              <span className="wide-only">How it works</span>
              <span className="narrow-only">About</span>
            </NavLink>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="foot">
        <div className="foot-row">
          <span>
            Bills of the 108th to 119th Congress (2003 to today) from GovInfo and Congress.gov; roll calls from the House
            Clerk and the Senate; lobbying reports from 1999 at lda.gov; campaign money for 2004 to 2026 from the FEC; rules
            from the Federal Register. Built in Boston.
          </span>
          <a href="https://liqianyan.com">by Liqian (Eric) Yan · liqianyan.com</a>
        </div>
      </footer>
    </>
  );
}
