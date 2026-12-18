import { cliName } from '@makan/contracts';
import { onClock, recipe, type RecipeStep } from '@makan/cli/kit';
import { MinimumWeightSet, feature as bill, minimumWeights } from '../../bill-and-receipt/domain/index.ts';
import { memberWithOpeningVoucher } from '../../crm/checks/index.ts';
import { ConsentWithdrawn, ExportMembers, feature as crm } from '../../crm/domain/index.ts';
import { BindStation, OutletClosingSet, SetBrand, SetOutlet, SetOutletClosing, feature as org, outlets } from '../../organisation/domain/index.ts';

const OPEN = '2026-12-10T08:00:00+08:00';
const OPS = '01a20000-0000-7000-8000-00000000c001';
const KM_MANAGER = '01a20000-0000-7000-8000-00000000c002';
const NOBODY = '01a20000-0000-7000-8000-00000000c0b0';
const HIRE = '01a20000-0000-7000-8000-00000000c003';
const aina = memberWithOpeningVoucher('ops-recipe-aina-pass-0000000000000000');
const EXPORT_ID = '01a20000-0000-7000-8000-00000000c0e0';
const asOps = `--as staff:${OPS}`;
const asManager = `--as staff:${KM_MANAGER}`;

type Named = { readonly name: string };
type Declared = Named & { readonly commands: Readonly<Record<string, { readonly command: { readonly kind: string }; readonly emits: readonly string[] }>> };
const run = (feature: Named, command: { readonly kind: string }, flags: string) => `${feature.name} ${cliName(command.kind)} ${flags}`.trim();
const show = (feature: Named, projection: Named, flags = '') => `${feature.name} show ${projection.name} ${flags}`.trim();
const emitting = (feature: Declared, event: { readonly kind: string }): { readonly kind: string } => {
  const found = Object.values(feature.commands).find((entry) => entry.emits.includes(event.kind));
  if (found === undefined) throw new Error(`${feature.name} has no command that emits '${event.kind}'`);
  return found.command;
};
const setMinimumWeight = (outlet: string, grams: number, who: string) => run(bill, emitting(bill, MinimumWeightSet), `--outlet-id {${outlet}} --grams ${String(grams)} ${who}`);

const group: readonly RecipeStep[] = [
  { line: run(org, SetBrand, '--name KampongMala'), expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: run(org, SetOutlet, '--brand-id {brandId} --name "KM Test" --reporting-hour 0'), expect: 'accepted', capture: { kmTest: 'events.0.payload.outletId' } },
  { line: run(org, SetOutlet, '--brand-id {brandId} --name "Outlet B" --reporting-hour 0'), expect: 'accepted', capture: { outletB: 'events.0.payload.outletId' } },
  { line: run(org, BindStation, '--station-id km-kiosk-1 --outlet-id {kmTest} --name "KM kiosk" --role unattended --token ops-recipe-km-kiosk-token-000000000'), expect: 'accepted' },
  { line: `staff add-staff --staff-id ${OPS} --role operations-manager`, expect: 'accepted', events: ['staff added'] },
  { line: `staff add-staff --staff-id ${KM_MANAGER} --role outlet-manager --outlet-ids {kmTest}`, expect: 'accepted', events: ['staff added'] },
];

