// Type claims of the manifest. Every `@ts-expect-error` must be used, or tsc
// fails with TS2578. The id after it names the rule.
import { z } from 'zod';
import { declareFeature, defineCommand } from '../index.ts';

const Open = defineCommand({ kind: 'open', intent: 'x', actorKinds: ['customer', 'staff'], schema: z.object({}) });
const Close = defineCommand({ kind: 'close', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
const Peek = defineCommand({ kind: 'peek', intent: 'x', actorKinds: ['member'], schema: z.object({}) });
const limit = { max: 1, windowMs: 1_000 };

export const declared = declareFeature([Open, Close] as const, [] as const)({
  name: 'door',
  pillar: 'none',
  intent: 'x',
  commands: { open: { command: Open, emits: [], refuses: [], publicLimit: limit }, close: { command: Close, emits: [], refuses: [] } },
  events: {},
});

export const customerWithoutLimit = declareFeature([Open] as const, [] as const)({
  name: 'door',
  pillar: 'none',
  intent: 'x',
  // @ts-expect-error T03 - a command a customer may issue declares its publicLimit
  commands: { open: { command: Open, emits: [], refuses: [] } },
  events: {},
});

export const staffWithLimit = declareFeature([Close] as const, [] as const)({
  name: 'door',
  pillar: 'none',
  intent: 'x',
  // @ts-expect-error T03 - a staff-only command has no public limit
  commands: { close: { command: Close, emits: [], refuses: [], publicLimit: limit } },
  events: {},
});

export const staffImport = defineCommand({ kind: 'import', intent: 'x', actorKinds: ['staff', 'supervised', 'system'], maxBodyBytes: 1024 * 1024, schema: z.object({}) });

// @ts-expect-error a command a customer may issue declares no maxBodyBytes: its body stays within the cloud's 64 KB
export const customerImport = defineCommand({ kind: 'import', intent: 'x', actorKinds: ['staff', 'customer'], maxBodyBytes: 1024 * 1024, schema: z.object({}) });

// @ts-expect-error a command a member may issue declares no maxBodyBytes: a member pass comes from public sign-up
export const memberImport = defineCommand({ kind: 'import', intent: 'x', actorKinds: ['staff', 'member'], maxBodyBytes: 1024 * 1024, schema: z.object({}) });

// @ts-expect-error a command a device may issue declares no maxBodyBytes: a station login sits on a public kiosk
export const deviceImport = defineCommand({ kind: 'import', intent: 'x', actorKinds: ['device'], maxBodyBytes: 1024 * 1024, schema: z.object({}) });

/** T03: a member's command may declare a limit (anyone can hold a pass), or none. */
export const memberWithLimit = declareFeature([Peek] as const, [] as const)({
  name: 'door',
  pillar: 'none',
  intent: 'x',
  commands: { peek: { command: Peek, emits: [], refuses: [], publicLimit: limit } },
  events: {},
});
