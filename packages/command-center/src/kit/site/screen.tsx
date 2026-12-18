import { Component, useEffect, type ReactNode } from 'react';
import { reportPageError } from '../client-errors.ts';
import { siteStrings } from './strings.ts';

/**
 * A whole screen of the ordering site: its title, the line under it and what
 * follows. Drawn by site.css, the site's own small stylesheet, never by the
 * staff kit's (kit.css), so a phone loads only what the site draws.
 */
export function SiteScreen({ title, lead, children }: { readonly title: string; readonly lead?: string; readonly children?: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <main className="site-screen">
      <h1 className="site-title">{title}</h1>
      {lead === undefined ? null : <p className="site-lead">{lead}</p>}
      {children}
    </main>
  );
}

/** The site's one button look: a full-width tap target of at least 48 px. */
export function SiteButton({ onClick, children }: { readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" className="site-button" onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * Around every site page (src/site/app.tsx): a page that throws while it
 * draws, or whose file will not load, shows "Something went wrong" with Try
 * again, never a blank page; the error goes to our own log (client-errors.ts).
 */
export class SiteBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    reportPageError(error, 'page boundary');
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <SiteScreen title={siteStrings.brokenTitle} lead={siteStrings.brokenLead}>
        <SiteButton
          onClick={() => {
            location.reload();
          }}
        >
          {siteStrings.retry}
        </SiteButton>
      </SiteScreen>
    );
  }
}
