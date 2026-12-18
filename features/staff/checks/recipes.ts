import { cliName } from '@makan/contracts';
import { onClock, recipe, type RecipeStep } from '@makan/cli/kit';
import { MinimumWeightSet, SetMinimumWeight, feature as bill } from '../../bill-and-receipt/domain/index.ts';
import { BusinessDayCloseOrdered, BusinessDayReopenOrdered, CloseBusinessDay, ReopenBusinessDay, businessDays, feature as day } from '../../business-day/domain/index.ts';
import { ChangeCrmSettings, ExportMembers, IdentifyMember, MemberIdentified, RedeemVoucher, VoucherRedeemed, crmSettings, feature as crm, member } from '../../crm/domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../../crm/domain/values.ts';
import { SetMenuItem, feature as menuItemList } from '../../menu-item-list/domain/index.ts';
import { BindStation, GroupClosingSet, OutletClosingSet, SetBrand, SetGroupClosing, SetOutlet, SetOutletClosing, StationBound, feature as org, outlets, stations } from '../../organisation/domain/index.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { memberWithOpeningVoucher } from '../../crm/checks/index.ts';
import { operationsManagerRunsTheGroup } from './operations-manager.recipes.ts';
import { warehouseManagerScope } from './warehouse-manager.recipes.ts';

/**
 * The recipes that prove the four staff journeys (fnb-pos docs/spec/mvp.md,
 * Journeys; docs/spec/staff-roles.md section 6). Recipes named
 * `isolation: ...` are the core proof: one outlet's manager never reads or
 * changes another outlet's data, and is let in at their own.
 *
 * Who is who, on the emulator: `--as staff` (the CLI's dev staff) is the
 * group's owner (R13: its first account, added by our ops when the emulator
 * opens the group). `--as staff:<id>` is the account `<id>`, whose role and
 * outlets the runtime reads from the staff list on every request (R11):
 * KM_MANAGER is KM Test's outlet manager.
 *
 * A read step holds both sides of isolation: `row` a row of the manager's
 * outlet is shown, `noRow` no row of another outlet is (6.7, "only KM Test's
 * rows"). The cloud's HTTP tests hold the exact rows too
 * (packages/cloud/tests/staff-roles.test.ts).
 */

/** 12 Nov 2026, a Thursday. */
const OPEN = '2026-11-12T08:00:00+08:00';
const at = (time: string) => `--at 2026-11-12T${time}+08:00`;

/** The CLI's dev staff on the emulator (packages/cli/src/tree.ts EMULATOR_STAFF): the group's owner. */
const OWNER = FIXTURE_OWNER;
/** KM Test's outlet manager. */
const KM_MANAGER = '01a20000-0000-7000-8000-00000000a001';
/** A second account the owner adds by the staff command, with no sign-in. */
const NEW_MANAGER = '01a20000-0000-7000-8000-00000000a002';
/** An outlet id the group does not have, as another group's would be (6.14). */
const ANOTHER_GROUPS_OUTLET = '01a20000-0000-7000-8000-00000000dead';

const asManager = `--as staff:${KM_MANAGER}`;
const OPS_MANAGER = '01a20000-0000-7000-8000-00000000a003';
const asOps = `--as staff:${OPS_MANAGER}`;
/** A member and an export no one made: an owner-only command is refused for its role before anything is looked up. */
/** A member pass no one holds: the gate refuses before it is looked up. */
const COUNTER_PASS = 'staff-recipe-counter-pass-000000000000';
const NOBODY = '01a20000-0000-7000-8000-00000000b0b0';
const EXPORT_ID = '01a20000-0000-7000-8000-00000000e0e0';

/** A line of another feature, its names read from that feature (F04): `<feature> <command> <flags>`. */
const run = (feature: { readonly name: string }, command: { readonly kind: string }, flags: string) => `${feature.name} ${cliName(command.kind)} ${flags}`.trim();
/** A look at another feature's projection. */
const show = (feature: { readonly name: string }, projection: { readonly name: string }, flags = '') => `${feature.name} show ${projection.name} ${flags}`.trim();

