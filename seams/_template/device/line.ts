import type { TemplateAdapter } from '../port/index.ts';

/** The hardware as the device adapter reaches it (packages/hardware-android, or a fake in the tests): bytes in, the device's own answer out. */
export interface TemplateLine {
  write(text: string): Promise<'ok' | 'busy'>;
  connected(): boolean;
}

/**
 * The device adapter over its line: the port's words from the device's. It
 * keeps the keys it carried out, so a station that retries after a crash in
 * the same run does nothing twice.
 */
export function templateOn(line: TemplateLine): TemplateAdapter {
  const done = new Set<string>();
  return {
    async send(request, idempotencyKey) {
      if (!line.connected()) return 'offline';
      if (done.has(idempotencyKey)) return 'done';
      if ((await line.write(request.text)) === 'busy') return 'busy';
      done.add(idempotencyKey);
      return 'done';
    },
    probe: () => Promise.resolve(line.connected() ? 'connected' : 'disconnected'),
  };
}
