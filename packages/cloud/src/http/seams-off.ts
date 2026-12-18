import type { Hono } from 'hono';

/**
 * GET /api/seams-off: the seams this cloud runs `off` (`ONLINE_PAYMENT=off`),
 * by their declared names, such as `online payment`. The same for every group
 * and naming no person, so anyone reads it: the ordering site reads it to say
 * online payment isn't open before a diner taps Pay.
 */
export function mountSeamsOffRoute(app: Hono, seams: readonly string[]): void {
  app.get('/api/seams-off', (c) => c.json({ seams }));
}