/** KampongMala with two outlets, KM Test ({kmTest}) and Outlet B ({outletB}), a kiosk bound at each, and no staff but the owner. */
const twoOutlets: readonly RecipeStep[] = [
  { line: run(org, SetBrand, '--name KampongMala'), expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: run(org, SetOutlet, '--brand-id {brandId} --name "KM Test" --reporting-hour 0'), expect: 'accepted', capture: { kmTest: 'events.0.payload.outletId' } },
  { line: run(org, SetOutlet, '--brand-id {brandId} --name "Outlet B" --reporting-hour 0'), expect: 'accepted', capture: { outletB: 'events.0.payload.outletId' } },
  { line: run(org, BindStation, '--station-id km-kiosk-1 --outlet-id {kmTest} --name "KM kiosk" --role unattended --token staff-recipe-km-kiosk-token-0000000'), expect: 'accepted' },
  { line: run(org, BindStation, '--station-id b-kiosk-1 --outlet-id {outletB} --name "B kiosk" --role unattended --token staff-recipe-b-kiosk-token-00000000'), expect: 'accepted' },
];

/** `twoOutlets`, and the owner makes KM_MANAGER the outlet manager of KM Test. */
const withKmManager: readonly RecipeStep[] = [
  ...twoOutlets,
  { line: `staff add-staff --staff-id ${KM_MANAGER} --role outlet-manager --outlet-ids {kmTest}`, expect: 'accepted', events: ['staff added'] },
];

const closeDay = (outlet: string, time: string, who = '') => run(day, CloseBusinessDay, `--outlet-id {${outlet}} --business-day 2026-11-12 --reason "Short staffed" ${who} ${at(time)}`).replace(/\s+/g, ' ');
const reopenDay = (outlet: string, time: string, who: string) => run(day, ReopenBusinessDay, `--outlet-id {${outlet}} --business-day 2026-11-12 --reason "Stock arrived" ${who} ${at(time)}`);

export const ownerSeesTheGroup = recipe("the owner sees and runs the whole group: every outlet, every station, the staff list, and either outlet's day", {
  journey: 'staff.owner-signs-in',
  intent:
    "The group's first account is its owner (R13), as Joel's login becomes on the day roles land (section 4). The owner reads both outlets and both kiosks, reads the staff list with themself as owner and no outlet list (an owner holds every outlet), reads the members list and the CRM settings in full, and closes either outlet's day (6.1).",
  steps: onClock(OPEN, [
    ...twoOutlets,
    { line: 'staff show staff-list', expect: 'rows', row: { staffId: OWNER, role: 'owner', outletIds: [], endedAt: null } },
    { line: show(org, outlets), expect: 'rows', row: { outletId: '{kmTest}' } },
    { line: show(org, outlets), expect: 'rows', row: { outletId: '{outletB}' } },
    { line: show(org, stations), expect: 'rows', row: { stationId: 'b-kiosk-1', outletId: '{outletB}' } },
    { line: show(crm, member), expect: 'rows' },
    { line: show(crm, crmSettings), expect: 'rows' },
    { line: closeDay('kmTest', '22:00:00'), expect: 'accepted', events: [BusinessDayCloseOrdered.kind] },
    { line: closeDay('outletB', '22:00:00'), expect: 'accepted', events: [BusinessDayCloseOrdered.kind] },
  ]),
});

export const isolationCloseOnlyOwnOutlet = recipe("isolation: an outlet manager closes and reopens their own outlet's day, and closing another outlet's is refused with no event", {
  journey: 'staff.outlet-manager-scope',
  intent:
    "KM Test's outlet manager closes KM Test's day and reopens it (6.2). Closing Outlet B's day is refused \"outside your outlets\" (R6, 6.3), before it is decided: the command outcome log keeps the refusal, naming the manager, and no event. Outlet B's day is still open, and the owner closes it.",
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: closeDay('kmTest', '22:00:00', asManager), expect: 'accepted', events: [BusinessDayCloseOrdered.kind] },
    { line: reopenDay('kmTest', '22:00:30', asManager), expect: 'accepted', events: [BusinessDayReopenOrdered.kind] },
    { line: closeDay('outletB', '22:01:00', asManager), expect: { refused: 'outside your outlets' } },
    { line: 'outcomes --outcome refused', expect: 'rows', row: { refusal: 'outside your outlets', actor: { kind: 'staff', staffId: KM_MANAGER }, eventIds: [] } },
    { line: closeDay('outletB', '22:02:00'), expect: 'accepted', events: [BusinessDayCloseOrdered.kind] },
  ]),
});

