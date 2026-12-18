import { existsSync } from 'node:fs';
import { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { except } from 'hono/combine';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { ACROSS_GROUPS, ENVIRONMENTS, CrewMemberId, GroupId, Instant, StaffId, SupplierContactId, cliName, seamVariable, type AdapterRuntime, type AnySeam, type AnySeamAdapters, type Environment, type OutletId, type RateLimit, type Registry, type StationId } from '@makan/contracts';
import { registry as features } from '@makan/domain';
import { emulatorSeams, emulators, type Emulators, type EmulatorsState } from '@makan/emulators';
import { mountStationClaimRoute } from './http/station-claim.ts';
import { mountStationSyncRoute, type StationAt } from './http/station-sync.ts';
import { STAFF_COOKIE, STATION_HEADER, authenticate, devTokenSessions, type CrewOfPass, type MemberOfPass, type StationOfToken, type SupplierOfPass } from './auth/actor.ts';
import { stationLoginOf } from './auth/station-login.ts';
import { LOCAL_MIN_PASSWORD_LENGTH, PASSWORD_COST, PASSWORD_FLOOR, staffAccounts, type PasswordCost, type StaffAccounts } from './auth/staff-accounts.ts';
import { FIRST_OWNER_ROUTE, mountAuthRoutes } from './http/auth.ts';
import { carryStaffOver } from './auth/carry-staff-over.ts';
import { mountClientErrorRoute, type ClientError } from './http/client-errors.ts';
import { mountCrossSiteGuard } from './http/cross-site.ts';
import { cachedGroupOf, mountHostRouting } from './http/hosts.ts';
import { isLargeCommandBody, mountCommandRoutes, refuseSharedLargeCommandPaths } from './http/commands.ts';
import { mountEmulatorRoutes } from './http/emulator.ts';
import { INGEST_BODY_MOST_BYTES, isStationIngest, mountStationIngestRoute } from './http/ingest.ts';
import { isMediaUpload, isPublicMediaRead, mountMediaRoutes } from './http/media.ts';
import { mountSeamsOffRoute } from './http/seams-off.ts';
import { mountStoreRestoreNumberRoute } from './http/store-restore-number.ts';
import { mountOutcomeRoute, mountQueryRoutes } from './http/queries.ts';
import { limitedRoutes, mountAddressRoute, mountRateLimits } from './http/rate-limit.ts';
import { mountStatics } from './http/statics.ts';
import { mountWebhookRoutes, webhookLimits, type RunningAdapterOf } from './http/webhooks.ts';
import { mountDownloadRoutes } from './http/downloads.ts';
import { idMinter } from './ids.ts';
import { dispatcher, type Dispatcher } from './processes/dispatcher.ts';
import { groupRuntime, type GroupRuntime } from './runtime/group-runtime.ts';
import { adapterParts } from './seams.gen.ts';
import { CONNECTION_LIMITS, TIME_LIMITS, pgStore, pgliteSql, postgresSql, type ConnectionLimits, type TimeLimits } from './store/pg-store.ts';
import type { BearerCodeKeys } from './store/bearer-code-key.ts';
import type { Store } from './store/store.ts';

/**
 * Composition root. Everything the runtime needs is chosen here from the
 * environment and nowhere else (`fromProcessEnv`):
 *
 *   MAKAN_ENV            required: local | test | staging | production (ENVIRONMENTS, @makan/contracts). Staging and
 *                        production refuse an emulator adapter (it fakes the outside world and mounts the /__emulator/*
 *                        test routes), and each refuses a real adapter whose `runsIn` does not name it
 *   DATABASE_URL         set -> Postgres; unset -> PGlite in PGLITE_DIR (default ./.data; `memory` for none)
 *   DB_POOL_MAX (7), DB_LOCK_CONNECTIONS (2)   the Postgres connections one instance opens at most: its work pool,
 *                        and its advisory-lock connections beside it (store/pg-store.ts `ConnectionLimits`)
 *   DB_STATEMENT_TIMEOUT_MS (15000), DB_LOCK_TIMEOUT_MS (10000), DB_IDLE_IN_TRANSACTION_TIMEOUT_MS (30000)   how long Postgres
 *                        lets a work connection run one statement, wait for one lock, and sit in an open transaction; 0 turns
 *                        one off (store/pg-store.ts `TimeLimits`, which names the work that runs without them)
 *   <SEAM>               per seam the registry declares, its adapter: emulator (default; local and test only) or a
 *                        real adapter's name, e.g. ONE_TIME_CODE=sms (seamVariable; seams/<seam>/adapters lists them,
 *                        and each reads its own settings from this environment, e.g. SMS_GATEWAY_URL)
 *   IDENTITY_KEY_SECRET  the HMAC secret for record identity keys (store/identity-key.ts), at least 32 characters
 *   CARD_CODE_KEY_SECRET the HMAC secret for bearer code keys (store/bearer-code-key.ts), at least 32 characters; unset, the cloud mints and resolves no bearer code
 *   CARD_CODE_KEY_ID     which key id CARD_CODE_KEY_SECRET is (1 when unset); a new secret takes the next id
 *   CARD_CODE_KEY_SECRET_OLD_<id>  an older secret, kept only to read the codes minted under it, until their last day
 *   STAFF_DEV_TOKEN, STAFF_DEV_GROUP, STAFF_DEV_ID   a bearer token that is an owner of one group, for the CLI (`pos --cloud`,
 *                        `pos staff add`) against a local, test or staging cloud; refused on live (`devTokenRefusal`).
 *                        Browsers sign in with a staff account instead (auth/staff-accounts.ts)
 *   PRODUCT_HOSTS        the product's own hostnames, comma separated (each run.app host, admin.kampongmalamy.com, localhost): once set, a host
 *                        neither one of them nor held by a group is refused; a held one serves only its group (http/hosts.ts)
 *   OPS_TOKEN            our ops' secret: `Authorization: Ops <token>` issues only the commands declared `ops` (a group's
 *                        hosts) and opens a group with its first owner, only through http/auth.ts FIRST_OWNER_ROUTE,
 *                        as the system actor of process ops, in any group (auth/actor.ts); and raises the store restore number after a restore, alone (http/store-restore-number.ts)
 *   COOKIE_SECURE        true (default) | false: false only for local http on a LAN address (http://localhost counts as secure)
 *   TRUST_PROXY_HOPS     0 (default): how many proxies in front append X-Forwarded-For; the per-IP limits key on the address they saw
 *   TRUSTED_PROXY_ADDRESSES  the proxies' own addresses, comma separated (a load balancer's): dropped from the right of
 *                        X-Forwarded-For before TRUST_PROXY_HOPS counts, so a customer behind it keys on their own address
 *   STATIC_DIR           the built command center (default packages/command-center/dist when it exists; `none` for none)
 *   PORT (8080), DISPATCH_POLL_MS (3000), REACT_TIMEOUT_MS (5000)
 *   SHUTDOWN_BUDGET_MS (8000)   from SIGTERM to exit at most: the HTTP drain and the dispatcher stop share it (serveCloud)
 *   K_REVISION           set by Cloud Run: the revision this instance runs, which orders deploys (pg-store `migrate`)
 *   K_SERVICE            set by Cloud Run: the service's name (makan-staging on live, makan-cloud on staging); with K_REVISION it names who reports an error
 *
 * Every unexpected error (an HTTP 500, a dispatcher step, a crash) is one
 * JSON line on stderr that Google Cloud Error Reporting reads (`errorReportLine`),
 * and so is every page error a browser reports (`clientErrorReportLine`).
 *
 * `buildCloud` is also what the CLI's --emulator target, the Playwright
 * server and `pnpm dev` call, with emulator adapters and PGlite, so "the cloud
 * in a process" is the production composition minus the real adapters. Called
 * directly it counts as MAKAN_ENV=test unless `environment` says otherwise.
 * The adapters come from the generated seams.gen.ts, so this file names no seam.
 */
const REVISION_CHECK_MS = 5_000;
/** close()'s wait for the dispatcher when nothing else bounds it. A run stops after its current send; the slowest is an SMS, bounded by DEFAULT_TIMEOUT_MS in seams/one-time-code/adapters/sms-gateway.ts (4 s), so this stays above it. */
const STOP_BUDGET_MS = 7_000;
/** SIGTERM to exit at most: inside Cloud Run's 10 s before SIGKILL, with room to end the pool. */
const SHUTDOWN_BUDGET_MS = 8_000;
/** The database end after the budget: 8 s + 1 s stays inside Cloud Run's 10 s. */
const END_BUDGET_MS = 1_000;
const OLDER_LOG_MS = 60_000;

function emulatorRefusal(environment: Environment, seam: AnySeam): string | undefined {
  if (environment === 'local' || environment === 'test') return undefined;
  const real = Object.entries(adaptersOf(seam)?.real ?? {})
    .filter(([, adapter]) => adapter.runsIn === undefined || adapter.runsIn.environments.includes(environment))
    .map(([name]) => name);
  return `${seamVariable(seam.name)}=emulator is refused when MAKAN_ENV=${environment}: an emulator adapter fakes the outside world and mounts the /__emulator test routes; set ${seamVariable(seam.name)} to ${real.length > 0 ? real.join(' or ') : 'a real adapter'}`;
}

const adaptersOf = (seam: AnySeam): AnySeamAdapters | undefined => adapterParts.find((part) => part.seam.name === seam.name);

function defaultAdapter(environment: Environment, seam: AnySeam): string {
  if (environment === 'local' || environment === 'test') return 'emulator';
  return adaptersOf(seam)?.outsideDev ?? 'emulator';
}

function cloudSeams(registry: Registry): readonly AnySeam[] {
  const onStations = new Set(emulatorSeams().filter(({ traits }) => traits?.runsOn === 'device').map(({ name }) => name));
  return registry.seams().filter((seam) => !onStations.has(seam.name));
}

function adapterChoice(registry: Registry, environment: Environment, chosen: Readonly<Record<string, string>> = {}): readonly { readonly seam: AnySeam; readonly adapter: string }[] {
  const seams = cloudSeams(registry);
  const stray = Object.keys(chosen).filter((name) => !seams.some((seam) => seam.name === name));
  if (stray.length > 0) throw new Error(`adapters: ${stray.map((name) => `'${name}'`).join(', ')} is not a seam the registry declares`);
  return seams.map((seam) => ({ seam, adapter: chosen[seam.name] ?? defaultAdapter(environment, seam) }));
}

export interface Cloud {
  readonly app: Hono;
  /** The features this cloud runs: `config.registry`, else the product's. */
  readonly registry: Registry;
  readonly runtime: GroupRuntime;
  readonly dispatcher: Dispatcher;
  readonly store: Store;
  /** Staff sign-in accounts: `pos staff add`, the first owner and the tests add them here, through the staff commands. */
  readonly staff: StaffAccounts;
  /** The member a member pass names in a group, or null: what `Authorization: Pass` resolves through. */
  readonly memberOf: MemberOfPass;
  /** The supplier contact a live supplier pass names in a group, with their supplier, or null: what `Authorization: SupplierPass` resolves through. */
  readonly supplierOf: SupplierOfPass;
  /** The crew member a crew pass names in a group, or null: what `Authorization: Crew` resolves through. */
  readonly crewOf: CrewOfPass;
  /** The station a station token binds in a group, or null: what the `Station` header resolves through. */
  readonly stationOf: StationOfToken;
  /** The emulator adapters, when a seam runs on one. */
  readonly emulators?: Emulators;
  /** Stops the dispatcher, waits for its runs in flight up to `waitMs` (default the stop budget), then ends the database. */
  close(waitMs?: number): Promise<void>;
}

export interface CloudConfig {
  /** Where this cloud runs (default `test`). Staging and production refuse the emulator adapter and its routes. */
  readonly environment?: Environment;
  /** The features it runs: every features/<name> (@makan/domain's registry) unless a test brings fixture features of its own. */
  readonly registry?: Registry;
  readonly databaseUrl?: string;
  /** The Postgres connections it opens at most with `databaseUrl` (default `CONNECTION_LIMITS`). */
  readonly connectionLimits?: ConnectionLimits;
  /** How long Postgres lets its work connections spend with `databaseUrl` (default `TIME_LIMITS`). */
  readonly timeLimits?: TimeLimits;
  /** PGlite's data directory when there is no `databaseUrl`; undefined keeps it in memory. */
  readonly dataDir?: string;
  /** The deployed revision this instance runs (Cloud Run's K_REVISION); undefined counts as a revision newer than every other. */
  readonly revision?: string;
  /** The service this instance belongs to (Cloud Run's K_SERVICE), named on each error it reports; `makan-cloud` when undefined. */
  readonly service?: string;
  /** Per seam name, the adapter it runs on: `emulator` (local and test only) or a real adapter's name. A seam left out runs its emulator. */
  readonly adapters?: Readonly<Record<string, string>>;
  /** What the chosen real adapters read their settings from (each parses its own: SMS_GATEWAY_URL, ...). */
  readonly adapterEnv?: Readonly<Record<string, string | undefined>>;
  /** Emulator adapters continue from this (the CLI's `--state` directory). */
  readonly emulatorState?: EmulatorsState;
  readonly identityKeySecret: Uint8Array;
  /** The bearer code secrets by key id, and the id new codes are keyed with (store/bearer-code-key.ts); without them no bearer code is minted or resolved. */
  readonly cardCodeKeys?: BearerCodeKeys;
  readonly staffDevToken?: { readonly token: string; readonly staffId: StaffId; readonly groupId: GroupId };
  /** OPS_TOKEN: `Authorization: Ops <token>` issues the commands declared `ops` (a group's hosts) as the system actor, and nothing else. */
  readonly opsToken?: string;
  /** PRODUCT_HOSTS: the product's own hostnames; any host neither one of them nor held by a group is then refused (http/hosts.ts). */
  readonly productHosts?: readonly string[];
  /** Upper bound on one process reaction before its fallback is issued. */
  readonly reactTimeoutMs?: number;
  /** How long close() waits for the dispatcher's runs in flight before it ends the database anyway (default STOP_BUDGET_MS). */
  readonly stopBudgetMs?: number;
  /** Run the dispatcher after each commit (default). The CLI's emulator target runs it inline instead. */
  readonly wakeDispatcher?: boolean;
  readonly clock?: () => Instant;
  /** The session cookie's Secure flag (default true). Off only for local http on a LAN address. */
  readonly secureCookies?: boolean;
  /** Proxies in front that append X-Forwarded-For (default 0: the socket's peer is the client). */
  readonly trustProxyHops?: number;
  /** The proxies' own addresses that may stand after the client's in X-Forwarded-For, dropped from its right first (http/rate-limit.ts `ProxyTrust`). */
  readonly trustedProxyAddresses?: readonly string[];
  /** Per-IP limits on the public routes, keyed `<feature>/<command>` or `auth/sign-in`; each defaults to its manifest `publicLimit` (http/rate-limit.ts). */
  readonly rateLimits?: Readonly<Record<string, RateLimit>>;
  /** Multiplies every default limit's max (default 1): a test server where every journey shares one address. */
  readonly rateLimitScale?: number;
  /**
   * scrypt's cost for staff passwords (default PASSWORD_COST). Only a test
   * server sets it, here in code: no environment variable reaches it, and a
   * staging or production cloud refuses a cheaper one.
   */
  readonly passwordCost?: PasswordCost;
  /** The built command center to serve; none when undefined. */
  readonly staticDir?: string;
  /** The built command center's source maps (`<file>.js.map`), to read a page error's stack back to our files; frames stay as they came when undefined. */
  readonly sourceMapsDir?: string;
}

/** The scrypt cost a cloud hashes staff passwords at: PASSWORD_COST unless a local or test cloud names a cheaper one. */
export function passwordCostOf(config: Pick<CloudConfig, 'environment' | 'passwordCost'>): PasswordCost {
  const cost = config.passwordCost ?? PASSWORD_COST;
  const environment = config.environment ?? 'test';
  const cheaper = cost.N < PASSWORD_COST.N || cost.r < PASSWORD_COST.r || cost.p < PASSWORD_COST.p;
  if (cheaper && environment !== 'local' && environment !== 'test') throw new Error(`a ${environment} cloud hashes staff passwords at full cost; passwordCost is for test servers`);
  return cost;
}

/** Who reports an error: Error Reporting groups by the service and marks each group with the versions it was seen in. */
export interface Reporter {
  readonly service: string;
  readonly version: string;
}

const REPORTED_ERROR_EVENT = 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent';

/**
 * A phone-like run of digits (7 or more, a space or a dash between them) or
 * an email address, kept off a log line whatever an error's message quotes: a
 * library may echo its input (a Postgres detail, a parser's snippet). Ids
 * (UUIDs) are left as they are, and a run inside a word (a hash in a path)
 * too; a date in a message is a digit run like any other and is masked.
 * Our own code cannot put a personal value in a message (rule T01); this is the
 * net under the libraries'.
 */
const PERSONAL_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<![\w.])(\+?\d(?:[ -]?\d){6,})(?!\w)|([\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,})/gi;