/** Plan #445 step 3 (board/evidence/445/plan.md, D-086, Joel 12562): proves the journey `staff.operations-manager-scope`. The builder adds it to the `recipes` of recipes.ts and changes nothing here. */
export const operationsManagerRunsTheGroup = recipe("an operations manager sets minimum weight and close style at every outlet, manages the accounts below their own and exports members under their own name; an owner's account is refused them, and an outlet manager all of it", {
  journey: 'staff.operations-manager-scope',
  intent:
    "The owner adds an operations manager, who holds every outlet with no outlet list (D-086). B8: they set the minimum weight to 250 g at KM Test and at Outlet B and KM Test's close style, each accepted and logged under their role; KM Test's outlet manager is not allowed either at their own outlet. B9: the operations manager reads both outlets' settings and both outlets; the outlet manager reads only KM Test's. B5: the operations manager adds an outlet manager for Outlet B, reads the staff list and ends them. F3: adding an owner or an operations manager, making themselves an owner and ending their own account are each refused `owner only` with no event. F5: they withdraw Aina's consent and export her, each logged under their staff id and role; the outlet manager is not allowed the export. The owner still sets what they set.",
  files: aina.files,
  steps: onClock(OPEN, [
    ...group,
    ...aina.steps,
    { line: setMinimumWeight('kmTest', 250, asOps), expect: 'accepted', events: [MinimumWeightSet.kind] },
    { line: setMinimumWeight('outletB', 250, asOps), expect: 'accepted', events: [MinimumWeightSet.kind] },
    { line: `outcomes --kind ${cliName(emitting(bill, MinimumWeightSet).kind)} --outcome accepted`, expect: 'rows', row: { actor: { kind: 'staff', staffId: OPS, role: 'operations-manager' } } },
    { line: setMinimumWeight('kmTest', 300, asManager), expect: 'not allowed' },
    { line: run(org, SetOutletClosing, `--outlet-id {kmTest} --close-style fixed ${asOps}`), expect: 'accepted', events: [OutletClosingSet.kind] },
    { line: run(org, SetOutletClosing, `--outlet-id {kmTest} --close-style flexible ${asManager}`), expect: 'not allowed' },
    { line: show(bill, minimumWeights, asOps), expect: 'rows', row: { outletId: '{outletB}', grams: 250 } },
    { line: show(bill, minimumWeights, asManager), expect: 'rows', row: { outletId: '{kmTest}', grams: 250 }, noRow: { outletId: '{outletB}' } },
    { line: show(org, outlets, asOps), expect: 'rows', row: { outletId: '{kmTest}' } },
    { line: show(org, outlets, asOps), expect: 'rows', row: { outletId: '{outletB}' } },
    { line: `staff add-staff --staff-id ${HIRE} --role outlet-manager --outlet-ids {outletB} ${asOps}`, expect: 'accepted', events: ['staff added'] },
    { line: `staff show staff-list ${asOps}`, expect: 'rows', row: { staffId: HIRE, role: 'outlet-manager', outletIds: ['{outletB}'], endedAt: null } },
    { line: `staff add-staff --staff-id ${NOBODY} --role owner ${asOps}`, expect: { refused: 'owner only' } },
    { line: `staff add-staff --staff-id ${NOBODY} --role operations-manager ${asOps}`, expect: { refused: 'owner only' } },
    { line: `staff set-staff-role --staff-id ${OPS} --role owner ${asOps}`, expect: { refused: 'owner only' } },
    { line: `staff end-staff --staff-id ${OPS} ${asOps}`, expect: { refused: 'owner only' } },
    { line: `staff show staff-list ${asOps}`, expect: 'rows', row: { staffId: OPS, role: 'operations-manager', endedAt: null }, noRow: { staffId: NOBODY } },
    { line: `staff end-staff --staff-id ${HIRE} ${asOps}`, expect: 'accepted', events: ['staff ended'] },
    { line: `staff add-staff --staff-id ${NOBODY} --role outlet-manager --outlet-ids {kmTest} ${asManager}`, expect: 'not allowed' },
    { line: `staff show staff-list ${asManager}`, expect: 'not allowed' },
    { line: 'outcomes --kind add-staff --outcome refused', expect: 'rows', row: { refusal: 'owner only', actor: { kind: 'staff', staffId: OPS, role: 'operations-manager' }, eventIds: [] } },
    { line: run(crm, emitting(crm, ConsentWithdrawn), `--member-id {memberId} --channel whatsapp ${asOps}`), expect: 'accepted', events: [ConsentWithdrawn.kind] },
    { line: run(crm, ExportMembers, `--member-ids {memberId} --export-id ${EXPORT_ID} ${asOps}`), expect: 'accepted' },
    { line: `outcomes --kind ${cliName(ExportMembers.kind)} --outcome accepted`, expect: 'rows', row: { actor: { kind: 'staff', staffId: OPS, role: 'operations-manager' } } },
    { line: run(crm, ExportMembers, `--member-ids {memberId} --export-id ${EXPORT_ID} ${asManager}`), expect: 'not allowed' },
    { line: `outcomes ${asOps}`, expect: 'not allowed' },
    { line: setMinimumWeight('kmTest', 300, ''), expect: 'accepted', events: [MinimumWeightSet.kind] },
  ]),
});
