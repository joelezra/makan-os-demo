import { join } from 'node:path';
import { adb, openInChrome, screenshot, sleep } from './android.ts';
import { type Control, type Page, onScreen, openPage } from './page.ts';
import { pageOrigin } from './screen.ts';

export interface Login {
  readonly email: string;
  readonly password: string;
}

const STEP_TIMEOUT_MS = 30_000;

/**
 * The scripted walk, driven by `adb shell input` as a finger and a keyboard
 * would: the outlet manager signs in to the command center in the station's Chrome,
 * lands on their page, and signs out (the dev banner's P01 journey, on the
 * tablet). Each step waits for what a person would see, then screenshots it
 * to `<out>/NN-<step>.png`. A step that never sees it fails the walk, with the
 * screen at that moment saved as `<out>/failed.png`.
 */
export async function walk({ origin, staff, out }: { readonly origin: string; readonly staff: Login; readonly out: string }): Promise<void> {
  let step = 0;
  const shot = async (name: string) => {
    // What the page holds is not yet what the screen shows: give Chrome a frame or two.
    await sleep(750);
    step += 1;
    const file = screenshot(join(out, `${String(step).padStart(2, '0')}-${name}.png`));
    console.log(`ok ${String(step)} ${name}  ${file}`);
  };
  openInChrome(`${origin}/sign-in`);
  const page = await openPage(origin);
  try {
    await waitFor(page, 'Sign in');
    await shot('sign-in-page');

    await typeInto(page, 'Email', staff.email);
    await typeInto(page, 'Password', staff.password);
    await shot('credentials-typed');

    tap(await waitFor(page, 'Sign in'));
    const account = await waitFor(page, `Account: ${staff.email}`);
    if (new URL(await page.url()).pathname === '/sign-in') throw new Error('signed in but still on /sign-in');
    await shot('signed-in');

    tap(account);
    await sleep(300);
    await shot('account-menu');
    tap(await waitFor(page, 'Sign out'));
    await waitFor(page, 'Sign in');
    if (new URL(await page.url()).pathname !== '/sign-in') throw new Error('signed out but not back on /sign-in');
    await shot('signed-out');
  } catch (error) {
    screenshot(join(out, 'failed.png'));
    throw error;
  } finally {
    page.close();
  }
  console.log(`Walk passed: ${String(step)} steps, screenshots in ${out}`);
}

async function waitFor(page: Page, name: string): Promise<Control> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  for (;;) {
    const found = await page.find(name);
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`never saw "${name}" on the station's screen`);
    await sleep(250);
  }
}

async function typeInto(page: Page, field: string, text: string): Promise<void> {
  tap(await waitFor(page, field));
  await sleep(300);
  // `input text` reads %s as a space; the rest goes through the device's shell, so single-quote it.
  adb('shell', `input text '${text.replace(/ /g, '%s').replace(/'/g, `'\\''`)}'`);
}

function tap(control: Control): void {
  const { x, y } = onScreen(control, pageOrigin(adb('exec-out', 'uiautomator', 'dump', '/dev/tty')));
  adb('shell', 'input', 'tap', String(x), String(y));
}