function withoutPersonal(text: string): string {
  return text.replace(PERSONAL_IN_TEXT, (match, digits: string | undefined, email: string | undefined) => (digits !== undefined ? '[digits]' : email !== undefined ? '[email]' : match));
}

/**
 * Text between quotes in a page error's message: a browser's message quotes
 * what it could not read (`reading 'balance'`), and a page's own may quote
 * a value it was shown, a member's name among them, which no pattern tells
 * from a word. The quote marks stay, so the message still groups.
 */
const QUOTED = /"[^"\n]*"|'[^'\n]*'|`[^`\n]*`|“[^”\n]*”|‘[^’\n]*’/g;

const withoutQuoted = (text: string): string => text.replace(QUOTED, (match) => `${match.charAt(0)}[quoted]${match.charAt(match.length - 1)}`);

/** A URL's query and hash in a page error's message (a failed fetch quotes its URL): a value may ride in either. */
const URL_TAIL = /(\bhttps?:\/\/[^\s?#'"`]*)[?#][^\s'"`]*/gi;

const withoutUrlTails = (text: string): string => text.replace(URL_TAIL, '$1?[query]');

/**
 * A segment of one of our route patterns: a `:param` named in letters, or a
 * route, feature, command or projection name, lower-case words joined by
 * dashes. A digit, a capital, a dot or an underscore is none of ours.
 */
const PATTERN_SEGMENT = /^(?::[a-z][A-Za-z]*|[a-z]+(?:-[a-z]+)*)$/;

/**
 * A page's route as it reaches the line: the browser sends a pattern
 * (`/m/:groupId`), but anything may post here, so a segment that is not one
 * of a pattern's becomes `[value]`: a phone, a date or a pass never reaches
 * the line, whatever sits beside it.
 */
const maskedRoute = (route: string): string => (route === '(unmatched)' ? route : route.split('/').map((segment) => (segment === '' || PATTERN_SEGMENT.test(segment) ? segment : '[value]')).join('/'));

/** A page's release as our build sends it: `dev`, or a commit id holding a hex letter and no run of 7 digits (a phone). */
const COMMIT_RELEASE = /^(?:dev|(?=[0-9a-f]*[a-f])(?![0-9a-f]*\d{7})[0-9a-f]{7,40})$/;

const maskedRelease = (release: string): string => (COMMIT_RELEASE.test(release) ? release : '[release]');

/**
 * One unexpected error as the JSON line Google Cloud Error Reporting reads
 * off Cloud Run's log: severity ERROR, a ReportedErrorEvent naming the
 * service and its revision, and the stack trace as the message (the stack of
 * a value that is not an Error is taken where it was reported; the value
 * itself is never printed). An HTTP 500 names its method and route pattern,
 * never the path or query a value may ride in.
 */
export function errorReportLine(error: unknown, reporter: Reporter, where: string, httpRequest?: { readonly method: string; readonly route: string }): string {
  const stack = error instanceof Error && typeof error.stack === 'string' && error.stack !== '' ? error.stack : (new Error(`${where}: a value that is not an Error was thrown`).stack ?? where);
  return JSON.stringify({
    severity: 'ERROR',
    '@type': REPORTED_ERROR_EVENT,
    serviceContext: { service: reporter.service, version: reporter.version },
    message: withoutPersonal(stack),
    where,
    ...(httpRequest !== undefined && { context: { httpRequest: { method: httpRequest.method, url: httpRequest.route, responseStatusCode: 500 } } }),
  });
}

/**
 * A where as a page names it: a short lowercase label (`slot section`,
 * `unhandledrejection`), letters, spaces and dashes, 40 at most. A digit, a
 * capital, a quote, an `@` or a `.` is none of ours.
 */
export const WHERE_LABEL = /^[a-z][a-z -]{0,39}$/;

const maskedWhere = (sent: string): string => (WHERE_LABEL.test(sent) ? sent : '[label]');

/**
 * A page error a browser reported (http/client-errors.ts) as the same Error
 * Reporting line, under the service's `-web` name and the page's release, so
 * phone errors group beside the server's. The message is masked as a server
 * error's and its quoted text dropped (`withoutQuoted`); the frames are our
 * files; the route is a pattern; the trail's taps are masked too. A where the
 * cloud does not know is written as `other`, with what the page sent beside it
 * (`whereSent`) when it is a label (WHERE_LABEL), else `[label]`.
 */
export function clientErrorReportLine(error: ClientError, reporter: Reporter): string {
  const head = withoutPersonal(withoutUrlTails(withoutQuoted(error.message === '' ? error.name : `${error.name}: ${error.message}`)));
  const frames = error.frames.length > 0 ? error.frames : ['    at <anonymous> (page:0:0)'];
  return JSON.stringify({
    severity: 'ERROR',
    '@type': REPORTED_ERROR_EVENT,
    serviceContext: { service: `${reporter.service}-web`, version: maskedRelease(error.release) },
    message: withoutPersonal([head, ...frames].join('\n')),
    where: `phone: ${error.where}`,
    ...(error.where === 'other' ? { whereSent: maskedWhere(error.whereSent) } : {}),
    context: { httpRequest: { method: 'GET', url: maskedRoute(error.route), userAgent: error.device } },
    trail: error.trail.map((step) => (step.kind === 'tap' ? { ...step, target: withoutPersonal(withoutQuoted(step.target)) } : { ...step, route: maskedRoute(step.route) })),
  });
}

const reporterOf = (config: Pick<CloudConfig, 'service' | 'revision'>): Reporter => ({ service: config.service ?? 'makan-cloud', version: config.revision ?? 'local' });

/** Writes an uncaught exception or an unhandled rejection as its Error Reporting line, then exits 1, as Node would have. */
export function reportCrashes(reporter: Reporter): void {
  process.on('uncaughtException', (error, origin) => {
    process.stderr.write(`${errorReportLine(error, reporter, origin)}\n`);
    process.exit(1);
  });
}

export async function buildCloud(config: CloudConfig): Promise<Cloud> {
  const devTokenProblem = config.staffDevToken === undefined ? undefined : devTokenRefusal(config.environment ?? 'test');
  if (devTokenProblem !== undefined) throw new Error(devTokenProblem);
  const registry = config.registry ?? features;
  const choice = adapterChoice(registry, config.environment ?? 'test', config.adapters);
  const emulated = choice.filter(({ adapter }) => adapter === 'emulator').map(({ seam }) => seam);
  const refusal = emulated.map((seam) => emulatorRefusal(config.environment ?? 'test', seam)).find((r) => r !== undefined);
  if (refusal !== undefined) throw new Error(refusal);
  const emulatorSet = emulated.length > 0 ? emulators(config.emulatorState) : undefined;
  const warn = (line: string) => process.stderr.write(`${line}\n`);
  const reporter = reporterOf(config);
  const report = (error: unknown, where: string) => process.stderr.write(`${errorReportLine(error, reporter, where)}\n`);
  const adapters = new Map<AnySeam['name'], unknown>(
    choice.map(({ seam, adapter }) => [seam.name, adapter === 'emulator' ? emulatorOf(emulatorSet, seam) : realAdapterOf(seam, adapter, config.environment ?? 'test', config.adapterEnv ?? {}, { warn })]),
  );
  const limited = limitedRoutes(registry, config.rateLimits, config.rateLimitScale);
  const clock = config.clock ?? (() => Instant.parse(new Date().toISOString()));
  const sql = config.databaseUrl === undefined ? await pgliteSql(config.dataDir) : postgresSql(config.databaseUrl, config.connectionLimits, config.timeLimits ?? TIME_LIMITS);
  const store = pgStore(sql, { clock, identityKeySecret: config.identityKeySecret, registry, ...(config.revision !== undefined && { revision: config.revision }), ...(config.cardCodeKeys !== undefined && { codeKeys: config.cardCodeKeys }) });
  await store.migrate();
  if (config.staffDevToken !== undefined) await store.groups.open(config.staffDevToken.groupId, clock());

  const ids = idMinter();
  /** The group's stream took events: its processes react now (best effort; the dispatcher's poll catches a missed one). */
  const wake = (groupId: GroupId) => {
    processes.runOnce(groupId).catch((error: unknown) => {
      report(error, `dispatcher: group ${groupId} is retried on the next poll`);
    });
  };
  const runtime = groupRuntime({
    store,
    registry,
    ids,
    clock,
    ...(config.staffDevToken !== undefined && { devOwner: { groupId: config.staffDevToken.groupId, staffId: config.staffDevToken.staffId } }),
    ...(config.wakeDispatcher !== false && { onCommitted: wake }),
  });
  const processes = dispatcher({ store, registry, runtime, adapters, ids, clock, reactTimeoutMs: config.reactTimeoutMs ?? 5_000, warn, report });
  await carryStaffOver({ store, runtime, registry, ids, clock });

  const memberOf: MemberOfPass = async (groupId, pass) => {
    for (const feature of registry.features) {
      if (feature.memberPass === undefined) continue;
      const holder = await store.records.holderOf(feature.memberPass.record, groupId, feature.memberPass.identityOf(pass));
      if (holder !== null) return holder;
    }
    return null;
  };
  const supplierPassJoins = registry.features.flatMap((feature) => (feature.supplierPass === undefined ? [] : [feature.supplierPass]));
  if (supplierPassJoins.length > 1) throw new Error('two features declare a supplierPass: a supplier contact has one pass');
  const [supplierPassJoin] = supplierPassJoins;
  const supplierOf: SupplierOfPass = async (groupId, pass) => {
    if (supplierPassJoin === undefined) return null;
    const holder = await store.records.holderOf(supplierPassJoin.record, groupId, supplierPassJoin.identityOf(pass));
    const held = holder === null ? null : await store.records.get(supplierPassJoin.record, groupId, holder);
    if (holder === null || held === null || supplierPassJoin.expiresAtOf(held) <= clock()) return null;
    const contact = await store.projections.get(supplierPassJoin.contacts, groupId, holder);
    const supplierId = contact === undefined ? null : supplierPassJoin.supplierOf(contact);
    return supplierId === null ? null : { supplierContactId: SupplierContactId.parse(holder), supplierId };
  };
  const crewOf: CrewOfPass = async (groupId, pass) => {
    for (const feature of registry.features) {
      if (feature.crewPass === undefined) continue;
      const holder = await store.records.holderOf(feature.crewPass.record, groupId, feature.crewPass.identityOf(pass));
      if (holder !== null) return CrewMemberId.parse(holder);
    }
    return null;
  };
  /** The station a credential signs in as, and the outlet its row binds it to: only a login of the station's current series (D-026 shape addendum 8). */
  const signedInStation = async (groupId: GroupId, credential: string): Promise<{ stationId: StationId; outletId: OutletId | null } | null> => {
    const found = await stationLoginOf({ registry, store }, groupId, credential);
    return 'grant' in found && found.grant.login === 'current' ? { stationId: found.grant.stationId, outletId: found.grant.outletId } : null;
  };
  const stationOf: StationOfToken = async (groupId, token) => (await signedInStation(groupId, token))?.stationId ?? null;
  const stationsIn = async (groupId: GroupId) => {
    const found: { stationId: StationId; outletId: OutletId | null }[] = [];
    for (const feature of registry.features) {
      if (feature.stationPass === undefined) continue;
      for (const bound of await store.projections.list(feature.stationPass.projection, groupId, { limit: 500 })) found.push({ stationId: feature.stationPass.stationOf(bound), outletId: feature.stationPass.outletOf(bound) });
    }
    return found;
  };
  /** The station a login belongs to in a group, and the outlet the cloud's own row binds it to (station sync, fnb-pos docs/spec/station-sync.md 1.4). */
  const stationAt: StationAt = (groupId, login) => signedInStation(groupId, login);
  let checked: { readonly at: number; readonly revision: 'current' | 'older' } | undefined;
  let loggedOlderAt = -Infinity;
  const revisionOf = async (): Promise<'current' | 'older' | 'database down'> => {
    const at = performance.now();
    if (checked !== undefined && at - checked.at < REVISION_CHECK_MS) return checked.revision;
    const revisions = await store.revisions().catch(() => undefined);
    if (revisions === undefined) return 'database down';
    checked = { at, revision: revisions.mine === revisions.newest ? 'current' : 'older' };
    if (checked.revision === 'older' && at - loggedOlderAt >= OLDER_LOG_MS) {
      loggedOlderAt = at;
      process.stderr.write(`older revision serving: ${revisions.mine}, newest ${revisions.newest}\n`);
    }
    return checked.revision;
  };
  const passwordCost = passwordCostOf(config);
  const staff = staffAccounts({
    store,
    runtime,
    clock,
    commands: registry.staffAccounts()?.commands,
    staffList: registry.staffAccounts()?.projection,
    passwordCost,
    // A real cloud's store holds no hash below the floor; one that does was put there by something else and signs no one in.
    ...((config.environment === 'staging' || config.environment === 'production') && { refuseBelow: PASSWORD_FLOOR }),
    report: (problem) => {
      report(new Error(problem), 'staff sign-in');
    },
    ...(config.environment === 'local' && { minPasswordLength: LOCAL_MIN_PASSWORD_LENGTH }),
  });
  const app = new Hono();
  // Hono's own handler prints the whole error object; this one prints its Error Reporting line and answers the same 500.
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    process.stderr.write(`${errorReportLine(error, reporter, 'http', { method: c.req.method, route: routePath(c) })}\n`);
    return c.text('Internal Server Error', 500);
  });
  // A public slot's medium is embedded by the group's own hosts, another origin than the cloud's (http/media.ts); every other answer stays same-origin.
  app.use('*', except((c) => isPublicMediaRead(c.req.method, c.req.path), secureHeaders({ crossOriginEmbedderPolicy: false })));
  app.use('*', except((c) => !isPublicMediaRead(c.req.method, c.req.path), secureHeaders({ crossOriginEmbedderPolicy: false, crossOriginResourcePolicy: 'cross-origin' })));
  const isLargeCommand = isLargeCommandBody(registry);
  app.use('/api/*', except((c) => isMediaUpload(c.req.method, c.req.path) || isStationIngest(c.req.method, c.req.path) || isLargeCommand(c.req.method, c.req.path), bodyLimit({ maxSize: 64 * 1024 })));
  app.use('/api/g/:groupId/station/ingest', bodyLimit({ maxSize: INGEST_BODY_MOST_BYTES }));
  const directories = registry.features.flatMap((feature) => (feature.hostDirectory === undefined ? [] : [feature.hostDirectory]));
  if (directories.length > 1) throw new Error('two features declare a hostDirectory: a host has one directory');
  const [directory] = directories;
  mountHostRouting(app, {
    groupOf: cachedGroupOf(async (host) => {
      const held = directory === undefined ? undefined : await store.projections.get(directory.projection, ACROSS_GROUPS, host);
      return held === undefined || directory === undefined ? null : directory.groupOf(held);
    }, () => performance.now()),
    ...(config.productHosts !== undefined && { productHosts: new Set(config.productHosts.map((host) => host.toLowerCase())) }),
  });
  mountCrossSiteGuard(app, (refusal) => process.stderr.write(`cross-site request refused: ${refusal.method} ${refusal.route}, ${refusal.reason}\n`));
  // A group has one spelling, small letters; what is no group id at all is each route's to refuse.
  app.use('/api/g/:groupId/*', async (c, next) => {
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success || groupId.data === groupId.data.toLowerCase()) return next();
    const refusal = { outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is written in small letters' }] };
    // Bare and as `result`: the staff account routes answer an outcome, the command and query routes the CLI's envelope.
    return c.json({ ...refusal, result: refusal }, 400);
  });
  const healthOf = healthProbe(async () => {
    await sql`select 1`;
    return revisionOf();
  });
  app.get('/api/health', async (c) => {
    const revision = await healthOf();
    if (revision === 'database down') return c.json({ ok: false, database: 'down' }, 503);
    return c.json({ ok: true, database: 'up', revision, status: revision === 'older' ? 'degraded' : 'ok' });
  });
  const trust = { hops: config.trustProxyHops ?? 0, addresses: new Set(config.trustedProxyAddresses ?? []) };
  mountAddressRoute(app, trust);
  const onLimited = (route: string) => store.outcomes.countRejection('rate limited', route, clock());
  mountRateLimits(app, { routes: webhookLimits(), trust, counters: store.rateLimits, clock, onLimited });
  const firstOwnerKind = registry.staffAccounts()?.commands.addFirstOwner.kind;
  const opsRoutes = new Set([...registry.features.flatMap((feature) => Object.entries(feature.commands).flatMap(([kind, entry]) => (entry.command.ops === true && kind !== firstOwnerKind ? [`${feature.name}/${cliName(kind)}`] : []))), FIRST_OWNER_ROUTE]);
  const actorOf = authenticate({ sessions: devTokenSessions(config.staffDevToken), cookieSessions: staff.sessions, memberOf, supplierOf, crewOf, stationOf, ...(config.opsToken !== undefined && { ops: { token: config.opsToken, routes: opsRoutes } }) });
  const knownCallerOf = async (request: Request, group: string): Promise<string | null> => {
    const { headers } = request;
    if (!headers.has(STATION_HEADER) && !headers.has('authorization') && !(headers.get('cookie') ?? '').includes(`${STAFF_COOKIE}=`)) return null;
    const groupId = GroupId.safeParse(group);
    if (!groupId.success) return null;
    const caller = await actorOf(request, groupId.data);
    if ('refused' in caller) return null;
    if (caller.station !== undefined) return `station:${caller.station}`;
    return caller.actor.kind === 'staff' ? `staff:${caller.actor.staffId}` : null;
  };
  mountRateLimits(app, { routes: limited, trust, counters: store.rateLimits, clock, onLimited, knownCallerOf });
  mountClientErrorRoute(app, { report: (error) => process.stderr.write(`${clientErrorReportLine(error, reporter)}\n`), ...(config.sourceMapsDir !== undefined && { sourceMapsDir: config.sourceMapsDir }) });
  mountAuthRoutes(app, { staff, authenticate: actorOf, secureCookies: config.secureCookies ?? true, registry, environment: config.environment ?? 'test', onLimited, trust, pillarsOn: (groupId) => runtime.pillarsOn(groupId) });
  // Before the command routes, whose /api/g/:groupId/:feature/:command would take /station/sync and /station/ingest.
  mountStationSyncRoute(app, { registry, store, stationAt, stationsIn, authenticate: actorOf, clock });
  mountStationClaimRoute(app, { registry, store, runtime, clock });
  if (config.opsToken !== undefined) mountStoreRestoreNumberRoute(app, { store, opsToken: config.opsToken, clock });
  // A fixture registry keeps no upload aside: its cloud takes no upload.
  if (registry.stationUpload() !== undefined) mountStationIngestRoute(app, { registry, store, runtime, clock, ...(config.wakeDispatcher !== false && { ingested: wake }) });
  mountCommandRoutes(app, runtime, actorOf, store.records);
  mountOutcomeRoute(app, runtime, actorOf);
  mountQueryRoutes(app, runtime, actorOf, store.records);
  mountSeamsOffRoute(app, choice.filter(({ adapter }) => adapter === 'off').map(({ seam }) => seam.name));
  mountMediaRoutes(app, { registry, authenticate: actorOf, adapterOf: (seam) => adapters.get(seam), uuid: () => ids.eventId(), staffAccess: (groupId, staffId) => runtime.staffAccess(groupId, staffId), rowsFor: async (groupId, actor, feature, projection, query) => {
    const answer = await runtime.query(groupId, actor, feature, projection, query);
    return answer.outcome === 'rows' ? answer.rows : null;
  } });
  const runningAdapterOf: RunningAdapterOf = (seam) => {
    const chosen = choice.find((c) => c.seam.name === seam.name);
    return chosen === undefined ? undefined : { name: chosen.adapter, adapter: adapters.get(seam.name) };
  };
  mountDownloadRoutes(app, { downloads: registry.downloads(), adapterOf: runningAdapterOf, runtime, projections: store.projections, authenticate: actorOf, clock });
  mountWebhookRoutes(app, {
    webhooks: registry.webhooks(),
    adapterOf: runningAdapterOf,
    runtime,
    projections: store.projections,
    commandIdOf: (namespace, name) => ids.derivedCommandId(namespace, name),
    warn,
  });
  if (emulatorSet) mountEmulatorRoutes(app, emulatorSet, emulated);
  if (config.staticDir !== undefined) mountStatics(app, config.staticDir);
  // The 64 KB above is lifted by path for a command that declares a body size: no other route may share that path.
  refuseSharedLargeCommandPaths(app.routes, registry);

  const close = async (waitMs = config.stopBudgetMs ?? STOP_BUDGET_MS) => {
    if (!(await settlesWithin(processes.stop(), waitMs))) warn('dispatcher: still running when the database closes; the next instance retries what it left');
    await sql.end();
  };

  return { app, registry, runtime, dispatcher: processes, store, staff, memberOf, supplierOf, crewOf, stationOf, ...(emulatorSet && { emulators: emulatorSet }), close };
}

