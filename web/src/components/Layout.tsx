import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';

/** Copies each ledger column's heading onto its cells, so a table read as cards on a phone keeps its labels. */
function labelCells(root: HTMLElement): void {
  for (const table of Array.from(root.querySelectorAll<HTMLTableElement>('table.ledger'))) {
    const heads = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
    for (const row of Array.from(table.querySelectorAll('tbody tr'))) {
      Array.from(row.children).forEach((cell, i) => {
        const label = heads[i];
        if (label && cell instanceof HTMLElement && cell.dataset.label !== label) cell.dataset.label = label;
      });
    }
  }
}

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
  const main = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    labelCells(el);
    const watch = new MutationObserver(() => labelCells(el));
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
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
            <NavLink to="/about">About</NavLink>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} ref={main}>
        {children}
      </main>
      <footer className="foot">
        <div className="foot-row">
          <span>
            Bills of the 108th to 119th Congress (2003 to today) from GovInfo and Congress.gov; roll calls from the House
            Clerk and the Senate; lobbying reports from 1999 at lda.gov; campaign money for 2004 to 2026 from the FEC; rules
            from the Federal Register. Built in Boston.
          </span>
          <a href={document.documentElement.dataset.portfolio || "https://liqianyan.com"}>by Liqian (Eric) Yan · liqianyan.com</a>
        </div>
      </footer>
    </>
  );
}