export const isolationNoStationFromAnotherOutlet = recipe("isolation: an outlet manager cannot take another outlet's kiosk for their own", {
  journey: 'staff.outlet-manager-scope',
  intent:
    "B kiosk is bound at Outlet B. KM Test's outlet manager binding it to KM Test is refused \"outside your outlets\": the station's current outlet, read from state, is not theirs (R6, section 3, 6.4). Binding it again at Outlet B is refused the same. The station stays at Outlet B. A brand-new kiosk bound at Outlet B is refused too, and is not bound: the outlet the command names is checked, not only the one a station comes from. Binding a new kiosk at KM Test is theirs to do.",
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: run(org, BindStation, `--station-id b-kiosk-1 --outlet-id {kmTest} --name "B kiosk" --role unattended --token staff-recipe-b-kiosk-token-11111111 ${asManager}`), expect: { refused: 'outside your outlets' } },
    { line: run(org, BindStation, `--station-id b-kiosk-1 --outlet-id {outletB} --name "B kiosk" --role unattended --token staff-recipe-b-kiosk-token-22222222 ${asManager}`), expect: { refused: 'outside your outlets' } },
    { line: show(org, stations, '--station-id b-kiosk-1'), expect: 'rows', row: { stationId: 'b-kiosk-1', outletId: '{outletB}' } },
    { line: run(org, BindStation, `--station-id b-kiosk-2 --outlet-id {outletB} --name "B kiosk 2" --role unattended --token staff-recipe-b-kiosk-token-33333333 ${asManager}`), expect: { refused: 'outside your outlets' } },
    { line: show(org, stations), expect: 'rows', row: { stationId: 'b-kiosk-1', outletId: '{outletB}' }, noRow: { stationId: 'b-kiosk-2' } },
    { line: run(org, BindStation, `--station-id km-kiosk-2 --outlet-id {kmTest} --name "KM kiosk 2" --role unattended --token staff-recipe-km-kiosk-token-2222222 ${asManager}`), expect: 'accepted', events: [StationBound.kind] },
  ]),
});

export const isolationReadsOnlyOwnRows = recipe("isolation: an outlet manager reads only their outlet's outlets, stations and day orders, whatever the query names", {
  journey: 'staff.outlet-manager-scope',
  intent:
    "Both outlets close their day. KM Test's outlet manager reads outlets, stations and the day orders with no query, then with a query naming Outlet B: only KM Test's rows both times (R7, 6.7); the store query filters, not the page. The menu, shared group data, they read in full; the members list is refused (R8, 6.8).",
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: closeDay('kmTest', '22:00:00'), expect: 'accepted' },
    { line: closeDay('outletB', '22:00:00'), expect: 'accepted' },
    { line: show(org, outlets, asManager), expect: 'rows', row: { outletId: '{kmTest}' }, noRow: { outletId: '{outletB}' } },
    { line: show(org, outlets, `--outlet-id {outletB} ${asManager}`), expect: 'rows', noRow: { outletId: '{outletB}' } },
    { line: show(org, stations, asManager), expect: 'rows', row: { stationId: 'km-kiosk-1', outletId: '{kmTest}' }, noRow: { outletId: '{outletB}' } },
    { line: show(org, stations, `--outlet-id {outletB} ${asManager}`), expect: 'rows', noRow: { outletId: '{outletB}' } },
    { line: show(day, businessDays, `${asManager} ${at('22:05:00')}`), expect: 'rows', row: { outletId: '{kmTest}', latest: 'close' }, noRow: { outletId: '{outletB}' } },
    { line: show(day, businessDays, `--outlet-id {outletB} ${asManager} ${at('22:05:00')}`), expect: 'rows', noRow: { outletId: '{outletB}' } },
    { line: show(crm, member, asManager), expect: 'not allowed' },
  ]),
});