async function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, ms);
  });
  try {
    return await Promise.race([work.then(() => true, () => true), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * /api/health's answer, or 'database down' when the database does not answer
 * within HEALTH_TIMEOUT_MS. The process stays up while the database restarts
 * (the pool reconnects on its next query, the dispatcher's next poll resumes),
 * so the answer tells an uptime check a database that is down from a process
 * that is. Concurrent probes share one check (`select 1`, then the revision's)
 * until it settles, so a burst or flood of this public route holds at most one
 * query in the pool.
 */
function healthProbe(check: () => Promise<'current' | 'older' | 'database down'>): () => Promise<'current' | 'older' | 'database down'> {
  let asking: Promise<'current' | 'older' | 'database down'> | undefined;
  const ask = () =>
    (asking ??= check()
      .catch(() => 'database down' as const)
      .finally(() => {
        asking = undefined;
      }));
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'database down'>((resolve) => {
      timer = setTimeout(() => {
        resolve('database down');
      }, HEALTH_TIMEOUT_MS);
    });
    try {
      return await Promise.race([ask(), late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

const HEALTH_TIMEOUT_MS = 2_000;

function emulatorOf(set: Emulators | undefined, seam: AnySeam): unknown {
  const found = (set as Readonly<Record<string, unknown>> | undefined)?.[seam.name];
  if (found === undefined) throw new Error(`no emulator for the seam '${seam.name}' in seams/${seam.name}/emulator`);
  return found;
}

function realAdapterOf(seam: AnySeam, name: string, environment: Environment, env: Readonly<Record<string, string | undefined>>, runtime: AdapterRuntime): unknown {
  const settings = adapterSettings(seam, name, environment, env, runtime);
  if (!settings.ok) throw new Error(settings.problems.join('; '));
  return settings.adapter;
}

function adapterSettings(seam: AnySeam, name: string, environment: Environment, env: Readonly<Record<string, string | undefined>>, runtime?: AdapterRuntime): { readonly ok: true; readonly adapter: unknown } | { readonly ok: false; readonly problems: readonly string[] } {
  const variable = seamVariable(seam.name);
  const real = adaptersOf(seam)?.real ?? {};
  const adapter = real[name];
  if (adapter === undefined) return { ok: false, problems: [`${variable}=${name}: the ${seam.name} seam has no '${name}' adapter; ${variable} is emulator${Object.keys(real).map((n) => ` or ${n}`).join('')}`] };
  const runsIn = adapter.runsIn;
  if (runsIn !== undefined && !runsIn.environments.includes(environment))
    return { ok: false, problems: [`${variable}=${name} is refused when MAKAN_ENV=${environment}: ${runsIn.because}; only ${runsIn.environments.join(', ').replace(/, ([^,]*)$/, ' or $1')} may run it`] };
  const built = adapter.fromEnv(env, runtime);
  return built.ok ? built : { ok: false, problems: built.problems.map((problem) => (problem.startsWith('needs ') ? `${variable}=${name} ${problem}` : `${variable}=${name}: ${problem}`)) };
}

/**
 * Why a cloud refuses the staff dev token (audit CLD-02): it is an owner of
 * its group to whoever holds it, so it never runs on live, MAKAN_ENV=production
 * (tools/deploy/deploy.sh, the live case).
 */
export function devTokenRefusal(environment: Environment): string | undefined {
  return environment === 'production' ? 'STAFF_DEV_TOKEN is refused with MAKAN_ENV=production: staff sign in with their own accounts' : undefined;
}

const Env = z.object({
  MAKAN_ENV: z.enum(ENVIRONMENTS, { error: 'MAKAN_ENV is required: local, test, staging or production' }),
  DATABASE_URL: z.string().min(1).optional(),
  PGLITE_DIR: z.string().min(1).default('./.data'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(CONNECTION_LIMITS.pool),
  DB_LOCK_CONNECTIONS: z.coerce.number().int().min(1).max(50).default(CONNECTION_LIMITS.locks),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(0).default(TIME_LIMITS.statementMs),
  DB_LOCK_TIMEOUT_MS: z.coerce.number().int().min(0).default(TIME_LIMITS.lockMs),
  DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().min(0).default(TIME_LIMITS.idleInTransactionMs),
  IDENTITY_KEY_SECRET: z.string({ error: 'IDENTITY_KEY_SECRET is required' }).min(32, 'IDENTITY_KEY_SECRET must be at least 32 characters'),
  CARD_CODE_KEY_SECRET: z.string().min(32, 'CARD_CODE_KEY_SECRET must be at least 32 characters').optional(),
  CARD_CODE_KEY_ID: z.coerce.number().int().min(1).max(32767).default(1),
  STAFF_DEV_TOKEN: z.string().min(16, 'STAFF_DEV_TOKEN must be at least 16 characters').optional(),
  STAFF_DEV_GROUP: GroupId.optional(),
  /** The staff id the dev token acts as, an owner of STAFF_DEV_GROUP: named with the token, never the tests' fixture owner (audit CLD-02). */
  STAFF_DEV_ID: StaffId.optional(),
  PRODUCT_HOSTS: z.string().min(1).optional(),
  OPS_TOKEN: z.string().min(32, 'OPS_TOKEN must be at least 32 characters').optional(),
  COOKIE_SECURE: z.enum(['true', 'false'], { error: 'COOKIE_SECURE is true or false' }).default('true'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  TRUSTED_PROXY_ADDRESSES: z.string().min(1).optional(),
  STATIC_DIR: z.string().min(1).optional(),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
  DISPATCH_POLL_MS: z.coerce.number().int().positive().default(3_000),
  SHUTDOWN_BUDGET_MS: z.coerce.number().int().positive().default(SHUTDOWN_BUDGET_MS),
  REACT_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  K_REVISION: z.string().min(1).optional(),
  K_SERVICE: z.string().min(1).optional(),
});

const BUILT_COMMAND_CENTER = fileURLToPath(new URL('../../command-center/dist', import.meta.url));

function staticDirOf(value: string | undefined): { staticDir?: string } {
  if (value === 'none') return {};
  if (value !== undefined) return { staticDir: value };
  return existsSync(BUILT_COMMAND_CENTER) ? { staticDir: BUILT_COMMAND_CENTER } : {};
}

/** The built command center's source maps, written beside dist/ by its build (vite.config.ts `mapsBesideDist`), never inside it. */
const BUILT_SOURCE_MAPS = fileURLToPath(new URL('../../command-center/sourcemaps', import.meta.url));

function builtSourceMaps(): { sourceMapsDir?: string } {
  return existsSync(BUILT_SOURCE_MAPS) ? { sourceMapsDir: BUILT_SOURCE_MAPS } : {};
}

const OLD_CARD_CODE_KEY = /^CARD_CODE_KEY_SECRET_OLD_([1-9][0-9]{0,4})$/;

/**
 * The bearer code secrets the environment names: CARD_CODE_KEY_SECRET keys new codes under CARD_CODE_KEY_ID,
 * and each CARD_CODE_KEY_SECRET_OLD_<id> only reads the codes minted under that id. Undefined when none is set.
 */
function cardCodeKeysOf(secret: string | undefined, id: number, env: Readonly<Record<string, string | undefined>>, problems: string[]): BearerCodeKeys | undefined {
  const keys = new Map<number, Uint8Array>();
  for (const [name, value] of Object.entries(env)) {
    const old = OLD_CARD_CODE_KEY.exec(name)?.[1];
    if (old === undefined || value === undefined) continue;
    if (secret === undefined) problems.push(`${name} needs CARD_CODE_KEY_SECRET, the secret new codes are keyed with`);
    else if (Number(old) === id) problems.push(`${name} names key ${old}, which CARD_CODE_KEY_ID says is CARD_CODE_KEY_SECRET itself`);
    else if (value.length < 32) problems.push(`${name} must be at least 32 characters`);
    else keys.set(Number(old), new TextEncoder().encode(value));
  }
  if (secret === undefined) return undefined;
  keys.set(id, new TextEncoder().encode(secret));
  return { mintWith: id, keys };
}

export type ParsedEnv =
  | { readonly ok: true; readonly config: CloudConfig; readonly server: { readonly port: number; readonly pollMs: number; readonly shutdownMs: number } }
  | { readonly ok: false; readonly problems: readonly string[] };

/** The environment as a cloud configuration, or every problem with it at once. */
export function fromProcessEnv(env: Readonly<Record<string, string | undefined>>): ParsedEnv {
  const parsed = Env.safeParse(env);
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((issue) => issue.message) };
  const e = parsed.data;
  const problems: string[] = [];
  const adapters: Record<string, string> = {};
  for (const seam of cloudSeams(features)) {
    const name = env[seamVariable(seam.name)] ?? defaultAdapter(e.MAKAN_ENV, seam);
    adapters[seam.name] = name;
    const refusal = name === 'emulator' ? emulatorRefusal(e.MAKAN_ENV, seam) : undefined;
    if (refusal !== undefined) problems.push(refusal);
    const settings = name === 'emulator' ? undefined : adapterSettings(seam, name, e.MAKAN_ENV, env);
    if (settings?.ok === false) problems.push(...settings.problems);
  }
  if (e.TRUSTED_PROXY_ADDRESSES !== undefined && e.TRUST_PROXY_HOPS === 0) problems.push('TRUSTED_PROXY_ADDRESSES needs TRUST_PROXY_HOPS: with no proxy trusted, X-Forwarded-For is never read');
  if (e.STAFF_DEV_TOKEN !== undefined && e.STAFF_DEV_GROUP === undefined) problems.push('STAFF_DEV_TOKEN needs STAFF_DEV_GROUP, the one group the token is an owner of');
  if (e.STAFF_DEV_TOKEN !== undefined && e.STAFF_DEV_ID === undefined) problems.push('STAFF_DEV_TOKEN needs STAFF_DEV_ID, the staff id the token acts as');
  const devTokenProblem = e.STAFF_DEV_TOKEN === undefined ? undefined : devTokenRefusal(e.MAKAN_ENV);
  if (devTokenProblem !== undefined) problems.push(devTokenProblem);
  const cardCodeKeys = cardCodeKeysOf(e.CARD_CODE_KEY_SECRET, e.CARD_CODE_KEY_ID, env, problems);
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    config: {
      environment: e.MAKAN_ENV,
      ...(e.DATABASE_URL !== undefined && { databaseUrl: e.DATABASE_URL }),
      connectionLimits: { pool: e.DB_POOL_MAX, locks: e.DB_LOCK_CONNECTIONS },
      timeLimits: { statementMs: e.DB_STATEMENT_TIMEOUT_MS, lockMs: e.DB_LOCK_TIMEOUT_MS, idleInTransactionMs: e.DB_IDLE_IN_TRANSACTION_TIMEOUT_MS },
      ...(e.PGLITE_DIR !== 'memory' && { dataDir: e.PGLITE_DIR }),
      ...(e.K_REVISION !== undefined && { revision: e.K_REVISION }),
      ...(e.K_SERVICE !== undefined && { service: e.K_SERVICE }),
      adapters,
      adapterEnv: env,
      identityKeySecret: new TextEncoder().encode(e.IDENTITY_KEY_SECRET),
      ...(cardCodeKeys !== undefined && { cardCodeKeys }),
      ...(e.STAFF_DEV_TOKEN !== undefined && e.STAFF_DEV_GROUP !== undefined && e.STAFF_DEV_ID !== undefined && { staffDevToken: { token: e.STAFF_DEV_TOKEN, staffId: e.STAFF_DEV_ID, groupId: e.STAFF_DEV_GROUP } }),
      ...(e.OPS_TOKEN !== undefined && { opsToken: e.OPS_TOKEN }),
      ...(e.PRODUCT_HOSTS !== undefined && { productHosts: e.PRODUCT_HOSTS.split(',').map((host) => host.trim()).filter((host) => host !== '') }),
      reactTimeoutMs: e.REACT_TIMEOUT_MS,
      secureCookies: e.COOKIE_SECURE === 'true',
      trustProxyHops: e.TRUST_PROXY_HOPS,
      ...(e.TRUSTED_PROXY_ADDRESSES !== undefined && { trustedProxyAddresses: e.TRUSTED_PROXY_ADDRESSES.split(',').map((address) => address.trim()).filter((address) => address !== '') }),
      ...staticDirOf(e.STATIC_DIR),
      ...builtSourceMaps(),
    },
    server: { port: e.PORT, pollMs: e.DISPATCH_POLL_MS, shutdownMs: e.SHUTDOWN_BUDGET_MS },
  };
}

/**
 * Serves the cloud on `server.port` (0 for any free port) and runs its
 * dispatcher until SIGINT or SIGTERM; answers the port it listens on, or
 * rejects with the listen error (EADDRINUSE) having started nothing.
 *
 * On the signal the HTTP drain and the dispatcher stop run side by side
 * within `shutdownMs` (default SHUTDOWN_BUDGET_MS). At its end the requests
 * still open are cut, the database ends whatever the dispatcher is doing
 * (within END_BUDGET_MS more), each cut is logged, and the process exits.
 */
export function serveCloud(cloud: Cloud, server: { readonly port: number; readonly pollMs: number; readonly shutdownMs?: number }): Promise<number> {
  return new Promise((resolve, reject) => {
    const http = serve({ fetch: cloud.app.fetch, port: server.port }, (info) => {
      http.off('error', reject);
      cloud.dispatcher.start(server.pollMs);
      const shutdown = async () => {
        const budgetMs = server.shutdownMs ?? SHUTDOWN_BUDGET_MS;
        const drained = new Promise<void>((resolveDrain) => {
          http.close(() => {
            resolveDrain();
          });
        });
        const stopped = cloud.dispatcher.stop();
        await settlesWithin(Promise.all([drained, stopped]), budgetMs);
        if (!(await settlesWithin(drained, 0))) {
          process.stderr.write(`shutdown: ${String(budgetMs)} ms after the signal, requests still open are cut\n`);
          if (http instanceof Server) http.closeAllConnections();
        }
        if (!(await settlesWithin(cloud.close(0), END_BUDGET_MS))) {
          process.stderr.write(`shutdown: the database did not end within ${String(END_BUDGET_MS)} ms; exiting with queries still open\n`);
        }
        process.exit(0);
      };
      process.once('SIGINT', () => void shutdown());
      process.once('SIGTERM', () => void shutdown());
      resolve(info.port);
    });
    http.once('error', reject);
  });
}

const ROUND_TRIP_READS = 20;

/**
 * The database round trip as this instance sees it: `reads` one-row reads in
 * a row (a group lookup by primary key, so the time is the trip, not the
 * work), after one to warm the connection. Every command holds its group's
 * lock for about one trip per query, so this number sets how many commands a
 * group answers a second (efficiency audit, 2026-10-30).
 */
async function roundTrip(store: Store, reads: number): Promise<{ readonly p50: number; readonly max: number }> {
  const nobody = GroupId.parse('00000000-0000-7000-8000-000000000000');
  await store.groups.exists(nobody);
  const times: number[] = [];
  for (let at = 0; at < reads; at += 1) {
    const start = performance.now();
    await store.groups.exists(nobody);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return { p50: times[Math.floor(times.length / 2)] ?? 0, max: times.at(-1) ?? 0 };
}

if (import.meta.main) {
  const parsed = fromProcessEnv(process.env);
  if (!parsed.ok) {
    for (const problem of parsed.problems) console.error(`makan-cloud: ${problem}`);
    process.exit(2);
  }
  const { config, server } = parsed;
  reportCrashes(reporterOf(config));
  const cloud = await buildCloud(config);
  const port = await serveCloud(cloud, server);
  const store = config.databaseUrl === undefined ? `PGlite (${config.dataDir ?? 'memory'})` : 'Postgres';
  console.log(
    `makan-cloud on http://localhost:${String(port)}; MAKAN_ENV ${config.environment ?? 'test'}; store ${store}; adapters ${adapterChoice(config.registry ?? features, config.environment ?? 'test', config.adapters).map(({ seam, adapter }) => `${seam.name} ${adapter}`).join(', ')}${config.staffDevToken ? '; staff dev token on' : ''}; command center ${config.staticDir ?? 'not built'}`,
  );
  await roundTrip(cloud.store, ROUND_TRIP_READS).then(
    (trip) => {
      console.log(`makan-cloud: database round trip p50 ${trip.p50.toFixed(2)} ms, max ${trip.max.toFixed(2)} ms over ${String(ROUND_TRIP_READS)} reads`);
    },
    (error: unknown) => {
      process.stderr.write(`${errorReportLine(error, reporterOf(config), 'makan-cloud: database round trip not measured')}\n`);
    },
  );
}
