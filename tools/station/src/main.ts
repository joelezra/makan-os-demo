import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONSOLE_PORT, SDK, SERIAL, booted, ensureAvd, killAdbServer, killEmulator, missingTools, openInChrome, screenshot, sleep, startEmulator, waitForBoot } from './android.ts';
import { buildApk, checkBoot } from './apk.ts';
import { RELAY_HOST, relayKey, startLanRelay, withKey } from './lan-relay.ts';
import { type Login, walk } from './walk.ts';

/**
 * `pnpm station <up|down|status|screenshot [file]|walk [dir]|apk|apk-check [serial] [apk]|lan-relay>`:
 * the whole system on this Mac with a POS station on an Android emulator, and
 * the station app itself as an APK.
 *
 *   up          `pnpm dev` (the cloud with every seam on its emulator, serving
 *               the built command center) on a data folder of its own, the
 *               emulator with no window, and the command center's sign-in page
 *               in the emulator's Chrome through 10.0.2.2 (the emulator's name
 *               for this Mac). Prints the state.
 *   down        stops the emulator, the dev server and the adb server, and
 *               fails when a process or port is left behind.
 *   status      what runs, and the sign-in lines from the dev banner.
 *   screenshot  the emulator's screen as a PNG.
 *   walk        the scripted flow (walk.ts), a screenshot per step.
 *   apk         the station app (packages/station) as a release APK, built from
 *               this tree (apk.ts), in .data/station/apk with its sha256.
 *   apk-check   installs that APK on a device (default the only one adb
 *               lists), starts it, and fails if it stopped or logged a fatal
 *               error; a screenshot beside the APK.
 *   lan-relay   a demo's shop LAN between devices on port 8787, the port the
 *               laptop page joins (demo-link.ts RELAY_PORT) (lan-relay.ts):
 *               a demo APK's kiosk u1 and kds-1 in this laptop's browser.
 *
 * Everything lives under .data/station: state.json (pids and port), the dev
 * server's and the emulator's logs, its data folder, and screenshots.
 */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const HOME = join(ROOT, '.data', 'station');
const STATE = join(HOME, 'state.json');
const BOOT_TIMEOUT_MS = 240_000;
const BANNER_TIMEOUT_MS = 180_000;
/** The demo relay's port: packages/station/src/demo-link.ts RELAY_PORT, which a laptop page on `?lan=relay` joins. */
const RELAY_PORT = 8787;

interface State {
  readonly devPid: number;
  readonly emulatorPid: number;
  /** The port `pnpm dev` took (it takes the first free one from 4173). */
  readonly port: number;
  readonly outletManager: Login;
  readonly owner: Login;
}

/** The command center's address as the emulator reaches this Mac. */
const stationOrigin = (port: number) => `http://10.0.2.2:${String(port)}`;

/** What up has started so far: state.json holds the pids before the banner gives the port and logins. */
function readStarted(): Partial<State> | undefined {
  return existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as Partial<State>) : undefined;
}

function readState(): State | undefined {
  const state = readStarted();
  return state?.port === undefined ? undefined : (state as State);
}

async function up(): Promise<void> {
  if (readStarted() !== undefined) throw new Error('already up (.data/station/state.json); run `pnpm station down` first');
  const missing = missingTools();
  if (missing.length > 0) throw new Error(`install first:\n  ${missing.join('\n  ')}`);
  for (const port of [CONSOLE_PORT, CONSOLE_PORT + 1]) if (await listening(port)) throw new Error(`port ${String(port)} is taken; the station emulator needs it`);
  mkdirSync(HOME, { recursive: true });
  ensureAvd();

  const emulatorPid = startEmulator(join(HOME, 'emulator.log'));
  writeFileSync(STATE, JSON.stringify({ emulatorPid }));

  try {
    const devLog = join(HOME, 'dev.log');
    writeFileSync(devLog, '');
    const env: NodeJS.ProcessEnv = { ...process.env, DEV_DATA_DIR: join(HOME, 'dev') };
    delete env['PORT'];
    const dev = spawn('pnpm', ['dev'], { cwd: ROOT, env, detached: true, stdio: ['ignore', openSync(devLog, 'a'), openSync(devLog, 'a')] });
    dev.unref();
    if (dev.pid === undefined) throw new Error('pnpm dev did not start');
    const pids = { devPid: dev.pid, emulatorPid };
    writeFileSync(STATE, JSON.stringify(pids));
    const [banner] = await Promise.all([waitForBanner(devLog, dev.pid), waitForBoot(BOOT_TIMEOUT_MS)]);
    const state: State = { ...pids, ...banner };
    writeFileSync(STATE, JSON.stringify(state, null, 2));
    openInChrome(`${stationOrigin(state.port)}/sign-in`);
  } catch (error) {
    try {
      await down();
    } catch (downError) {
      throw new Error(`${reason(error)}; and ${reason(downError)}`, { cause: error });
    }
    throw error;
  }
  await status();
}

