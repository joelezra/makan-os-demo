import { Component, type ReactNode } from 'react';
import { reportPageError } from './client-errors.ts';
import { Button } from './controls.tsx';
import { Screen } from './screen.tsx';
import type { ScreenKind } from './scope.ts';
import { strings } from './strings.ts';
import { APP_VERSION } from './version.ts';

/**
 * Around every routed page (app.tsx): a page that throws while it draws, or
 * whose file will not load, shows "Something went wrong" with Retry in the
 * page's language, never a blank page. Retry loads the address again, which
 * also fetches a newer build. The error goes to the console and to our own
 * log (client-errors.ts).
 */
export class PageBoundary extends Component<{ readonly kind: ScreenKind; readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error('page failed', APP_VERSION, error);
    reportPageError(error, 'page boundary');
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <Screen kind={this.props.kind} title={strings.common.brokenTitle} lead={strings.common.brokenBody}>
        <Button
          type="button"
          main
          onClick={() => {
            location.reload();
          }}
        >
          {strings.common.retry}
        </Button>
      </Screen>
    );
  }
}

/** Around the features' layers (app.tsx): a layer is an overlay, so one that fails logs, reports and draws nothing, leaving the page under it. */
export class LayerBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error('layer failed', APP_VERSION, error);
    reportPageError(error, 'layer boundary');
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

