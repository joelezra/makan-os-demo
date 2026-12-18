import { fileURLToPath } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import { STAFF_COOKIE } from '../../cloud/src/auth/actor.ts';
import { bootDemoCloud } from './boot.ts';

/** build.ts runs this same bundle once to write the seeded snapshot (the projections' fingerprints are of the bundled code, so a snapshot made from the sources would be rebuilt on every start). */
export { snapshotDemoCloud } from './boot.ts';
const snapshotting = process.env['MAKAN_DEMO_SNAPSHOT'] === '1';

const started = performance.now();
const booted = snapshotting
  ? new Promise<never>(() => undefined)
  : bootDemoCloud(fileURLToPath(new URL('./static', import.meta.url)), fileURLToPath(new URL('.', import.meta.url)));
const listener = booted.then(({ cloud, heldToken }) => {
  console.log(`demo booted in ${String(Math.round(performance.now() - started))} ms`);
  cloud.dispatcher.start(2000);
  const cookieValue = new RegExp(`^${STAFF_COOKIE}=[^;]*`);
  return getRequestListener(async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (request.method === 'POST' && path === '/api/auth/sign-out') {
      return new Response(JSON.stringify({ signedOut: true }), { headers: { 'content-type': 'application/json', 'set-cookie': `${STAFF_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure` } });
    }
    const response = await cloud.app.fetch(request);
    if (request.method !== 'POST' || path !== '/api/auth/sign-in' || !response.ok) return response;
    const headers = new Headers(response.headers);
    const set = headers.get('set-cookie');
    if (set !== null) headers.set('set-cookie', set.replace(cookieValue, `${STAFF_COOKIE}=${heldToken}`));
    return new Response(response.body, { status: response.status, headers });
  });
});

export default async function handler(request: Parameters<Awaited<typeof listener>>[0], response: Parameters<Awaited<typeof listener>>[1]): Promise<void> {
  try {
    await (await listener)(request, response);
  } catch (error) {
    const text = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
    console.error('demo boot failed', text);
    response.statusCode = 500;
    response.setHeader('content-type', 'text/plain');
    response.end(`demo boot failed\n${text}`);
  }
}

process.on('unhandledRejection', (reason) => console.error('unhandled rejection', reason));
process.on('uncaughtException', (error) => console.error('uncaught exception', error));