/** The port and the two logins from `pnpm dev`'s banner, once it has printed it. */
async function waitForBanner(log: string, pid: number): Promise<Pick<State, 'port' | 'outletManager' | 'owner'>> {
  const deadline = Date.now() + BANNER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const text = readFileSync(log, 'utf8');
    const owner = /^Owner sign-in:\s+http:\/\/localhost:(\d+)\/\S*\s+(\S+) \/ (\S+)\s*$/m.exec(text);
    const outletManager = /^Outlet manager sign-in:\s+\S+\s+(\S+) \/ (\S+)/m.exec(text);
    if (owner !== null && outletManager !== null) {
      return { port: Number(owner[1]), owner: { email: owner[2] ?? '', password: owner[3] ?? '' }, outletManager: { email: outletManager[1] ?? '', password: outletManager[2] ?? '' } };
    }
    if (!alive(pid)) throw new Error(`pnpm dev exited before its banner; see ${log}`);
    await sleep(500);
  }
  throw new Error(`pnpm dev printed no banner in ${String(BANNER_TIMEOUT_MS / 1000)} s; see ${log}`);
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function down(): Promise<void> {
  const state = readStarted();
  killEmulator();
  const pids = [state?.emulatorPid, state?.devPid].filter((pid) => pid !== undefined);
  for (const pid of pids) await stopGroup(pid);
  killAdbServer();
  rmSync(STATE, { force: true });
  const left = [
    ...pids.filter(groupAlive).map((pid) => `process group ${String(pid)}`),
    ...(await busy([CONSOLE_PORT, CONSOLE_PORT + 1, 5037, ...(state?.port === undefined ? [] : [state.port])])).map((port) => `port ${String(port)}`),
  ];
  if (left.length > 0) throw new Error(`down left behind: ${left.join(', ')}`);
  console.log('Station down: no emulator, dev server, adb server or port left.');
}

/** SIGTERM to the process group `up` started, then SIGKILL after 15 s; waits for every member, not only the leader (the emulator's children outlive it by a second or two). */
async function stopGroup(pid: number): Promise<void> {
  signal(pid, 'SIGTERM');
  for (let waited = 0; waited < 15_000 && groupAlive(pid); waited += 250) await sleep(250);
  if (groupAlive(pid)) signal(pid, 'SIGKILL');
  for (let waited = 0; waited < 5_000 && groupAlive(pid); waited += 250) await sleep(250);
}

function signal(pid: number, name: NodeJS.Signals): void {
  try {
    process.kill(-pid, name);
  } catch {
    // The group is gone already.
  }
}

function groupAlive(pid: number): boolean {
  return alive(-pid);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function listening(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1' })
      .once('connect', () => {
        socket.destroy();
        done(true);
      })
      .once('error', () => {
        done(false);
      });
  });
}

async function busy(ports: readonly number[]): Promise<number[]> {
  const taken = await Promise.all(ports.map(listening));
  return ports.filter((_, i) => taken[i]);
}

async function status(): Promise<void> {
  const state = readState();
  if (state === undefined) {
    console.log('Station down.');
    return;
  }
  const origin = `http://localhost:${String(state.port)}`;
  console.log(
    [
      'Makan OS station',
      `Emulator:        ${SERIAL} (pid ${String(state.emulatorPid)}) ${booted() ? 'booted' : 'NOT BOOTED'}, 1280x800 landscape, no window`,
      `Dev server:      ${origin} (pid ${String(state.devPid)}) ${(await listening(state.port)) ? 'listening' : 'NOT LISTENING'}`,
      `In the emulator: ${stationOrigin(state.port)}/sign-in (Chrome)`,
      `Outlet manager sign-in: ${state.outletManager.email} / ${state.outletManager.password}`,
      `Owner sign-in:   ${state.owner.email} / ${state.owner.password}`,
      `Logs:            ${join(HOME, 'dev.log')}, ${join(HOME, 'emulator.log')}`,
    ].join('\n'),
  );
}

