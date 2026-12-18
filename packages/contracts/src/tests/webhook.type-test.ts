import { z } from 'zod';
import { GroupId, defineCommand, defineSeam, defineWebhook, type AnyWebhook } from '../index.ts';

const Bell = defineSeam<{ heard(rawBody: string): 'rung' | null }>()('bell', ['rung']);
const RecordRing = defineCommand({ kind: 'record ring', intent: 'x', actorKinds: ['system'], schema: z.object({ rings: z.number() }) });
const OtherCommand = defineCommand({ kind: 'other thing', intent: 'x', actorKinds: ['system'], schema: z.object({}) });
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');

/** A webhook (kit/webhook.ts) issues only the command kinds it lists in `issues`, each with that kind's body and a key, and reads its seam's adapter as the port types it. */
export const listed = defineWebhook({
  name: 'bell',
  intent: 'x',
  seam: Bell,
  issues: [RecordRing],
  hear: (request, { adapter }) =>
    Promise.resolve(adapter.heard(request.rawBody) === null ? { heard: 'refused' } : { heard: 'heard', groupId, commands: [{ kind: 'record ring', body: { rings: 1 }, key: request.rawBody }] }),
});

export const widened: AnyWebhook = listed;

export const unlisted = defineWebhook({
  name: 'bell',
  intent: 'x',
  seam: Bell,
  issues: [RecordRing],
  // @ts-expect-error a webhook issues only a kind it lists in `issues`
  hear: () => Promise.resolve({ heard: 'heard', groupId, commands: [{ kind: OtherCommand.kind, body: {}, key: 'k' }] }),
});

export const wrongBody = defineWebhook({
  name: 'bell',
  intent: 'x',
  seam: Bell,
  issues: [RecordRing],
  // @ts-expect-error the body is the issued kind's schema
  hear: () => Promise.resolve({ heard: 'heard', groupId, commands: [{ kind: RecordRing.kind, body: { rings: 'one' }, key: 'k' }] }),
});

export const keyless = defineWebhook({
  name: 'bell',
  intent: 'x',
  seam: Bell,
  issues: [RecordRing],
  // @ts-expect-error each command carries the key its id is derived from
  hear: () => Promise.resolve({ heard: 'heard', groupId, commands: [{ kind: RecordRing.kind, body: { rings: 1 } }] }),
});

export const nothingWithoutWhy = defineWebhook({
  name: 'bell',
  intent: 'x',
  seam: Bell,
  issues: [RecordRing],
  // @ts-expect-error nothing to do says why, for the route's log line
  hear: () => Promise.resolve({ heard: 'nothing to do' }),
});

export const adapterTyped = defineWebhook({
  name: 'bell',
  intent: 'x',
  seam: Bell,
  issues: [RecordRing],
  hear: (_request, { adapter }) => {
    // @ts-expect-error the adapter is the seam's port, which has no `ring`
    const wrong: { ring(): void } = adapter;
    return Promise.resolve({ heard: 'nothing to do', why: typeof wrong });
  },
});
