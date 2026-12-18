import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loading, Notice, Screen, SelectField, TabStrip, Unanswered, command, currentStaff, marketFormat, navigate, newCommandId, sayNoAnswer, toSignIn, type MarketFormat, type ProjectionName, type ShowQuery, type ShownRow, type SignedIn, rowsOf, SignedOut } from '@makan/command-center/kit';
import { marketAt, type Market } from '@makan/contracts/client';
import type { OutletRow, StationRow } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';
import { kitchen, organisation } from './reads.ts';
import { t } from './strings.ts';

/**
 * What every kitchen page shares: the outlet it is about (picked once, kept
 * for the tab), the kitchen pages' tabs, reading a projection and issuing a
 * command with what the answer means for the page.
 */
export const FEATURE = 'kitchen-display';


/** A kitchen projection's rows, narrowed by its query where it takes one (order-priorities and kitchen-pressure-business-day by outlet); typed by the manifest. */
export async function rows<P extends ProjectionName<typeof feature>>(groupId: string, projection: P, query: ShowQuery = {}): Promise<readonly ShownRow<typeof feature, P>[]> {
  return rowsOf(await kitchen.show(groupId, projection, query));
}

/** A kitchen projection's row, as the manifest declares it. */
export type KitchenRow<P extends ProjectionName<typeof feature>> = ShownRow<typeof feature, P>;

/** What a command came to, as a page shows it: done, refused with words to show, or failed. */
export type Issued = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly refusal: string; readonly words: string } | { readonly kind: 'failed'; readonly words: string };

/** Issues one of the kitchen's commands; a signed-out answer goes to sign-in. */
export async function issue(groupId: string, name: string, body: unknown): Promise<Issued> {
  try {
    const outcome = await command(groupId, FEATURE, name, body, newCommandId());
    if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
      toSignIn();
      return { kind: 'failed', words: t.common.saveFailed };
    }
    if (outcome.outcome === 'accepted') return { kind: 'done' };
    if (outcome.outcome === 'refused') return { kind: 'refused', refusal: outcome.refusal, words: (t.refused as Readonly<Record<string, string | undefined>>)[outcome.refusal] ?? t.common.saveFailed };
    return { kind: 'failed', words: t.common.saveFailed };
  } catch (error) {
    return { kind: 'failed', words: error instanceof Unanswered ? sayNoAnswer(error) : t.common.saveFailed };
  }
}

/** The outlet a kitchen page is about, with what the page needs of it. */
export interface At {
  readonly groupId: string;
  readonly staff: SignedIn;
  readonly outlet: OutletRow;
  /** Every outlet of the group, a live one before a test one. */
  readonly outlets: readonly OutletRow[];
  /** The outlet's kitchen screens (stations bound as a KDS). */
  readonly screens: readonly StationRow[];
  /** The outlet's market: its times and dates. */
  readonly format: MarketFormat;
}

const pickedKey = (groupId: string) => `makan.kitchen-outlet.${groupId}`;

function keptOutlet(groupId: string): string | null {
  try {
    return sessionStorage.getItem(pickedKey(groupId));
  } catch {
    return null;
  }
}

function keepOutlet(groupId: string, outletId: string): void {
  try {
    sessionStorage.setItem(pickedKey(groupId), outletId);
  } catch {
    return;
  }
}

interface Group {
  readonly staff: SignedIn;
  readonly outlets: readonly OutletRow[];
  readonly stations: readonly StationRow[];
  readonly market: Market | undefined;
}

type Tab = keyof typeof routes;
const TABS: readonly Tab[] = ['orders', 'alerts', 'pressure', 'settings', 'departments', 'items', 'screens'];

/** The kitchen pages' tabs, one row: the current one marked, the rest one tap away. */
function Tabs({ here }: { readonly here: Tab }) {
  return (
    <TabStrip
      label={t.tabs.label}
      tabs={TABS.map((tab) => ({ key: tab, label: t.tabs[tab] }))}
      current={here}
      onPick={(tab) => {
        navigate(routes[tab].path);
      }}
    />
  );
}

/**
 * A kitchen page: the staff frame, the kitchen tabs, the outlet picker when
 * the group has more than one, and the page itself for the outlet picked
 * (`children`), drawn again when another is picked; a page about every
 * outlet (`everyOutlet`) shows no picker and names no one outlet. Every tab
 * draws the same frame, as wide as the widest needs, with the tabs above the
 * title, so nothing moves but the page when a manager goes from tab to tab.
 */
export function KitchenPage({ groupId, here, title, lead, configures = false, everyOutlet = false, children }: { readonly groupId: string; readonly here: Tab; readonly title: string; readonly lead: string; readonly configures?: boolean; readonly everyOutlet?: boolean; readonly children: (at: At) => ReactNode }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [failed, setFailed] = useState<string>();
  const [outletId, setOutletId] = useState<string | null>(() => keptOutlet(groupId));

  const load = useCallback(async () => {
    try {
      const [staff, outlets, stations, market] = await Promise.all([
        currentStaff(),
        organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then(rowsOf),
        organisation.show(groupId, ORGANISATION.stations, { limit: 500 }).then(rowsOf),
        organisation.show(groupId, ORGANISATION.market).then(rowsOf),
      ]);
      if (staff === null) throw new SignedOut();
      setGroup({ staff, outlets, stations, market: market[0]?.market });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : t.common.loadFailed);
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A live outlet before a test one, so the pilot's outlet comes first.
  const outlets = [...(group?.outlets ?? [])].sort((a, b) => Number(a.trading !== undefined) - Number(b.trading !== undefined));
  const outlet = outlets.find((row) => row.outletId === outletId) ?? outlets[0];
  const at: At | null =
    group === null || outlet === undefined
      ? null
      : {
          groupId,
          staff: group.staff,
          outlet,
          outlets,
          screens: group.stations.filter((station) => station.outletId === outlet.outletId && station.role === 'kds'),
          format: marketFormat(marketAt(outlet, group.market)),
        };

  return (
    <Screen kind="office" title={title} lead={lead} wide configures={configures} nav={<Tabs here={here} />} staff={{ groupId, who: group?.staff ?? null, outlet: everyOutlet ? null : (outlet?.name ?? null) }}>
      {failed !== undefined && <Notice tone="error">{failed}</Notice>}
      {failed === undefined && group === null && <Loading label={t.common.loading} />}
      {group !== null && outlets.length === 0 && <Notice tone="info">{t.common.noOutlet}</Notice>}
      {!everyOutlet && outlets.length > 1 && outlet !== undefined && (
        <SelectField
          width="choice"
          label={t.common.outlet}
          value={outlet.outletId}
          onChange={(event) => {
            setOutletId(event.target.value);
            keepOutlet(groupId, event.target.value);
          }}
        >
          {outlets.map((row) => (
            <option key={row.outletId} value={row.outletId}>
              {row.trading === undefined ? row.name : t.common.testOutlet(row.name)}
            </option>
          ))}
        </SelectField>
      )}
      {/* Keyed by the outlet, so a page's state starts again when another outlet is picked. */}
      {at !== null && <Fragment key={at.outlet.outletId}>{children(at)}</Fragment>}
    </Screen>
  );
}

/** A whole number typed into a field, within its bounds, or the words that say what to type. */
export function wholeNumber(typed: string, min: number, max: number): { readonly value: number } | { readonly problem: string } {
  const trimmed = typed.trim();
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return Number.isInteger(value) && value >= min && value <= max ? { value } : { problem: t.common.wholeNumber(min, max) };
}

/** A cook time as an owner says it: "4 minutes", "90 seconds". */
export const cookTime = (seconds: number): string => (seconds % 60 === 0 ? t.common.minutes(seconds / 60) : t.common.seconds(seconds));

/** A number field left empty means none (the outlet's or the department's own); else a whole number within its bounds. */
export function optionalNumber(typed: string, min: number, max: number): { readonly value: number | null } | { readonly problem: string } {
  return typed.trim() === '' ? { value: null } : wholeNumber(typed, min, max);
}

/** The bounds of each number the kitchen's commands take (KitchenSettings, KitchenDepartment in domain/commands.ts). */
export const BOUNDS = {
  warnMinutes: [1, 120],
  overdueMinutes: [1, 180],
  dineInTargetMinutes: [1, 60],
  takeawayTargetMinutes: [1, 60],
  deliveryTargetMinutes: [1, 60],
  pressurePercent: [2, 100],
  easedPercent: [1, 99],
  criticalPercent: [3, 100],
  criticalEasedPercent: [2, 99],
  pressureHoldMinutes: [1, 60],
  lateGraceMinutes: [0, 30],
  pressureMinOpenOrders: [1, 100],
  readyStripMinutes: [1, 30],
  paperAfterSeconds: [10, 300],
  restoredCutoffMinutes: [5, 240],
  cooks: [1, 10],
  cookSeconds: [10, 3600],
  targetMinutes: [1, 60],
} as const satisfies Readonly<Record<string, readonly [number, number]>>;
