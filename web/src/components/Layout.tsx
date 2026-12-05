import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';

export function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 22 22" aria-hidden="true">
      <rect x="1" y="1" width="20" height="20" fill="none" stroke="#b0241b" strokeWidth="2" />
      <path d="M5 7h12M5 11h12M5 15h7" stroke="#15171b" strokeWidth="2" />
    </svg>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="head">
        <div className="wrap head-row">
          <Link to="/" className="brand" aria-label="PoliScope home">
            <Mark />
            PoliScope
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Ask
            </NavLink>
            <NavLink to="/about">How it works</NavLink>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="foot">
        <div className="foot-row">
          <span>Sources: GovInfo, Congress.gov, lda.gov and the FEC. Coverage: the 117th to 119th Congress.</span>
          <a href="https://liqianyan.com">by Liqian (Eric) Yan · liqianyan.com</a>
        </div>
      </footer>
    </>
  );
}