const aina = memberWithOpeningVoucher('staff-recipe-aina-pass-00000000000000');

export const isolationNoCounterAtAnotherOutlet = recipe("isolation: an outlet manager identifies a member and redeems a voucher at their own outlet's counter, never at another outlet's", {
  journey: 'staff.outlet-manager-scope',
  intent:
    "Identifying a member and redeeming a voucher name no outlet: the outlet is the one of the cashier station the request comes through (spec Q3; `CommandOutlet` `fromStation`). At KM Test's counter, KM Test's outlet manager is let in: they identify Aina and redeem her opening voucher. At Outlet B's counter they are refused \"outside your outlets\" for both, before the member or the voucher is looked up, and nothing is recorded. A counter command with no station resolved is refused the same: the gate fails closed.",
  files: aina.files,
  steps: onClock(OPEN, [
    ...withKmManager,
    ...aina.steps,
    { line: run(org, BindStation, '--station-id km-counter-1 --outlet-id {kmTest} --name "KM counter" --role cashier --token staff-recipe-km-counter-token-00000'), expect: 'accepted', events: [StationBound.kind] },
    { line: run(crm, IdentifyMember, `--pass staff-recipe-aina-pass-00000000000000 --at-station staff-recipe-km-counter-token-00000 ${asManager}`), expect: 'accepted', events: [MemberIdentified.kind], capture: { identificationId: 'events.0.payload.identificationId' } },
    { line: run(crm, RedeemVoucher, `--identification-id {identificationId} --voucher-id {voucherId} --at-station staff-recipe-km-counter-token-00000 ${asManager}`), expect: 'accepted', events: [VoucherRedeemed.kind] },
    { line: run(org, BindStation, '--station-id b-counter-1 --outlet-id {outletB} --name "B counter" --role cashier --token staff-recipe-b-counter-token-000000'), expect: 'accepted', events: [StationBound.kind] },
    { line: run(crm, IdentifyMember, `--pass ${COUNTER_PASS} --at-station staff-recipe-b-counter-token-000000 ${asManager}`), expect: { refused: 'outside your outlets' } },
    { line: run(crm, RedeemVoucher, `--identification-id ${NOBODY} --voucher-id ${NOBODY} --at-station staff-recipe-b-counter-token-000000 ${asManager}`), expect: { refused: 'outside your outlets' } },
    { line: run(crm, IdentifyMember, `--pass ${COUNTER_PASS} ${asManager}`), expect: { refused: 'outside your outlets' } },
    { line: 'outcomes --outcome refused', expect: 'rows', row: { refusal: 'outside your outlets', actor: { kind: 'staff', staffId: KM_MANAGER }, eventIds: [] } },
  ]),
});

export const isolationNoLogForManager = recipe('isolation: an outlet manager cannot read the command outcome log', {
  journey: 'staff.outlet-manager-scope',
  intent:
    "The command outcomes span every outlet, so they are the owner's (R8, 6.9): KM Test's outlet manager is not allowed to read them, the owner is. The event log, read only over HTTP, is held the same by the cloud's tests.",
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: closeDay('outletB', '22:00:00'), expect: 'accepted' },
    { line: `outcomes ${asManager}`, expect: 'not allowed' },
    { line: 'outcomes --outcome accepted', expect: 'rows', row: { outcome: 'accepted', actor: { kind: 'staff', staffId: OWNER } } },
  ]),
});

