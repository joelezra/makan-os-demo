import { Component, Suspense, createContext, useContext, useId, useMemo, type ReactNode } from 'react';
import { encode } from 'uqr';
import { reportPageError } from '../client-errors.ts';
import { SiteAction, SiteFrame, SiteHeading, SiteNotice } from '../site/parts.tsx';
import { pairAgain, useStockStation, type BoundStockStation } from './binding.ts';
import { stockStationStrings as t } from './strings.ts';
import type { Where } from './where.ts';

const QUIET_MODULES = 4;

/** The pairing QR as SVG, the lowest correction that fits raised as far as its size allows, so a dim phone screen still reads. */
export function PairingCode({ value, label }: { readonly value: string; readonly label: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(value, { ecc: 'L', boostEcc: true, border: QUIET_MODULES });
    const runs: string[] = [];
    qr.data.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) runs.push(`M${String(x)} ${String(y)}h1v1h-1z`);
      });
    });
    return { size: qr.size, path: runs.join('') };
  }, [value]);
  return (
    <svg className="stock-station-qr" role="img" aria-label={label} data-testid="pairing-qr" viewBox={`0 0 ${String(size)} ${String(size)}`} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

/** A quantity or an amount typed on the phone's number pad (`decimal`): whole units, or a sum with its cents. The page reads what was typed; the field holds it as typed. */
export function NumberField({ label, value, onChange, unit }: { readonly label: string; readonly value: string; readonly onChange: (value: string) => void; readonly unit?: string }) {
  const id = useId();
  return (
    <span className="site-field">
      <label className="site-label" htmlFor={id}>
        {unit === undefined ? label : `${label} (${unit})`}
      </label>
      <input
        id={id}
        className="site-input"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </span>
  );
}

/** One line on where the phone is: being found, found and how closely, or why it cannot be. */
export function WhereLine({ where }: { readonly where: Where }) {
  const text = where.state === 'found' ? t.whereFound(where.accuracyMetres) : where.state === 'refused' ? t.whereRefused : where.state === 'unavailable' ? t.whereUnavailable : t.whereReading;
  return <SiteNotice tone={where.state === 'found' || where.state === 'reading' ? 'note' : 'problem'} text={text} />;
}

/** The station's stock location, as a page names where it records. */
export function StationPlace({ station }: { readonly station: BoundStockStation }) {
  return (
    <p className="stock-station-place">
      {station.binding.stockLocationName} · {station.binding.stationName}
    </p>
  );
}

const StationContext = createContext<BoundStockStation | null>(null);

/** The station this phone was bound as, for a page of the app: it calls and reads as this station. Only under StockStationShell, which draws no page before the phone is bound. */
export function useBoundStation(): BoundStockStation {
  const station = useContext(StationContext);
  if (station === null) throw new Error('useBoundStation: not under StockStationShell');
  return station;
}

/**
 * Around every page of the app (src/stock-station/app.tsx): unpaired, the
 * phone shows its pairing QR and waits for a manager's scan; bound, the page
 * draws with its station (`useBoundStation`). A phone with no binding never
 * reaches a page.
 */
export function StockStationShell({ children }: { readonly children: ReactNode }) {
  const now = useStockStation();
  if (now.state === 'bound') return <StationContext.Provider value={now.station}>{children}</StationContext.Provider>;
  return (
    <SiteFrame title={t.title}>
      <SiteHeading level="page" title={t.title} lead={t.pairLead} />
      {now.code === null ? null : <PairingCode value={now.code} label={t.pairCode} />}
      <SiteNotice tone={now.note === 'waiting' ? 'note' : 'problem'} text={t.pairNote[now.note]} />
    </SiteFrame>
  );
}

/** A station the cloud no longer knows (`unauthenticated`, `unknown station`): it was unbound, so the phone pairs again. */
export function NoLongerAuthorised() {
  return (
    <SiteFrame title={t.unboundTitle} foot={<SiteAction action={{ label: t.pairAgain, onClick: pairAgain }} />}>
      <SiteHeading level="page" title={t.unboundTitle} lead={t.unboundLead} />
    </SiteFrame>
  );
}

/** A path the app has no page for. */
export function NotHere() {
  return (
    <SiteFrame title={t.notHereTitle}>
      <SiteHeading level="page" title={t.notHereTitle} lead={t.notHereLead} />
    </SiteFrame>
  );
}

/** Around every page: one that throws while it draws, or whose file will not load, says so with Try again, never a blank page. */
export class StockStationBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    reportPageError(error, 'page boundary');
  }

  override render(): ReactNode {
    if (!this.state.failed) return <Suspense fallback={null}>{this.props.children}</Suspense>;
    return (
      <SiteFrame
        title={t.brokenTitle}
        foot={
          <SiteAction
            action={{
              label: t.retry,
              onClick: () => {
                location.reload();
              },
            }}
          />
        }
      >
        <SiteHeading level="page" title={t.brokenTitle} lead={t.brokenLead} />
      </SiteFrame>
    );
  }
}
