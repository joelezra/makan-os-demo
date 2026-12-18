import { expect, test, type APIRequestContext } from '@playwright/test';
import { E2E } from './fixture.ts';

/**
 * A shared link's preview, as WhatsApp draws it: the bot reads the page's
 * <head> as the cloud serves it, before any script runs. The member's sign-up
 * link and the staff's sign-in both carry Kampong Mala's name, a description,
 * and its square logo (from its public media slot) as the picture and the
 * tab's icon; never the old placeholder name. Static while Kampong Mala is
 * the one group (KM-only scope).
 */
const NAME = 'Kampong Mala';

async function headOf(request: APIRequestContext, path: string): Promise<string> {
  const page = await request.get(path, { headers: { accept: 'text/html' } });
  expect(page.status()).toBe(200);
  const html = await page.text();
  return html.slice(0, html.indexOf('</head>'));
}

const meta = (head: string, key: string): string | undefined =>
  new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(head)?.[1];

for (const [label, path] of [
  ['the sign-up link', `/join/${E2E.groupId}`],
  ['the staff sign-in', '/'],
] as const) {
  test(`${label} previews as Kampong Mala, with its logo`, async ({ request }) => {
    const head = await headOf(request, path);
    expect(/<title>([^<]*)<\/title>/.exec(head)?.[1]).toBe(NAME);
    expect(meta(head, 'og:site_name')).toBe(NAME);
    expect(meta(head, 'og:title')).toBe(NAME);
    expect(meta(head, 'og:description')).toContain(NAME);
    expect(meta(head, 'og:type')).toBe('website');
    expect(meta(head, 'twitter:card')).toBe('summary');
    expect(head).not.toContain('NGJ');

    // The picture is the client's square logo in its public media slot, never art kept in this repo.
    const image = meta(head, 'og:image') ?? '';
    expect(new URL(image).protocol).toBe('https:');
    expect(new URL(image).pathname).toMatch(/\/media\/brand-logo\/[0-9a-f-]+\.png$/);
    expect(/<link rel="icon" type="image\/png" href="([^"]+)"/.exec(head)?.[1]).toBe(image);
    expect(/<link rel="apple-touch-icon" href="([^"]+)"/.exec(head)?.[1]).toBe(image);
  });
}