export const isolationOutletTakenAway = recipe('isolation: an outlet taken from an outlet manager is refused on their next request, with no sign-out', {
  journey: 'staff.manage-accounts',
  intent:
    "KM Test's outlet manager closes KM Test's day. The owner moves them to Outlet B (R9, 6.10). Their next command on KM Test, a reopen, is refused \"outside your outlets\" at once (R11), and KM Test's stations are no longer theirs to read; Outlet B's day is now theirs to reopen.",
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: closeDay('kmTest', '22:00:00', asManager), expect: 'accepted' },
    { line: closeDay('outletB', '22:00:00'), expect: 'accepted' },
    { line: `staff set-staff-outlets --staff-id ${KM_MANAGER} --outlet-ids {outletB} ${at('22:10:00')}`, expect: 'accepted', events: ['staff outlets set'] },
    { line: reopenDay('kmTest', '22:11:00', asManager), expect: { refused: 'outside your outlets' } },
    { line: show(org, stations, `${asManager} ${at('22:11:00')}`), expect: 'rows', row: { stationId: 'b-kiosk-1', outletId: '{outletB}' }, noRow: { stationId: 'km-kiosk-1' } },
    { line: reopenDay('outletB', '22:12:00', asManager), expect: 'accepted', events: [BusinessDayReopenOrdered.kind] },
  ]),
});

export const isolationNoOutletOfAnotherGroup = recipe('isolation: an owner cannot give an outlet manager an outlet the group does not have', {
  journey: 'staff.manage-accounts',
  intent:
    "An outlet id the group does not have (another group's, or none at all: the group cannot tell them apart, and says nothing of other groups) is refused \"unknown outlet\" when set on KM Test's outlet manager, with no event (6.14), and so is adding an account with it. The manager still runs KM Test only.",
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: `staff set-staff-outlets --staff-id ${KM_MANAGER} --outlet-ids ${ANOTHER_GROUPS_OUTLET}`, expect: { refused: 'unknown outlet' } },
    { line: `staff add-staff --staff-id ${NEW_MANAGER} --role outlet-manager --outlet-ids ${ANOTHER_GROUPS_OUTLET}`, expect: { refused: 'unknown outlet' } },
    { line: 'outcomes --kind set-staff-outlets --outcome refused', expect: 'rows', row: { refusal: 'unknown outlet', eventIds: [] } },
    { line: `staff show staff-list --staff-id ${KM_MANAGER}`, expect: 'rows', row: { staffId: KM_MANAGER, role: 'outlet-manager', outletIds: ['{kmTest}'] } },
  ]),
});

/** A whole CRM settings body, the group's defaults: what the owner may change and an outlet manager may not. */
const crmSettingsFile = {
  'crm-settings.json': JSON.stringify({ settings: { channel: DEFAULT_CRM_SETTINGS.channel, codeTtlMinutes: DEFAULT_CRM_SETTINGS.codeTtlMinutes, maxAttempts: DEFAULT_CRM_SETTINGS.maxAttempts, noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion } }),
};

