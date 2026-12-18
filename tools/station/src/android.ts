import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * The Android side of the station: the SDK Homebrew installs, one AVD (a 10-inch
 * landscape tablet, 1280x800, the size docs/spec names when it names no device),
 * and the emulator on a fixed console port so its adb serial is known before it boots.
 */
export const SDK = process.env['ANDROID_HOME'] ?? '/opt/homebrew/share/android-commandlinetools';
const AVD = 'makan-station';
const IMAGE = 'system-images;android-35;google_apis;arm64-v8a';
const DEVICE = '10.1in WXGA (Tablet)';
/** The emulator's console port; adb talks to it on the next one. Both must be free for `up`. */
export const CONSOLE_PORT = 5580;
export const SERIAL = `emulator-${String(CONSOLE_PORT)}`;
const CHROME = 'com.android.chrome';
/** Chrome reads its flags from here when it is the debug app: no first-run screens on a fresh profile. */
const CHROME_FLAGS = '_ --disable-fre --no-default-browser-check --no-first-run --enable-automation';

const tool = (...path: string[]) => join(SDK, ...path);

export function adb(...args: string[]): string {
  return execFileSync(tool('platform-tools', 'adb'), ['-s', SERIAL, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function adbBytes(...args: string[]): Buffer {
  return execFileSync(tool('platform-tools', 'adb'), ['-s', SERIAL, ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

/** What `up` needs that it cannot install itself: each missing piece with the command that installs it. */
export function missingTools(): string[] {
  const missing: string[] = [];
  if (!existsSync(tool('cmdline-tools', 'latest', 'bin', 'sdkmanager'))) missing.push('Android command-line tools: brew install --cask android-commandlinetools');
  if (!existsSync(tool('platform-tools', 'adb')) || !existsSync(tool('emulator', 'emulator')) || !existsSync(tool(...IMAGE.split(';'))))
    missing.push(`platform-tools, emulator and the system image: sdkmanager "platform-tools" "emulator" "${IMAGE}"`);
  if (javaHome() === undefined) missing.push('a JDK for avdmanager: brew install openjdk@21');
  return missing;
}

export function javaHome(): string | undefined {
  const given = process.env['JAVA_HOME'];
  if (given !== undefined && existsSync(join(given, 'bin', 'java'))) return given;
  const brewed = '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home';
  return existsSync(join(brewed, 'bin', 'java')) ? brewed : undefined;
}

const avdDir = () => join(process.env['ANDROID_AVD_HOME'] ?? join(homedir(), '.android', 'avd'), `${AVD}.avd`);

/** Creates the AVD once: the tablet in landscape with a hardware keyboard, so typed text never waits on the on-screen one. */
export function ensureAvd(): void {
  if (existsSync(join(avdDir(), 'config.ini'))) return;
  const home = javaHome();
  execFileSync(tool('cmdline-tools', 'latest', 'bin', 'avdmanager'), ['create', 'avd', '--name', AVD, '--package', IMAGE, '--device', DEVICE, '--force'], {
    input: 'no\n',
    // avdmanager warns about devices.xml files the image does not ship; a real failure still throws with its stderr.
    stdio: ['pipe', 'ignore', 'pipe'],
    env: home === undefined ? process.env : { ...process.env, JAVA_HOME: home },
  });
  const config = join(avdDir(), 'config.ini');
  const settings: Record<string, string> = { 'hw.keyboard': 'yes', 'hw.initialOrientation': 'landscape', 'hw.ramSize': '3072', 'disk.dataPartition.size': '6G' };
  const kept = readFileSync(config, 'utf8')
    .split('\n')
    .filter((line) => line !== '' && !Object.keys(settings).includes(line.split('=')[0]?.trim() ?? ''));
  writeFileSync(config, [...kept, ...Object.entries(settings).map(([key, value]) => `${key}=${value}`)].join('\n') + '\n');
}

/** Starts the emulator with no window in its own process group; returns its pid. */
export function startEmulator(log: string): number {
  const out = openSync(log, 'a');
  const child = spawn(tool('emulator', 'emulator'), ['-avd', AVD, '-port', String(CONSOLE_PORT), '-no-window', '-no-audio', '-no-boot-anim'], {
    detached: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  if (child.pid === undefined) throw new Error(`the emulator did not start; see ${log}`);
  return child.pid;
}

export async function waitForBoot(timeoutMs: number): Promise<void> {
  execFileSync(tool('platform-tools', 'adb'), ['start-server'], { stdio: 'ignore' });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (booted()) return;
    await sleep(2000);
  }
  throw new Error(`${SERIAL} did not finish booting in ${String(timeoutMs / 1000)} s`);
}

export function booted(): boolean {
  try {
    return adb('shell', 'getprop', 'sys.boot_completed').trim() === '1';
  } catch {
    return false;
  }
}

/** A fresh Chrome profile on `url`: cleared data, no first-run screens or prompts, no on-screen keyboard, the screen kept awake. */
export function openInChrome(url: string): void {
  adb('shell', `echo '${CHROME_FLAGS}' > /data/local/tmp/chrome-command-line`);
  adb('shell', 'am', 'set-debug-app', '--persistent', CHROME);
  adb('shell', 'pm', 'clear', CHROME);
  // Granted up front, so Chrome does not open on its notifications prompt.
  adb('shell', 'pm', 'grant', CHROME, 'android.permission.POST_NOTIFICATIONS');
  adb('shell', 'svc', 'power', 'stayon', 'true');
  // No on-screen keyboard: it would cover what a walk taps. `input text` sends key events, which need none.
  adb('shell', 'pm', 'disable-user', '--user', '0', 'com.google.android.inputmethod.latin');
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, CHROME);
}

/** Asks the emulator to shut down through its console. */
export function killEmulator(): void {
  try {
    adb('emu', 'kill');
  } catch {
    // Not running, or adb already gone: the caller kills the process group next.
  }
}

/** Stops the adb server `up` started, so `down` leaves no port behind. */
export function killAdbServer(): void {
  try {
    execFileSync(tool('platform-tools', 'adb'), ['kill-server'], { stdio: 'ignore' });
  } catch {
    // Already stopped.
  }
}

/** The emulator's screen as a PNG at `file`. */
export function screenshot(file: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, adbBytes('exec-out', 'screencap', '-p'));
  return file;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