const APKS = join(HOME, 'apk');

/** The serial of the one device adb lists; with none or several, the caller names one. */
function onlyDevice(): string {
  const devices = execFileSync(join(SDK, 'platform-tools', 'adb'), ['devices'], { encoding: 'utf8' })
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'))
    .filter(([, state]) => state === 'device')
    .map(([serial]) => serial ?? '');
  const [only] = devices;
  if (only === undefined || devices.length > 1) throw new Error(`name a device: adb lists ${devices.length === 0 ? 'none' : devices.join(', ')}`);
  return only;
}

/** The APK `pnpm station apk` built last. */
function newestApk(): string {
  const apks = existsSync(APKS) ? readdirSync(APKS).filter((name) => name.endsWith('.apk')).map((name) => join(APKS, name)) : [];
  const newest = apks.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  if (newest === undefined) throw new Error('no APK yet; run `pnpm station apk` first');
  return newest;
}

async function main(argv: readonly string[]): Promise<void> {
  const [command, arg] = argv;
  switch (command) {
    case 'up':
      return up();
    case 'down':
      return down();
    case 'status':
      return status();
    case 'screenshot':
      console.log(screenshot(resolve(arg ?? join(HOME, 'shots', `${new Date().toISOString().replace(/[:.]/g, '-')}.png`))));
      return;
    case 'walk': {
      const state = readState();
      if (state === undefined) throw new Error('station is down; run `pnpm station up` first');
      return walk({ origin: stationOrigin(state.port), staff: state.outletManager, out: resolve(arg ?? join(HOME, 'walk')) });
    }
    case 'apk': {
      // A demo build (EXPO_PUBLIC_STATION_LAN_RELAY) bundles the relay's key, kept in .data/station, so the relay takes its kiosk.
      const relay = process.env.EXPO_PUBLIC_STATION_LAN_RELAY;
      if (relay !== undefined && relay !== '') process.env.EXPO_PUBLIC_STATION_LAN_RELAY = withKey(relay, relayKey(HOME));
      const built = buildApk(ROOT, APKS);
      console.log([`APK:      ${built.apk}`, `sha256:   ${built.sha256}`, `Build id: ${built.build}`, `Package:  ${built.packageId}, signed with Expo's debug key`].join('\n'));
      return;
    }
    case 'apk-check': {
      const serial = arg ?? onlyDevice();
      const apk = resolve(argv[2] ?? newestApk());
      const check = await checkBoot(ROOT, apk, serial, apk.replace(/\.apk$/, `-boot-${serial}.png`));
      console.log([`Device:     ${check.serial}`, `Running:    ${check.running ? 'yes' : 'NO'}`, `Fatal log:  ${check.fatal.length === 0 ? 'none' : check.fatal.join('\n            ')}`, `Screenshot: ${check.screenshot}`].join('\n'));
      if (!check.running || check.fatal.length > 0) throw new Error(`the station app did not boot cleanly on ${serial}`);
      return;
    }
    case 'lan-relay': {
      // One port: the laptop page joins 8787 (demo-link.ts RELAY_PORT) and a demo APK has it baked in.
      if (arg !== undefined) throw new Error('usage: pnpm station lan-relay (it always listens on 8787)');
      const port = RELAY_PORT;
      const key = relayKey(HOME);
      startLanRelay(port, key);
      console.log(
        [
          `The demo LAN relay is running on ws://${RELAY_HOST}:${String(port)}, for devices with its key (.data/station/demo-relay.key; a demo APK built here carries it).`,
          `Kiosk: adb reverse tcp:${String(port)} tcp:${String(port)} (again after any reconnect)`,
          `Kitchen display: http://localhost:8090/?station=kds-1&lan=relay&key=${key}`,
          'Stop with Ctrl+C.',
        ].join('\n'),
      );
      return new Promise(() => undefined);
    }
    default:
      throw new Error('usage: pnpm station <up|down|status|screenshot [file]|walk [dir]|apk|apk-check [serial] [apk]|lan-relay>');
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