export const ownerOnly = recipe("close style, the menu, CRM set-up and an outlet manager's account are an owner's or an operations manager's, an owner's account the owner's alone; an outlet manager's change is refused and records nothing", {
  journey: 'staff.owner-only',
  intent:
    "KM Test's outlet manager sets the group's close style and KM Test's own: each not allowed, since close style is the owner's and the operations manager's (B15, 6.5, D-086). Adding a menu item, changing the CRM settings, exporting members and setting KM Test's minimum weight are not allowed (R5, R8, 6.6). Nothing about any account is theirs to change, their own included (R9, 6.11): adding an account, resetting their own password, changing their role, setting their own outlets to KM Test and Outlet B, and ending their own account are not allowed, and the staff list is not theirs to read. None records an event. The operations manager then sets the group's close style and KM Test's, the menu item and the CRM settings, and moves KM Test's outlet manager to Outlet B, each accepted; adding an owner and making the owner an outlet manager are each refused `owner only` with no event, and the owner stays owner. The owner then makes every one of these changes, each accepted: the close styles, the menu item, the CRM settings, the export, the minimum weight, adding the account, the outlets, the role and the end (a reset comes only with its new password's hash, from sign-in, so the cloud's tests hold the owner's). Every other owner-only command of spec section 2 is held by the cloud's 6.6 test.",
  files: crmSettingsFile,
  steps: onClock(OPEN, [
    ...withKmManager,
    { line: run(org, SetGroupClosing, `--close-style fixed ${asManager}`), expect: 'not allowed' },
    { line: run(org, SetOutletClosing, `--outlet-id {kmTest} --close-style fixed ${asManager}`), expect: 'not allowed' },
    { line: run(menuItemList, SetMenuItem, `--name "Signature mala" ${asManager}`), expect: 'not allowed' },
    { line: run(crm, ChangeCrmSettings, `--from crm-settings.json ${asManager}`), expect: 'not allowed' },
    { line: run(crm, ExportMembers, `--member-ids ${NOBODY} --export-id ${EXPORT_ID} ${asManager}`), expect: 'not allowed' },
    { line: run(bill, SetMinimumWeight, `--outlet-id {kmTest} --grams 250 ${asManager}`), expect: 'not allowed' },
    { line: `staff add-staff --staff-id ${NEW_MANAGER} --role outlet-manager --outlet-ids {kmTest} ${asManager}`, expect: 'not allowed' },
    { line: `staff reset-staff-password --staff-id ${KM_MANAGER} ${asManager}`, expect: 'not allowed' },
    { line: `staff set-staff-role --staff-id ${KM_MANAGER} --role owner ${asManager}`, expect: 'not allowed' },
    { line: `staff set-staff-outlets --staff-id ${KM_MANAGER} --outlet-ids {kmTest},{outletB} ${asManager}`, expect: 'not allowed' },
    { line: `staff end-staff --staff-id ${KM_MANAGER} ${asManager}`, expect: 'not allowed' },
    { line: `staff show staff-list ${asManager}`, expect: 'not allowed' },
    { line: `staff show staff-list --staff-id ${KM_MANAGER}`, expect: 'rows', row: { staffId: KM_MANAGER, role: 'outlet-manager', outletIds: ['{kmTest}'], endedAt: null } },
    { line: 'outcomes --outcome accepted', expect: 'rows', noRow: { actor: { kind: 'staff', staffId: KM_MANAGER } } },
    { line: `staff add-staff --staff-id ${OPS_MANAGER} --role operations-manager`, expect: 'accepted', events: ['staff added'] },
    { line: run(org, SetGroupClosing, `--close-style fixed ${asOps}`), expect: 'accepted', events: [GroupClosingSet.kind] },
    { line: run(org, SetOutletClosing, `--outlet-id {kmTest} --close-style fixed ${asOps}`), expect: 'accepted', events: [OutletClosingSet.kind] },
    { line: run(menuItemList, SetMenuItem, `--name "Signature mala" ${asOps}`), expect: 'accepted' },
    { line: run(crm, ChangeCrmSettings, `--from crm-settings.json ${asOps}`), expect: 'accepted' },
    { line: `staff set-staff-outlets --staff-id ${KM_MANAGER} --outlet-ids {outletB} ${asOps}`, expect: 'accepted', events: ['staff outlets set'] },
    { line: `staff add-staff --staff-id ${NOBODY} --role owner ${asOps}`, expect: { refused: 'owner only' } },
    { line: `staff set-staff-role --staff-id ${OWNER} --role outlet-manager --outlet-ids {kmTest} ${asOps}`, expect: { refused: 'owner only' } },
    ...['add-staff', 'set-staff-role'].map((kind): RecipeStep => ({ line: `outcomes --kind ${kind} --outcome refused`, expect: 'rows', row: { refusal: 'owner only', actor: { kind: 'staff', staffId: OPS_MANAGER }, eventIds: [] } })),
    { line: `staff show staff-list --staff-id ${OWNER}`, expect: 'rows', row: { staffId: OWNER, role: 'owner', endedAt: null } },
    { line: run(org, SetGroupClosing, '--close-style flexible'), expect: 'accepted', events: [GroupClosingSet.kind] },
    { line: run(org, SetOutletClosing, '--outlet-id {kmTest} --close-style flexible'), expect: 'accepted', events: [OutletClosingSet.kind] },
    { line: run(menuItemList, SetMenuItem, '--name "Signature mala"'), expect: 'accepted' },
    { line: run(crm, ChangeCrmSettings, '--from crm-settings.json'), expect: 'accepted' },
    { line: run(crm, ExportMembers, `--member-ids ${NOBODY} --export-id ${EXPORT_ID}`), expect: 'accepted' },
    { line: run(bill, SetMinimumWeight, '--outlet-id {kmTest} --grams 250'), expect: 'accepted', events: [MinimumWeightSet.kind] },
    { line: `staff add-staff --staff-id ${NEW_MANAGER} --role outlet-manager --outlet-ids {kmTest}`, expect: 'accepted', events: ['staff added'] },
    { line: `staff set-staff-outlets --staff-id ${KM_MANAGER} --outlet-ids {kmTest},{outletB}`, expect: 'accepted', events: ['staff outlets set'] },
    { line: `staff set-staff-role --staff-id ${KM_MANAGER} --role owner`, expect: 'accepted', events: ['staff role set'] },
    { line: `staff end-staff --staff-id ${KM_MANAGER}`, expect: 'accepted', events: ['staff ended'] },
    { line: 'staff show staff-list', expect: 'rows', row: { staffId: NEW_MANAGER, role: 'outlet-manager', outletIds: ['{kmTest}'] } },
  ]),
});

