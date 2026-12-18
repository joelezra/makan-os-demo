import { fileURLToPath } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import { bootDemoCloud } from './boot.ts';

const cloud = bootDemoCloud(fileURLToPath(new URL('./static', import.meta.url)));
const listener = cloud.then((ready) => {
  ready.dispatcher.start(2000);
  return getRequestListener(ready.app.fetch);
});

export default async function handler(request: Parameters<Awaited<typeof listener>>[0], response: Parameters<Awaited<typeof listener>>[1]): Promise<void> {
  await (await listener)(request, response);
}
