import { createServer } from 'node:net';

/** A port nothing listens on right now, on every interface, as the OS hands out port 0. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
      .once('error', reject)
      .listen(0, () => {
        const address = probe.address();
        probe.close(() => {
          if (address === null || typeof address === 'string') reject(new Error('no free port'));
          else resolve(address.port);
        });
      });
  });
}
