import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../../organisation/domain/values.ts';

const OUTLET = '0192a1b2-0000-7000-8000-0000000de301';
const KIOSK = 'kiosk-a1b2c3d4e5';

const attempt = (fields: { attemptId: string; state: string; void: string; buzzer: number; startedAt: string; terminalInvoice: string | null; approvedGross: number | null; answerRefused: object | null }) => ({ draftId: `draft-${fields.attemptId}`, outletId: OUTLET, stationId: KIOSK, rail: 'card', bill: { due: 1250 }, echoTag: 'E1', railTimeoutMs: 120_000, parked: null, payer: null, declined: null, abandonedAt: null, voidWhy: null, failedPaymentLimit: 3, orderEndedAt: null, terminalCheck: null, ...fields });

const rows = (feature: string, shown: readonly object[]) => ({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature, op: 'show', result: { outcome: 'rows', rows: shown }, warnings: [] } });

const SIZES = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const;

async function home(page: Page, attempts: readonly object[]): Promise<void> {
  await page.unrouteAll();
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) => route.fulfill(rows('bill-and-receipt', attempts)));
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.stations}*`, (route) => route.fulfill(rows(ORGANISATION.feature, [{ stationId: KIOSK, outletId: OUTLET, name: 'Kiosk 1', role: 'unattended', tokenHash: 'c'.repeat(64), boundAt: '2026-11-20T09:00:00+08:00' }])));
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test('Home in look J, on a desk and on a phone, with lines that need the manager and with none', async ({ page }) => {
  const out = join(test.info().project.outputDir, 'shots', 'kit-j-home');
  const view = async (size: string, step: string) => {
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(out, `${size}-${step}.png`) });
  };
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const waiting = [
    attempt({ attemptId: 'a-void', state: 'confirmed', void: 'sent', buzzer: 12, startedAt: '2026-11-20T11:00:00+08:00', terminalInvoice: '000731', approvedGross: 2390, answerRefused: null }),
    attempt({ attemptId: 'a-refused', state: 'in flight', void: 'none', buzzer: 27, startedAt: '2026-11-20T12:30:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: { refused: { refusal: 'draft closed' }, at: '2026-11-20T12:31:00+08:00' } }),
  ];
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await home(page, waiting);
    await expect(page.getByRole('list', { name: 'Needs attention' }).getByRole('listitem').first()).toBeVisible();
    await view(size.name, '0-lines');
    await home(page, []);
    await expect(page.getByText('Nothing needs you right now.')).toBeVisible();
    await view(size.name, '1-nothing');
  }
});
