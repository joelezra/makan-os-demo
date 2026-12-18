import type { AccountRole, Actor, GroupId, Instant, OutletId, Registry, StockLocationId } from '@makan/contracts';
import type { StaffAccountAnswer, StaffPasswordAnswer, WireOutcome } from '@makan/cloud';
import { cloudTarget } from './targets/cloud.ts';
import { emulatorTarget } from './targets/emulator.ts';

/**
 * The target interface: what a check is written against, never a target
 * (CLI standard s8). Two adapters: emulator (the cloud and the demo shop's
 * stations in this process) and cloud (HTTP).
 *
 * `run` takes the command in kebab case, as typed on the command line and in
 * the route. `drill` arms a seam scenario on the target before the next
 * process run. On the emulator that is `EmulatorControls.arm`; on the bench it
 * prints the human step and waits for Enter; on `--cloud` it is refused (exit
 * 4) unless the cloud runs emulator adapters, which staging never does.
 */
export interface Target {
  readonly info: { readonly kind: 'emulator' | 'cloud'; readonly address?: string; readonly readOnly: boolean };
  run(feature: string, command: string, input: unknown, as: CallAs & { readonly commandId?: string }): Promise<WireOutcome>;
  show(feature: string, projection: string, query: unknown, as: CallAs): Promise<WireOutcome>;
  /** The command outcome log, newest first (a manager's read). */
  outcomes(query: unknown, as: CallAs): Promise<WireOutcome>;
  /** What the outcome log keeps no row for, counted per reason, route and hour. */
  rejections(as: CallAs): Promise<WireOutcome>;
  drill(feature: string, process: string, scenario: string): Promise<void>;
  /** Emulator only: run one of the feature's schedules now, as the cloud's clock would. */
  tick?(feature: string, schedule: string): Promise<void>;
  /** Emulator adapters only: the last thing a seam's emulator observed for `key` (the code "sent" to a phone). Undefined when nothing was. */
  observe?(seam: string, key: string): Promise<object | undefined>;
  /** Emulator adapters only: arm a scenario on a seam's emulator (`pos seam scale arm unstable`). */
  arm?(seam: string, scenario: string): Promise<void>;
  /** Emulator adapters only: put a value into a device emulator (`pos seam scale feed 412`: grams on the plate). */
  feed?(seam: string, value: string): Promise<void>;
  /** Emulator adapters only: what a device emulator reads now (`pos seam scale read`); undefined when it reads nothing. */
  read?(seam: string): Promise<object | undefined>;
  /**
   * Add a staff account of the selected group that signs in to the command
   * center: an owner, or an outlet manager of the outlets named (staff-roles
   * R1, R9). An owner adds it: on the cloud, the staff session (`POS_SESSION`,
   * the dev token) of an owner of that group; on the emulator, `by`.
   */
  addStaffAccount(email: string, password: string, role: AccountRole, places: { readonly outletIds: readonly OutletId[]; readonly stockLocationIds: readonly StockLocationId[] }, by: Actor): Promise<StaffAccountAnswer>;
  /** A new password for a staff account of the selected group, ending its sessions; by an owner of that group, as add. */
  setStaffPassword(email: string, password: string, by: Actor): Promise<StaffPasswordAnswer>;
  /** Reachable and answering? Says what it reached. */
  probe(): Promise<string>;
  close(): Promise<void>;
}

/** Who a call is from: an actor, or the member holding a member pass; and the station token it comes through, if any (staff at a cashier station, or a customer at a voucher station, which is the station itself). */
export interface CallAs {
  readonly actor: Actor;
  readonly pass?: string;
  /** The pass of a supplier contact signed in on the supplier portal: the call is that contact's. */
  readonly supplierPass?: string;
  readonly station?: string;
  /** Emulator only (`--station <id>`): the demo shop station that decides a station command, against its own log, or whose views a show reads. */
  readonly decidedAt?: string;
}

export interface TargetSelection {
  readonly kind: 'emulator' | 'cloud';
  readonly address?: string;
  readonly readOnly: boolean;
  readonly groupId: GroupId;
  /** Emulator only: where PGlite and the emulator adapters keep state between runs; undefined is memory. */
  readonly stateDir?: string;
  /** Cloud only: the staff session token (`POS_SESSION`), sent when the actor is staff. */
  readonly session?: string;
  /** Emulator only: the instant the emulated cloud's clock reads, for driving days, hours and lapses from a recipe. */
  readonly at?: Instant;
}

/** The target `selection` names, running the features of `registry`. */
export async function selectTarget(selection: TargetSelection, registry: Registry): Promise<Target> {
  switch (selection.kind) {
    case 'emulator':
      return emulatorTarget(selection, registry);
    case 'cloud':
      return cloudTarget(selection, registry);
  }
}
