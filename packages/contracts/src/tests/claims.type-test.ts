// Load-bearing type claims of the kit (RATIONALE.md, "Verification"), on a
// fixture feature declared here: a manifest matches its folder, a decider is
// held to its manifest, record writes and loaded state are typed, the log
// holds no personal field, a group-scoped kind carries no outlet. Every
// `@ts-expect-error` must be used: tsc fails with TS2578 ("Unused
// '@ts-expect-error' directive") if the line under it compiles, so a claim
// that stops holding breaks the build. The id after it is the rule's row in
// tools/boundaries/rules.ts. (A feature's own claims, like crm's "no phone on
// a join body", sit in its domain tests.)
import { z } from 'zod';
import {
  GROUP_KIND,
  GROUP_ROW,
  Phone,
  RecordId,
  accept,
  declareFeature,
  deciderFor,
  defineCommand,
  defineEvent,
  defineFeature,
  defineProjection,
  defineRecord,
  personal,
  record,
  refuse,
  write,
  type OutletId,
} from '../index.ts';

declare const id: RecordId;
declare const outlet: OutletId;
declare const phone: Phone;

const Tag = z.string().brand<'Tag'>();
const visitRecord = defineRecord({
  name: 'visit',
  intent: 'x',
  schema: z.object({ phone: Phone, codeHash: z.string().brand<'CodeHash'>().nullable() }),
  identity: ['phone'],
  retention: { kind: 'expires', hoursAfterLastWrite: 24 },
});
const guestRecord = defineRecord({ name: 'guest', intent: 'x', schema: z.object({ phone: Phone }), identity: ['phone'], retention: { kind: 'until erased', keepIdentityKeyOnErasure: true } });
type GuestbookRecord = typeof visitRecord | typeof guestRecord;

const AdmitGuest = defineCommand({ kind: 'admit guest', intent: 'x', actorKinds: ['staff'], schema: z.object({ visitId: RecordId }) });
const StrikeGuest = defineCommand({ kind: 'strike guest', intent: 'x', actorKinds: ['staff'], schema: z.object({ guestId: RecordId }) });
const GuestAdmitted = defineEvent({ kind: 'guest admitted', version: 1, intent: 'x', payload: z.object({ guestId: RecordId, tag: Tag }), traits: GROUP_KIND });
const GuestStruck = defineEvent({ kind: 'guest struck', version: 1, intent: 'x', payload: z.object({ guestId: RecordId }), traits: GROUP_KIND });
const commands = [AdmitGuest, StrikeGuest] as const;
const events = [GuestAdmitted, GuestStruck] as const;

const base = { name: 'guestbook', pillar: 'none', intent: 'x' } as const;
const declare = declareFeature(commands, events);
export const declared = declare({
  ...base,
  commands: {
    'admit guest': { command: AdmitGuest, emits: ['guest admitted'], refuses: ['unknown visit'] },
    'strike guest': { command: StrikeGuest, emits: ['guest struck'], refuses: ['not a guest'] },
  },
  events: { 'guest admitted': GuestAdmitted, 'guest struck': GuestStruck },
});

// --- positive control: the claims are about a manifest that compiles ----------

const { on, define } = deciderFor<typeof declared, GuestbookRecord>();
export const manifest = defineFeature(declared, {
  decider: define({
    'admit guest': on('admit guest', {
      load: (command) => ({ visit: record(visitRecord, command.body.visitId) }),
      decide: (state) => (state.visit ? accept([GuestAdmitted.emit({ guestId: id, tag: Tag.parse('poster-a') }, {})], [write(guestRecord, id, { phone: state.visit.phone })]) : refuse('unknown visit')),
    }),
    'strike guest': on('strike guest', { load: () => ({}), decide: (_state, command) => accept([GuestStruck.emit({ guestId: command.body.guestId }, {})]) }),
  }),
  records: [visitRecord, guestRecord],
  projections: [],
  processes: [],
  seams: [],
  consumes: [],
});

// --- (a) a manifest missing a command or event kind fails ------------------

const { 'admit guest': _admit, ...commandsWithoutAdmit } = declared.commands;
// @ts-expect-error T04 (a) the declaration omits the command kind 'admit guest'
export const missingCommand = declare({ ...base, commands: commandsWithoutAdmit, events: declared.events });

const { 'guest struck': _struck, ...eventsWithoutStruck } = declared.events;
// @ts-expect-error T04 (a) the declaration omits the event kind 'guest struck'
export const missingEvent = declare({ ...base, commands: declared.commands, events: eventsWithoutStruck });

// --- (b) a stray kind fails ------------------------------------------------

export const strayCommand = declare({
  ...base,
  // @ts-expect-error T04 (b) 'delete guest' is not a command kind the folder defines
  commands: { ...declared.commands, 'delete guest': { command: StrikeGuest, emits: [], refuses: [] } },
  events: declared.events,
});