/** The sign-in of the account the owner manages in staff.manage-accounts: `staff add` and `staff set-password` read the password on stdin, never from a flag. */
const MANAGER_EMAIL = 'outlet.manager@example.com';

export const manageAccounts = recipe('an owner adds an outlet manager, resets their password, moves them, makes them an owner and ends the account, each in the log; the last owner stays', {
  journey: 'staff.manage-accounts',
  intent:
    "The owner adds an outlet manager of KM Test with their sign-in, resets their password through sign-in (the new password's hash is written beside the reset), moves them to Outlet B, makes them an owner, then ends the account: each an event naming the owner and the account, with no email or password in it (R12, 6.12): the log names the owner as the actor of every one. The ended account shows ended. The only owner left cannot make themself an outlet manager or end their own account: \"last owner\" (R10, 6.13).",
  steps: onClock(OPEN, [
    ...twoOutlets,
    { line: `staff add --email ${MANAGER_EMAIL} --role outlet-manager --outlet-ids {kmTest} --password-stdin`, stdin: 'first password of the manager', capture: { managerId: 'staffId' } },
    { line: `staff set-password --email ${MANAGER_EMAIL} --password-stdin ${at('09:00:00')}`, stdin: 'second password of the manager' },
    { line: 'staff set-staff-outlets --staff-id {managerId} --outlet-ids {outletB}', expect: 'accepted', events: ['staff outlets set'] },
    { line: 'staff set-staff-role --staff-id {managerId} --role owner', expect: 'accepted', events: ['staff role set'] },
    { line: `staff end-staff --staff-id {managerId} ${at('10:00:00')}`, expect: 'accepted', events: ['staff ended'] },
    { line: 'staff show staff-list --staff-id {managerId}', expect: 'rows', row: { staffId: '{managerId}', role: 'owner', outletIds: [], passwordResetAt: '2026-11-12T01:00:00.000Z', endedAt: '2026-11-12T02:00:00.000Z' } },
    ...['add-staff', 'reset-staff-password', 'set-staff-outlets', 'set-staff-role', 'end-staff'].map((kind): RecipeStep => ({ line: `outcomes --kind ${kind} --outcome accepted`, expect: 'rows', row: { actor: { kind: 'staff', staffId: OWNER }, refs: { staffId: '{managerId}' } } })),
    { line: `staff set-staff-role --staff-id ${OWNER} --role outlet-manager --outlet-ids {kmTest}`, expect: { refused: 'last owner' } },
    { line: `staff end-staff --staff-id ${OWNER}`, expect: { refused: 'last owner' } },
  ]),
});

export const recipes = [ownerSeesTheGroup, isolationCloseOnlyOwnOutlet, isolationNoStationFromAnotherOutlet, isolationReadsOnlyOwnRows, isolationNoCounterAtAnotherOutlet, isolationNoLogForManager, isolationOutletTakenAway, isolationNoOutletOfAnotherGroup, ownerOnly, manageAccounts, operationsManagerRunsTheGroup, warehouseManagerScope];
