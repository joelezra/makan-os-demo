import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SDK, javaHome, sleep } from './android.ts';

/**
 * The station app as an Android APK (packages/station, Expo): `expo prebuild`
 * writes packages/station/android (generated, never committed), Gradle builds
 * the release variant, and the APK lands in .data/station/apk with its sha256.
 * The JS bundle carries its commit as its build id (EXPO_PUBLIC_STATION_BUILD).
 *
 * Signing: Expo's template signs the release variant with its debug key. A
 * release key is Joel's decision and is never committed; until then an APK
 * from another Mac carries another debug key, so a device holding one must
 * uninstall it before it takes the other ("App not installed").
 */
export interface Built {
  readonly apk: string;
  readonly sha256: string;
  readonly build: string;
  readonly packageId: string;
}

/**
 * The ABIs the release APK carries: kiosks (the iMin Crane 1) and the Apple
 * Silicon emulator are ARM, so the x86 libraries would only double its size.
 */
export const RELEASE_ABIS = ['arm64-v8a', 'armeabi-v7a'] as const;

export function gradleArgs(): string[] {
  return ['assembleRelease', '--console=plain', `-PreactNativeArchitectures=${RELEASE_ABIS.join(',')}`];
}

/** The APK's file name: its commit, `-dirty` for uncommitted changes, and `-demo-relay` for a demo build that joins the LAN relay, so a demo build never overwrites a normal one. */
export function apkName(build: string, relay: string | undefined): string {
  return `station-${build.slice(0, 8)}${build.endsWith('-dirty') ? '-dirty' : ''}${relay === undefined || relay === '' ? '' : '-demo-relay'}.apk`;
}

/** How long the check waits after launch before it reads the app's state: Hermes and the first screen are up well within it on the emulator. */
const SETTLE_MS = 20_000;

export function buildApk(root: string, out: string): Built {
  const station = join(root, 'packages', 'station');
  const java = javaHome();
  if (java === undefined) throw new Error('a JDK for Gradle: brew install openjdk@21');
  const sha = git(root, 'rev-parse', 'HEAD').trim();
  // A tree with uncommitted changes is not its commit: its build id says so, so its rows rebuild on a device that ran the commit.
  const build = git(root, 'status', '--porcelain').trim() === '' ? sha : `${sha}-dirty`;
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1', ANDROID_HOME: SDK, JAVA_HOME: java, EXPO_PUBLIC_STATION_BUILD: build, NODE_ENV: 'production' };
  execFileSync('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'android', '--clean', '--no-install'], { cwd: station, env, stdio: 'inherit' });
  execFileSync('./gradlew', gradleArgs(), { cwd: join(station, 'android'), env, stdio: 'inherit' });
  const made = join(station, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
  mkdirSync(out, { recursive: true });
  const apk = join(out, apkName(build, process.env.EXPO_PUBLIC_STATION_LAN_RELAY));
  copyFileSync(made, apk);
  const sha256 = createHash('sha256').update(readFileSync(apk)).digest('hex');
  writeFileSync(`${apk}.sha256`, `${sha256}  ${apk.split('/').at(-1) ?? apk}\n`);
  return { apk, sha256, build, packageId: packageId(root) };
}

export interface BootCheck {
  readonly serial: string;
  readonly running: boolean;
  /** Fatal lines from the app's log since launch: a JS error that stopped it, a refused boot, or a crash. */
  readonly fatal: readonly string[];
  readonly screenshot: string;
}

/**
 * Installs `apk` on the device `serial` (an emulator or a USB device), starts
 * it fresh, waits, and reports whether it still runs, any fatal line in its
 * log, and a screenshot. Fails when it stopped or logged a fatal error.
 */
export async function checkBoot(root: string, apk: string, serial: string, shot: string): Promise<BootCheck> {
  if (!existsSync(apk)) throw new Error(`no APK at ${apk}; run \`pnpm station apk\` first`);
  const id = packageId(root);
  const adb = (...args: string[]): string => execFileSync(join(SDK, 'platform-tools', 'adb'), ['-s', serial, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  try {
    adb('install', '-r', apk);
  } catch (error) {
    const said = error instanceof Error && 'stderr' in error ? String(error.stderr) : String(error);
    // Same package, another signing key: Android keeps the installed one. Only an uninstall (which drops its data) lets this one in.
    if (said.includes('INSTALL_FAILED_UPDATE_INCOMPATIBLE')) throw new Error(`${serial} holds ${id} signed with another key; uninstall it first: adb -s ${serial} uninstall ${id}\n${said}`);
    throw new Error(`install on ${serial} failed: ${said}`);
  }
  adb('shell', 'am', 'force-stop', id);
  adb('logcat', '-c');
  adb('shell', 'monkey', '-p', id, '-c', 'android.intent.category.LAUNCHER', '1');
  await sleep(SETTLE_MS);
  const pid = pidOf(adb, id);
  const running = pid !== '';
  const log = running ? adb('logcat', '-d', '-v', 'brief', '--pid', pid) : adb('logcat', '-d', '-v', 'brief', 'AndroidRuntime:E', 'ReactNativeJS:E', '*:S');
  const fatal = log.split('\n').filter((line) => /FATAL EXCEPTION|ReferenceError|TypeError|Unhandled JS Exception|E\/ReactNativeJS/.test(line));
  mkdirSync(join(shot, '..'), { recursive: true });
  writeFileSync(shot, execFileSync(join(SDK, 'platform-tools', 'adb'), ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }));
  return { serial, running, fatal, screenshot: shot };
}

function packageId(root: string): string {
  const app = JSON.parse(readFileSync(join(root, 'packages', 'station', 'app.json'), 'utf8')) as { expo?: { android?: { package?: string } } };
  const id = app.expo?.android?.package;
  if (id === undefined) throw new Error('packages/station/app.json names no expo.android.package');
  return id;
}

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}

/** The app's pid, or '' when it is not running (pidof exits 1 then). */
function pidOf(adb: (...args: string[]) => string, id: string): string {
  try {
    return adb('shell', 'pidof', id).trim();
  } catch {
    return '';
  }
}
