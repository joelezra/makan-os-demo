import { z } from 'zod';
import { BearerCodeKey, GROUP_KIND, KeyedSecret, MintedKeys, RecordId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, recordIdOf, refuse, row } from '@makan/contracts';
import { guestbook, till } from './fixture-feature.ts';

/**
 * Fixture: a cloakroom whose tickets carry bearer codes (kit/bearer-code.ts),
 * so the cloud's minting, sealing and index are tested on a feature the shell
 * does not name. Staff print a batch of tickets, coded or plain; a ticket is
 * held by scanning its printed text, `CLK-` and the code.
 */
export const TICKET_PREFIX = 'CLK-';

const TicketRef = z.object({ batchId: RecordId, serial: z.number().int().min(1) });

const PrintTickets = defineCommand({
  kind: 'print tickets',
  intent: 'Make a batch of tickets, each with a code only the cloud draws, or plain ones with none.',
  actorKinds: ['staff'],
  schema: z.object({ count: z.number().int().min(1).max(5000), coded: z.boolean().default(true), minted: MintedKeys.optional() }),
});
const LeaveCoat = defineCommand({
  kind: 'leave coat',
  intent: 'Leave a coat behind a four-digit PIN, which the cloud keys before the decider sees it.',
  actorKinds: ['staff'],
  schema: z.object({ pin: z.string().regex(/^\d{4}$/).brand<'CoatPin'>().optional(), pinKey: KeyedSecret.optional() }),
});
const HoldTicket = defineCommand({
  kind: 'hold ticket',
  intent: 'Hold the ticket a scanned code names.',
  actorKinds: ['staff'],
  schema: z.object({ ticket: TicketRef.nullable().optional() }),
});

export const TicketsPrinted = defineEvent({
  kind: 'tickets printed',
  version: 1,
  intent: 'A batch of tickets: per ticket its serial and the keyed hash of its code, never the code.',
  payload: z.object({ batchId: RecordId, count: z.number().int(), keyId: z.number().int().nullable(), tickets: z.array(z.object({ serial: z.number().int(), codeKey: BearerCodeKey })) }),
  traits: GROUP_KIND,
});
const CoatLeft = defineEvent({
  kind: 'coat left',
  version: 1,
  intent: 'A coat was left: the keyed PIN the decider got, or null when none came.',
  payload: z.object({ pinKey: KeyedSecret.nullable() }),
  traits: GROUP_KIND,
});
const TicketHeld = defineEvent({ kind: 'ticket held', version: 1, intent: 'A ticket was held.', payload: TicketRef, traits: GROUP_KIND });

export const batches = defineProjection({
  name: 'ticket-batches',
  intent: 'Per batch: how many tickets and which serials are held.',
  consumes: [TicketsPrinted, TicketHeld],
  row: z.object({ batchId: RecordId, count: z.number().int(), held: z.array(z.number().int()) }),
  query: z.object({ batchId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.batchId,
  apply: (current, event) => {
    if (event.kind === 'tickets printed') return { batchId: event.payload.batchId, count: event.payload.count, held: [] };
    if (current === undefined) throw new Error('ticket-batches: a ticket of a batch never printed');
    return { ...current, held: [...current.held, event.payload.serial] };
  },
});

const declared = declareFeature([PrintTickets, HoldTicket, LeaveCoat] as const, [TicketsPrinted, TicketHeld, CoatLeft] as const)({
  name: 'cloakroom',
  pillar: 'none',
  intent: 'Fixture: tickets with bearer codes.',
  commands: {
    'print tickets': { command: PrintTickets, emits: ['tickets printed'], refuses: ['codes not made'] },
    'hold ticket': { command: HoldTicket, emits: ['ticket held'], refuses: ['unknown code', 'already held'] },
    'leave coat': { command: LeaveCoat, emits: ['coat left'], refuses: [] },
  },
  events: { 'tickets printed': TicketsPrinted, 'ticket held': TicketHeld, 'coat left': CoatLeft },
});

const decider = deciderFor<typeof declared>();

export const cloakroom = defineFeature(declared, {
  decider: decider.define({
    'print tickets': decider.on('print tickets', {
      load: () => ({}),
      decide(_state, command) {
        const { count, coded, minted } = command.body;
        const batchId = recordIdOf(command.commandId);
        if (!coded) return accept([TicketsPrinted.emit({ batchId, count, keyId: null, tickets: [] }, {})]);
        if (minted?.keys.length !== count) return refuse('codes not made');
        return accept([TicketsPrinted.emit({ batchId, count, keyId: minted.keyId, tickets: minted.keys.map((codeKey, at) => ({ serial: at + 1, codeKey })) }, {})]);
      },
    }),
    'hold ticket': decider.on('hold ticket', {
      load: (command) => ({ batch: row(batches, command.body.ticket?.batchId ?? '') }),
      decide(state, command) {
        const { ticket } = command.body;
        if (ticket === undefined || ticket === null || state.batch === undefined) return refuse('unknown code');
        if (state.batch.held.includes(ticket.serial)) return refuse('already held');
        return accept([TicketHeld.emit(ticket, {})]);
      },
    }),
    'leave coat': decider.on('leave coat', {
      load: () => ({}),
      decide: (_state, command) => accept([CoatLeft.emit({ pinKey: command.body.pinKey ?? null }, {})]),
    }),
  }),
  records: [],
  projections: [batches],
  processes: [],
  seams: [],
  bearerCodes: {
    mint: [{ command: PrintTickets, countOf: (body) => ((body as { coded: boolean; count: number }).coded ? (body as { count: number }).count : 0), into: 'minted' }],
    resolve: [{ command: HoldTicket, from: 'code', into: 'ticket', prefix: TICKET_PREFIX }],
    index: [
      {
        event: TicketsPrinted,
        entriesOf: (payload) => {
          const { batchId, keyId, tickets } = payload as z.infer<typeof TicketsPrinted.payload>;
          return keyId === null ? [] : tickets.map((ticket) => ({ keyId, codeKey: ticket.codeKey, ref: { batchId, serial: ticket.serial } }));
        },
      },
    ],
  },
  keyedSecrets: [{ command: LeaveCoat, from: 'pin', into: 'pinKey', purpose: 'coat pin' }],
  consumes: [],
});

export const withCloakroom = buildRegistry([guestbook, cloakroom, till]);
