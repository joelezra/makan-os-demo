import type { ComponentType } from 'react';
import type { BusinessDay, StoredEvent } from '@makan/contracts';
import type { ScreenDecl, ScreenTable } from '@makan/contracts/client';
import type { StationAnswer, StationExecutor } from '../runtime/executor.ts';

/**
 * What a screen component is handed by the station shell: where to go next
 * (a screen of its own feature, by name), Start over, and a hold on the idle
 * timeout. Everything else a screen reaches through the kit's hooks
 * (kit/station.tsx).
 */
export interface ScreenProps {
  readonly go: (screen: string) => void;
  readonly startOver: () => void;
  /** While held, the shell never starts over on idle: the diner is at a device the kiosk follows (the card terminal on a sale), not walking away. */
  readonly holdIdle: (held: boolean) => void;
}

/** Why the shell ends an order the diner left: Start over, or the idle timeout. */
export type OrderEnd = 'started over' | 'idle';

/** How long an open order sits with no input before the shell asks to continue, and how long that question counts down before the order ends, in seconds. */
export interface IdleTimes {
  readonly askAfterSeconds: number;
  readonly countdownSeconds: number;
}

/** What a feature's `reset` reaches: run a command on the station, read a view. */
export interface ResetHost {
  readonly run: (kind: string, body: unknown) => Promise<StationAnswer>;
  readonly rows: StationExecutor['rows'];
}

/** A command a kiosk runs in the cloud (the cloud link's `command`, seams/cloud-link/port: CloudCommand). */
export interface DemoCloudRequest {
  readonly feature: string;
  readonly kind: string;
  readonly body: unknown;
  readonly commandId: string;
}

/** The cloud's answer to one (seams/cloud-link/port: CloudCommandResult). */
export type DemoCloudAnswer = { readonly outcome: 'accepted'; readonly events: readonly StoredEvent[]; readonly minted?: readonly string[] } | { readonly outcome: 'refused'; readonly refusal: string } | { readonly outcome: 'failed'; readonly cause: string };

/** The station a demo cloud answers: its group, its own id, its outlet and its open business day. */
export interface DemoCloudPlace {
  readonly groupId: string;
  readonly stationId: string;
  readonly outletId: string;
  readonly businessDay: BusinessDay;
}

/** A picture bundled with the app: what importing a .jpg gives (Metro native: an asset number; Expo web: its URL and size; vite, in tests: a URL). */
export type BundledImage = number | string | { readonly uri: string };

/** A feature's station surface, as packages/station composes it (src/features.gen.ts). */
export interface FeatureStation {
  readonly feature: string;
  readonly screens: Readonly<Record<string, ScreenDecl & { readonly component: ComponentType<ScreenProps> }>>;
  /**
   * Sample data a test outlet's station holds read-only until station sync
   * (the sample menu, which the client replaces), so the laptop and the iMin
   * demo offer something before any cloud is reached. Test outlets only: a
   * live binding never holds it (packages/station/src/sample.ts). `at` names
   * the station's outlet and a business day of it, for an outlet setting, and the sequence its first
   * event takes in the group's stream.
   */
  readonly sample?: (groupId: string, at: { readonly outlet: { readonly outletId: string; readonly businessDay: BusinessDay }; readonly from: number }) => readonly StoredEvent[];
  /**
   * The pictures the sample data's `item image set` events name, by media id:
   * bundled with the app, so a test outlet's kiosk shows them before station
   * sync. Test outlets only, as `sample` (packages/station/src/sample.ts).
   */
  readonly sampleMedia?: Readonly<Record<string, BundledImage>>;
  /** Demo only: this feature's controls in the demo panel beside the kiosk (an outlet setting the diner never sees). */
  readonly demo?: ComponentType;
  /**
   * Demo only (a test outlet): the command the demo panel's receipt reprint
   * runs, with `{ billId }`, as the demo staff member (the kit's
   * `useDemoReprint`). One feature declares it; the shell runs no other
   * command as staff.
   */
  readonly demoReprint?: { readonly kind: string };
  /**
   * Demo only (a test outlet on `?cloud=emulated`, the laptop): how the
   * emulated cloud answers this feature's own cloud commands, as its cloud
   * surface would, for the station `at`; undefined gives no answer, as with
   * no network. The shell hands each command to the feature that owns it.
   */
  readonly demoCloud?: (request: DemoCloudRequest, at: DemoCloudPlace) => DemoCloudAnswer | undefined;
  /** Ends what the diner left open when the shell starts over (Start over, idle). */
  readonly reset?: (host: ResetHost, why: OrderEnd) => Promise<void>;
  /** Reads the outlet's idle times when an order starts: the one feature that declares them owns the setting. */
  readonly idleTimes?: (rows: ResetHost['rows'], outletId: string) => Promise<IdleTimes>;
}

/**
 * T10: a feature binds a component to every screen of its values entry and to
 * no other, as `bindPages` does for routes (T08): a missing or extra key is a
 * compile error here.
 */
export function bindScreens<const S extends ScreenTable>(feature: string, screens: S, components: { readonly [K in keyof S]: ComponentType<ScreenProps> }, extra: Pick<FeatureStation, 'sample' | 'sampleMedia' | 'reset' | 'demo' | 'demoReprint' | 'demoCloud' | 'idleTimes'> = {}): FeatureStation {
  return {
    feature,
    screens: Object.fromEntries(Object.entries(screens).map(([name, decl]) => [name, { ...decl, component: components[name as keyof S] }])),
    ...extra,
  };
}