export const strayEvent = declare({
  ...base,
  commands: declared.commands,
  // @ts-expect-error T04 (b) 'guest deleted' is not an event kind the folder defines
  events: { ...declared.events, 'guest deleted': GuestStruck },
});

export const strayEmit = declare({
  ...base,
  commands: {
    ...declared.commands,
    // @ts-expect-error T04 (b) `emits` names an event kind the folder does not define
    'strike guest': { command: StrikeGuest, emits: ['guest deleted'], refuses: [] },
  },
  events: declared.events,
});

// --- (c) a decider handler returning an undeclared emit fails ---------------
// (d) an undeclared refusal fails

export const undeclaredEmit = on('strike guest', {
  load: () => ({}),
  // @ts-expect-error T04 (c) 'strike guest' does not declare `guest admitted` (tsc reports it on the handler's `decide`)
  decide(_state, command) {
    return accept([GuestAdmitted.emit({ guestId: command.body.guestId, tag: Tag.parse('x') }, {})]);
  },
});

export const undeclaredRefusal = on('strike guest', {
  load: () => ({}),
  // @ts-expect-error T04 (d) 'strike guest' does not declare the refusal 'unknown visit'
  decide() {
    return refuse('unknown visit');
  },
});

export const recordWriteChecked = on('admit guest', {
  load: () => ({}),
  decide() {
    // @ts-expect-error T04 (extra) a record write's `set` is checked against its own record: a guest has no code hash
    return accept([], [write(guestRecord, id, { codeHash: 'x' })]);
  },
});

// The loaded state is typed from `load`, not `any`: the visit's phone is a
// Phone (Personal by construction), and a field the record does not have does not compile.
export const stateIsTyped = on('admit guest', {
  load: (command) => ({ visit: record(visitRecord, command.body.visitId) }),
  decide(state) {
    const held: Phone | undefined = state.visit?.phone;
    // @ts-expect-error T04 (extra) the visit record has no field 'name'
    const missing = state.visit?.name;
    void held;
    void missing;
    return refuse('unknown visit');
  },
});

// --- (e) a Personal field in an event payload or a projection row fails -----

export const personalInPayload = defineEvent({
  kind: 'phone captured',
  version: 1,
  intent: 'x',
  // @ts-expect-error T05 (e) an event payload with a personal field
  payload: z.object({ visitId: RecordId, phone: personal(Phone) }),
  traits: GROUP_KIND,
});

export const personalNestedInPayload = defineEvent({
  kind: 'contact captured',
  version: 1,
  intent: 'x',
  // @ts-expect-error T05 (e) nested and optional: still a personal field in an event payload
  payload: z.object({ contact: z.object({ names: z.array(personal(z.string())).optional() }) }),
  traits: GROUP_KIND,
});

export const rawPhoneInPayload = defineEvent({
  kind: 'number noted',
  version: 1,
  intent: 'x',
  // @ts-expect-error T05 (e) a Phone is personal by construction: no personal() call to forget
  payload: z.object({ visitId: RecordId, phone: Phone }),
  traits: GROUP_KIND,
});

export const anyInRow = defineProjection({
  name: 'anything',
  intent: 'x',
  consumes: [GuestAdmitted],
  // @ts-expect-error T05 (e) a z.any() field could hold a personal value
  row: z.object({ guestId: z.string(), note: z.any() }),
  keyOf: (event) => event.payload.guestId,
  apply: (_row, event) => ({ guestId: event.payload.guestId, note: null }),
});

export const personalInRow = defineProjection({
  name: 'phones',
  intent: 'x',
  consumes: [GuestAdmitted],
  // @ts-expect-error T05 (e) a projection row with a personal field
  row: z.object({ guestId: z.string(), phone: personal(Phone) }),
  keyOf: () => GROUP_ROW,
  apply: () => ({ guestId: id, phone }),
});

// Control: the same shapes without the marker compile, branded ids included.
export const plainPayload = defineEvent({
  kind: 'plain',
  version: 1,
  intent: 'x',
  payload: z.object({ visitId: RecordId, channel: z.enum(['sms']), tags: z.array(z.literal('vip')) }),
  traits: GROUP_KIND,
});

// --- (f) an outletId on a group-scoped kind fails ---------------------------

const admitted = { guestId: id, tag: Tag.parse('poster-a') };
export const groupScoped = GuestAdmitted.emit(admitted, {});
// @ts-expect-error T06 (f) `guest admitted` is group-scoped: no outlet id
export const withOutlet = GuestAdmitted.emit(admitted, { outletId: outlet });
// @ts-expect-error T06 (f) and no business day either
export const withBusinessDay = GuestAdmitted.emit(admitted, { businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } });
