import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from 'vitest';

test('the station browser runner resolves the Playwright release approved for the isolated browser service', () => {
  const resolveFromRunner = createRequire(import.meta.url);
  const testManifest = resolveFromRunner.resolve('@playwright/test/package.json');
  const clientManifest = createRequire(testManifest).resolve('playwright/package.json');
  const coreManifest = createRequire(clientManifest).resolve('playwright-core/package.json');

  // D-014 pins this release for the service's Playwright 1.64 protocol.
  const approvedVersion = '1.64.1';
  for (const manifest of [testManifest, clientManifest, coreManifest]) {
    const { name, version } = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string; version: string };
    expect.soft(version, name).toBe(approvedVersion);
  }
});
