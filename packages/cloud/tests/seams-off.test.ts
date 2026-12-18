import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { mountSeamsOffRoute } from '../src/http/seams-off.ts';

describe('GET /api/seams-off', () => {
  it('lists the seams the cloud runs off, by their declared names, to anyone', async () => {
    const app = new Hono();
    mountSeamsOffRoute(app, ['online payment']);
    const answer = await app.request('/api/seams-off');
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ seams: ['online payment'] });
  });

  it('lists none when every seam runs a real adapter or its emulator', async () => {
    const app = new Hono();
    mountSeamsOffRoute(app, []);
    expect(await (await app.request('/api/seams-off')).json()).toEqual({ seams: [] });
  });
});
