import { useSyncExternalStore } from 'react';
import type { AnyFeature, ClaimAnswer, ClaimRequest, RowOf } from '@makan/contracts';
import type { CliEnvelope, Identity, MediaSlotView, WireOutcome } from '@makan/cloud';
import type { Environment } from '@makan/contracts/client';
import { noteStep } from './trail.ts';

/**
 * The browser's client for the cloud: the derived command and query routes,
 * and staff sign-in. The page never builds a URL beyond these. `@makan/cloud`
 * is imported for its types only (rule R08).
 * The one file in the app that calls `fetch`.
 *
 * A command id is minted per tap and kept for the retry (`newCommandId`, held
 * by the caller until an answer arrives), so a double tap or a dropped
 * connection never issues a command twice.
 *
 * `command` and `show` ride out a restart of the cloud or its database: a
 * call that gets no answer we understand (no connection, a gateway error
 * without an envelope, or for a command COMMAND_ATTEMPT_TIMEOUT_MS with
 * nothing back) is sent again, a command under the same command id, after
 * 0.5, 1, 2, 4, then every 8 s, for up to RETRY_FOR_MS. A read has no
 * per-attempt timeout: a slow one completes rather than being run again. The cloud answers a repeated command id from its
 * outcome log, so a retry of a command that did land is not a second one.
 * While any call waits to retry, `useRetrying` says so and the page shows
 * the kit's `Reconnecting` line, which says more once a call has waited
 * STILL_TRYING_AFTER_MS; past RETRY_FOR_MS the call throws Unanswered and the
 * page says why (strings.ts `sayNoAnswer`): no connection, which the person
 * can fix, or a fault on our side, which they cannot. A 5xx is never said
 * as their connection.
 */

/** Why a call got no answer: the request never reached the cloud (`no connection`), or the cloud answered with nothing we understand, a 5xx (`our side`). */
export type NoAnswer = 'no connection' | 'our side';

/** The cloud could not be reached, or did not answer with something we understand; `why` picks the words. */
export class Unanswered extends Error {
  override readonly name = 'Unanswered';
  readonly why: NoAnswer;

  constructor(message: string, why: NoAnswer) {
    super(message);
    this.why = why;
  }
}

export type { WireOutcome };

const jsonHeaders = { 'content-type': 'application/json' };

/** One call to the cloud at `path`; `route` is its pattern (`/api/g/:groupId/crm/join`), all the page error trail keeps of it (trail.ts). */
async function call(path: string, route: string, init?: RequestInit, timeoutMs?: number): Promise<Response> {
  const method = init?.method ?? 'GET';
  try {
    const response = await fetch(path, { ...init, credentials: 'same-origin', ...(timeoutMs !== undefined && { signal: AbortSignal.timeout(timeoutMs) }) });
    noteStep({ kind: 'api', method, route, status: response.status });
    return response;
  } catch (error) {
    noteStep({ kind: 'api', method, route, status: 0 });
    throw new Unanswered(error instanceof Error ? error.message : String(error), 'no connection');
  }
}

/** How long a command or a read keeps trying before it throws Unanswered: a database restart or a Cloud SQL maintenance takes under a minute. */
export const RETRY_FOR_MS = 60_000;
/** One command attempt with nothing back by then counts as unanswered and is sent again. */
const COMMAND_ATTEMPT_TIMEOUT_MS = 30_000;
const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000] as const;

/** A call that has waited this long to be answered is said in more words (the kit's `Reconnecting` line). */
export const STILL_TRYING_AFTER_MS = 8_000;

/** The calls waiting to retry, as the kit's `Reconnecting` line says them: why the newest got no answer, and whether any has waited STILL_TRYING_AFTER_MS. */
export interface Retrying {
  readonly why: NoAnswer;
  readonly slow: boolean;
}

interface Wait {
  why: NoAnswer;
  slow: boolean;
}

const waits = new Set<Wait>();
let retryingNow: Retrying | null = null;
const listeners = new Set<() => void>();

/** Holds what the waiting calls now say; the same as before changes nothing, so no page draws again for it. */
function waitsChanged(): void {
  const all = [...waits];
  const newest = all.at(-1);
  const next = newest === undefined ? null : { why: newest.why, slow: all.some((wait) => wait.slow) };
  if (next?.why === retryingNow?.why && next?.slow === retryingNow?.slow) return;
  retryingNow = next;
  for (const listener of listeners) listener();
}

/** The calls waiting to retry, or null while none does: what the kit's `Reconnecting` line shows. */
export function useRetrying(): Retrying | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => retryingNow,
    () => null,
  );
}

async function retrying<T>(attempt: () => Promise<T>): Promise<T> {
  const started = Date.now();
  let waited: Wait | undefined;
  let slow: ReturnType<typeof setTimeout> | undefined;
  try {
    for (let tries = 0; ; tries += 1) {
      try {
        return await attempt();
      } catch (error) {
        const wait = BACKOFF_MS[Math.min(tries, BACKOFF_MS.length - 1)] ?? 8_000;
        if (!(error instanceof Unanswered) || Date.now() - started + wait > RETRY_FOR_MS) throw error;
        if (waited === undefined) {
          const first: Wait = { why: error.why, slow: false };
          waited = first;
          waits.add(first);
          slow = setTimeout(() => {
            first.slow = true;
            waitsChanged();
          }, STILL_TRYING_AFTER_MS);
        }
        waited.why = error.why;
        waitsChanged();
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  } finally {
    clearTimeout(slow);
    if (waited !== undefined) {
      waits.delete(waited);
      waitsChanged();
    }
  }
}

async function outcomeOf(response: Response): Promise<WireOutcome> {
  const body = (await response.json().catch(() => undefined)) as Partial<CliEnvelope> | undefined;
  if (body?.result === undefined) throw new Unanswered(`the cloud answered ${String(response.status)} without an envelope`, 'our side');
  return body.result;
}

/** Who a call is from when it is not the page's session: the member holding this member pass. */
export interface AsMember {
  readonly pass: string;
}

/** Who a call is from when it is a crew member on their own phone: the crew member holding this crew pass. */
export interface AsCrew {
  readonly crewPass: string;
}

/** The bound station a call comes through: staff signed in on a cashier station, or a voucher station by itself. */
export interface AtStation {
  readonly station: string;
}

/** Who a call is from on the supplier portal: the supplier contact whose browser holds this supplier pass. */
export interface AsSupplier {
  readonly supplierPass: string;
}

/** Who a call is from when it is not the page's staff session. */
export type CallerAs = AsMember | AsCrew | AtStation | AsSupplier;

const asHeaders = (as?: CallerAs): Record<string, string> => {
  if (as === undefined) return {};
  if ('pass' in as) return { authorization: `Pass ${as.pass}` };
  if ('crewPass' in as) return { authorization: `Crew ${as.crewPass}` };
  if ('supplierPass' in as) return { authorization: `SupplierPass ${as.supplierPass}` };
  return { station: as.station };
};

/** POST /api/g/:groupId/:feature/:command with the tap's command id, retried under it until answered (RETRY_FOR_MS). */
export function command(groupId: string, feature: string, name: string, body: unknown, commandId: string, as?: CallerAs): Promise<WireOutcome> {
  const init = { method: 'POST', headers: { ...jsonHeaders, 'command-id': commandId, ...asHeaders(as) }, body: JSON.stringify(body) };
  return retrying(async () => outcomeOf(await call(`/api/g/${encodeURIComponent(groupId)}/${feature}/${name}`, `/api/g/:groupId/${feature}/${name}`, init, COMMAND_ATTEMPT_TIMEOUT_MS)));
}

/** A new staff account as the Staff page fills it in: its sign-in, its role, and the outlets or warehouses the role holds. */
export interface NewStaffAccount {
  readonly email: string;
  readonly password: string;
  readonly role: SignedIn['role'];
  readonly outletIds: readonly string[];
  readonly stockLocationIds: readonly string[];
}

/** What adding an account answered: the account, the staff decider's refusal (or `email taken`), a sign-in or role that may not, or an email or password the cloud turned away. */
export type AddedAccount =
  | { readonly outcome: 'added'; readonly staffId: string }
  | { readonly outcome: 'refused'; readonly refusal: string }
  | { readonly outcome: 'unauthenticated' | 'not allowed' | 'invalid' };

/** POST /api/g/:groupId/staff-accounts, sent once: a second try of an add that did land would answer `email taken`, so a call with no answer throws Unanswered and the page says so. */
export async function addStaffAccount(groupId: string, account: NewStaffAccount): Promise<AddedAccount> {
  const response = await call(`/api/g/${encodeURIComponent(groupId)}/staff-accounts`, '/api/g/:groupId/staff-accounts', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(account) }, COMMAND_ATTEMPT_TIMEOUT_MS);
  if (response.status >= 500) throw new Unanswered(`adding an account answered ${String(response.status)}`, 'our side');
  const body = (await response.json().catch(() => undefined)) as { readonly outcome?: string; readonly staffId?: string; readonly refusal?: string } | undefined;
  if (body?.outcome === 'added' && body.staffId !== undefined) return { outcome: 'added', staffId: body.staffId };
  if (body?.outcome === 'refused' && body.refusal !== undefined) return { outcome: 'refused', refusal: body.refusal };
  if (response.status === 401) return { outcome: 'unauthenticated' };
  if (response.status === 403) return { outcome: 'not allowed' };
  if (response.status === 400) return { outcome: 'invalid' };
  throw new Unanswered(`adding an account answered ${String(response.status)}`, 'our side');
}

/** One account as the staff accounts list answers it: its sign-in email, and when it ended, or null while it is live. */
export interface ListedAccount {
  readonly staffId: string;
  readonly email: string;
  readonly endedAt: string | null;
}

/** GET /api/g/:groupId/staff-accounts, retried until answered (RETRY_FOR_MS): every account of the group with its email, for an owner or an operations manager; a role that may not, or a session that ended, throws SignedOut. */
export async function staffAccounts(groupId: string): Promise<readonly ListedAccount[]> {
  return retrying(async () => {
    const response = await call(`/api/g/${encodeURIComponent(groupId)}/staff-accounts`, '/api/g/:groupId/staff-accounts');
    if (response.status === 401 || response.status === 403) throw new SignedOut(`the staff accounts list answered ${String(response.status)}`);
    if (response.status !== 200) throw new Unanswered(`the staff accounts list answered ${String(response.status)}`, 'our side');
    const body = (await response.json().catch(() => undefined)) as { readonly accounts?: readonly ListedAccount[] } | undefined;
    if (body?.accounts === undefined) throw new Unanswered('the staff accounts list answered no accounts', 'our side');
    return body.accounts;
  });
}

/** A projection the feature's manifest declares, by name. */
export type ProjectionName<F extends AnyFeature> = F['projections'][number]['name'];

/** One row of a projection as a read answers it: the manifest's row, with the masked identity the cloud joins onto a row that names a person (cloud/src/http/queries.ts). */
export type ShownRow<F extends AnyFeature, P extends ProjectionName<F>> = RowOf<Extract<F['projections'][number], { readonly name: P }>> & { readonly identity?: Identity };

/** A read's answer: the projection's rows, or why there are none. */
export type Shown<Row> = Exclude<WireOutcome, { readonly outcome: 'rows' }> | { readonly outcome: 'rows'; readonly rows: readonly Row[] };

/** A read's query: the projection's fields, and `limit` and `after` to page. */
export type ShowQuery = Readonly<Record<string, string | number | undefined>>;

/** Reads one feature's projections, typed by its manifest: only a declared projection compiles, and its rows are that projection's row. */
export interface Reader<F extends AnyFeature> {
  /** The feature it reads, as its manifest names it. */
  readonly feature: F['name'];
  /** GET /api/g/:groupId/:feature/show/:projection?field=value, retried until answered (RETRY_FOR_MS). */
  show<P extends ProjectionName<F>>(groupId: string, projection: P, query?: ShowQuery, as?: CallerAs): Promise<Shown<ShownRow<F, P>>>;
  /** Whether the signed-in staff may list this projection in full: a page hides the lists it may not. */
  canList(staff: SignedIn | null, projection: ProjectionName<F>): boolean;
}

/**
 * The reader of a feature's projections. The page names the feature by its
 * manifest's type (`reader<typeof feature>('crm')`, the manifest imported
 * with `import type`, so the bundle holds no zod: R21), and the rows it gets
 * back are the manifest's: a renamed projection or a changed row field
 * fails tsc, not the page (E13). The cloud's rows are trusted to be the
 * projection's here, the one place a page's read meets the wire.
 */
export function reader<F extends AnyFeature>(feature: F['name']): Reader<F> {
  return {
    feature,
    canList: (staff, projection) => canList(staff, feature, projection),
    show: <P extends ProjectionName<F>>(groupId: string, projection: P, query: ShowQuery = {}, as?: CallerAs) => {
      const params = new URLSearchParams();
      for (const [field, value] of Object.entries(query)) if (value !== undefined) params.set(field, String(value));
      const search = params.size > 0 ? `?${params.toString()}` : '';
      const route = `/api/g/:groupId/${feature}/show/${projection}`;
      return retrying(async () => outcomeOf(await call(`/api/g/${encodeURIComponent(groupId)}/${feature}/show/${projection}${search}`, route, { headers: asHeaders(as) }))) as Promise<Shown<ShownRow<F, P>>>;
    },
  };
}

/** The staff session ended, or this role may not read it: the page asks to sign in (or says so). */
export class SignedOut extends Error {
  override readonly name = 'SignedOut';
}

/** A read's rows; a signed-out or not-allowed answer throws SignedOut, any other answer an Error naming it. */
export function rowsOf<Row>(answer: Shown<Row>): readonly Row[] {
  if (answer.outcome === 'rows') return answer.rows;
  if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') throw new SignedOut(`the query answered '${answer.outcome}'`);
  throw new Error(`the query answered '${answer.outcome}'`);
}

/** What `uploadMedia` answers: the stored medium's id, or why the cloud refused it (HTTP status). */
export type MediaUpload = { readonly ok: true; readonly mediaId: string; readonly contentType: string; readonly bytes: number } | { readonly ok: false; readonly status: number };

/** POST /api/g/:groupId/:feature/media/:slot with the raw bytes, as the page's staff session or as `as` (a stock station into a slot it may upload to): the cloud checks the type and the size (cloud/src/http/media.ts). */
export async function uploadMedia(groupId: string, feature: string, slot: string, media: Blob, as?: CallerAs): Promise<MediaUpload> {
  const response = await call(`/api/g/${encodeURIComponent(groupId)}/${feature}/media/${encodeURIComponent(slot)}`, `/api/g/:groupId/${feature}/media/:slot`, { method: 'POST', headers: { 'content-type': media.type, ...asHeaders(as) }, body: media });
  if (response.status !== 201) return { ok: false, status: response.status };
  const body = (await response.json().catch(() => undefined)) as { mediaId?: string; contentType?: string; bytes?: number } | undefined;
  if (body?.mediaId === undefined) throw new Unanswered('the upload answered without a media id', 'our side');
  return { ok: true, mediaId: body.mediaId, contentType: body.contentType ?? media.type, bytes: body.bytes ?? media.size };
}

/** What `takeDownload` answers: the file, named as the cloud's content-disposition names it, or the cloud's refusal with its detail (409), or the HTTP status of any other answer. */
export type TakenDownload =
  | { readonly ok: true; readonly name: string; readonly type: string; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly status: number; readonly refusal?: string; readonly detail?: Readonly<Record<string, unknown>> };

/** GET /api/g/:groupId/:feature/download/:name with its query: a feature's download as the cloud renders it (cloud/src/http/downloads.ts), named `fallback` where the answer names no file. */
export async function takeDownload(groupId: string, feature: string, name: string, query: Readonly<Record<string, string>>, fallback: string): Promise<TakenDownload> {
  const search = new URLSearchParams(query).toString();
  const response = await call(`/api/g/${encodeURIComponent(groupId)}/${feature}/download/${encodeURIComponent(name)}?${search}`, `/api/g/:groupId/${feature}/download/${name}`);
  if (response.ok) {
    const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? fallback;
    return { ok: true, name: named, type: response.headers.get('content-type') ?? 'application/octet-stream', bytes: new Uint8Array(await response.arrayBuffer()) };
  }
  if (response.status !== 409) return { ok: false, status: response.status };
  const body = (await response.json().catch(() => undefined)) as { result?: { refusal?: string; detail?: Readonly<Record<string, unknown>> } } | undefined;
  return { ok: false, status: 409, ...(body?.result?.refusal !== undefined && { refusal: body.result.refusal }), ...(body?.result?.detail !== undefined && { detail: body.result.detail }) };
}

/** A single media slot as the cloud lists it from the registry (GET /api/media-slots, cloud/src/http/media.ts). */
export type { MediaSlotView };

/** Every feature's single media slots: what the Pictures page lists. The same for every group, read by anyone. */
export async function mediaSlots(): Promise<readonly MediaSlotView[]> {
  const response = await call('/api/media-slots', '/api/media-slots');
  if (!response.ok) throw new Unanswered(`the media slots answered ${String(response.status)}`, 'our side');
  const body = (await response.json().catch(() => undefined)) as { slots?: readonly MediaSlotView[] } | undefined;
  if (body?.slots === undefined) throw new Unanswered('the media slots answered without slots', 'our side');
  return body.slots;
}

/** The seams the cloud runs `off`, by their declared names (GET /api/seams-off, cloud/src/http/seams-off.ts). The same for every group, read by anyone. */
export async function seamsOff(): Promise<readonly string[]> {
  const response = await call('/api/seams-off', '/api/seams-off');
  if (!response.ok) throw new Unanswered(`the seams off answered ${String(response.status)}`, 'our side');
  const body = (await response.json().catch(() => undefined)) as { seams?: readonly string[] } | undefined;
  if (body?.seams === undefined) throw new Unanswered('the seams off answered without seams', 'our side');
  return body.seams;
}

/** Where anyone's browser reads a public slot's medium (an offer's picture): an <img> src, no sign-in. */
export function publicMediaUrl(groupId: string, feature: string, slot: string, mediaId: string): string {
  return `/api/g/${encodeURIComponent(groupId)}/${feature}/media/${encodeURIComponent(slot)}/${encodeURIComponent(mediaId)}`;
}

/** Where a manager's browser reads a stored medium: an <img> or <video> src (the cloud answers the bytes, or redirects to a short-lived link). */
export function mediaUrl(groupId: string, feature: string, mediaId: string): string {
  return `/api/g/${encodeURIComponent(groupId)}/${feature}/media/${encodeURIComponent(mediaId)}`;
}

export interface SignedIn {
  readonly staffId: string;
  readonly email: string;
  readonly groupId: string;
  readonly role: 'owner' | 'operations-manager' | 'outlet-manager' | 'warehouse-manager';
  /** Where the cloud runs (MAKAN_ENV). */
  readonly environment: Environment;
  /** The features the group's edition runs: the pages of any other are hidden. Absent from a cloud before editions, which runs every feature. */
  readonly features?: readonly string[];
  /** The `<feature>/<command>` routes this role may issue, from the session: a page offers only those. */
  readonly commands: readonly string[];
  /** The `<feature>/<projection>` this role may list in full; another it reads only by naming one row, or not at all. */
  readonly lists: readonly string[];
}

/** Whether the signed-in staff may issue this command (its route name, like `end-campaign`): a page hides what it may not. */
export const canIssue = (staff: SignedIn | null, feature: string, command: string): boolean => staff !== null && staff.commands.includes(`${feature}/${command}`);

/** Whether the group's edition runs this feature (a page's or a section's; undefined for the shell's own): a page of one it does not run is hidden. True while no one is signed in, as the pages a session decides are. */
export const runsFeature = (staff: SignedIn | null, feature: string | undefined): boolean => feature === undefined || staff?.features === undefined || staff.features.includes(feature);

/** Whether the signed-in staff may list this projection in full: a page hides the lists it may not. */
export const canList = (staff: SignedIn | null, feature: string, projection: string): boolean => staff !== null && staff.lists.includes(`${feature}/${projection}`);

export type SignInAnswer = { readonly ok: true; readonly staff: SignedIn } | { readonly ok: false; readonly reason: 'wrong' } | { readonly ok: false; readonly reason: 'rate limited'; readonly retryAfterSeconds: number };

export async function signIn(email: string, password: string): Promise<SignInAnswer> {
  const response = await call('/api/auth/sign-in', '/api/auth/sign-in', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ email, password }) });
  if (response.status === 429) {
    const outcome = await outcomeOf(response);
    return { ok: false, reason: 'rate limited', retryAfterSeconds: outcome.outcome === 'rate limited' ? outcome.retryAfterSeconds : 60 };
  }
  if (response.status === 401) return { ok: false, reason: 'wrong' };
  const body = (await response.json().catch(() => undefined)) as { staff?: SignedIn } | undefined;
  if (!response.ok || body?.staff === undefined) throw new Unanswered(`sign-in answered ${String(response.status)}`, 'our side');
  remember(true);
  held({ state: 'signed in', staff: body.staff });
  return { ok: true, staff: body.staff };
}

export async function signOut(): Promise<void> {
  await call('/api/auth/sign-out', '/api/auth/sign-out', { method: 'POST', headers: jsonHeaders });
  remember(false);
  held({ state: 'reading' });
}

/** The signed-in staff, or null. */
export async function currentStaff(): Promise<SignedIn | null> {
  const response = await call('/api/auth/session', '/api/auth/session');
  if (response.status === 401) {
    remember(false);
    held({ state: 'signed out' });
    return null;
  }
  const body = (await response.json().catch(() => undefined)) as { staff?: SignedIn } | undefined;
  if (!response.ok || body?.staff === undefined) throw new Unanswered(`session answered ${String(response.status)}`, 'our side');
  remember(true);
  held({ state: 'signed in', staff: body.staff });
  return body.staff;
}

/**
 * The staff session as this tab last heard it: read once, then kept while
 * pages change, so moving between staff pages never waits on it again.
 * Every answer about it (sign-in, sign-out, each currentStaff) updates it;
 * `readStaffSession` asks again in the background.
 */
export type StaffSession = { readonly state: 'reading' } | { readonly state: 'signed out' } | { readonly state: 'offline'; readonly why: NoAnswer } | { readonly state: 'signed in'; readonly staff: SignedIn };

let session: StaffSession = { state: 'reading' };
const sessionListeners = new Set<() => void>();

const sameStaff = (a: SignedIn, b: SignedIn): boolean =>
  a.staffId === b.staffId && a.email === b.email && a.groupId === b.groupId && a.role === b.role && a.environment === b.environment && a.features?.join() === b.features?.join() && a.commands.join() === b.commands.join() && a.lists.join() === b.lists.join();

/** Holds the session; an answer that says what is already held changes nothing, so no page draws again for it. */
function held(next: StaffSession): void {
  const same = next.state === 'signed in' ? session.state === 'signed in' && sameStaff(next.staff, session.staff) : next.state === 'offline' ? session.state === 'offline' && next.why === session.why : next.state === session.state;
  if (same) return;
  session = next;
  for (const listener of sessionListeners) listener();
}

export function useStaffSession(): StaffSession {
  return useSyncExternalStore(
    (listener) => {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    () => session,
    () => session,
  );
}

/** Calls `heard` with each session held from now on, until the returned function is called: what the kit keeps per person (shown.ts) hears a session end. */
export function watchStaffSession(heard: (now: StaffSession) => void): () => void {
  const listener = () => {
    heard(session);
  };
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

/** Asks the cloud for the session again, answering it as now held (useStaffSession hears it too). Unreachable, a session already held is kept: the page stays, and its own calls say offline. */
export async function readStaffSession(): Promise<StaffSession> {
  try {
    await currentStaff();
  } catch (error) {
    if (!(error instanceof Unanswered)) throw error;
    if (session.state !== 'signed in') held({ state: 'offline', why: error.why });
  }
  return session;
}

/**
 * Where this browser notes that staff signed in on it. The session cookie is
 * httpOnly, so a page cannot see it; without this note every customer page
 * would ask the cloud for a staff session and get a 401.
 */
const STAFF_HERE = 'makan.staff-here';

/** Whether staff signed in on this browser and have not been seen signed out since: only then is a staff session worth asking for. Without storage, it cannot tell, so it says yes. */
export function staffSignedInHere(): boolean {
  try {
    return localStorage.getItem(STAFF_HERE) !== null;
  } catch {
    return true;
  }
}

function remember(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(STAFF_HERE, '1');
    else localStorage.removeItem(STAFF_HERE);
  } catch {
    // No storage: staffSignedInHere says yes, so nothing is lost.
  }
}

/**
 * A UUIDv7 (the runtime refuses any other command id): 48 bits of
 * milliseconds, version 7, the variant, the rest random. `getRandomValues`
 * works on plain http too, where `randomUUID` does not.
 */
export function newCommandId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A member pass for this browser: 32 random bytes as base64url (43 characters), made here and sent once; the cloud keeps only its hash. */
/** A fresh secret for a member pass or a station binding token: 32 random bytes, base64url. */
export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * POST /api/station/claim (cloud/src/http/station-claim.ts): a device with no
 * binding asks whether a manager's scan of its pairing QR bound it. One ask,
 * never retried here: the device asks again on its own beat. Its answer is
 * the cloud's, read through the contract (`ClaimAnswer`) by the caller.
 */
export async function claimStation(request: ClaimRequest): Promise<ClaimAnswer | Unanswered> {
  let response: Response;
  try {
    response = await call('/api/station/claim', '/api/station/claim', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(request) });
  } catch (error) {
    if (error instanceof Unanswered) return error;
    throw error;
  }
  if (response.status >= 500) return new Unanswered(`the cloud answered ${String(response.status)}`, 'our side');
  if (response.status === 429) return { claim: 'too many tries', retryAfterSeconds: Math.max(1, Number(response.headers.get('retry-after')) || 60) };
  if (!response.ok) return { claim: 'pairing QR not valid' };
  return (await response.json()) as ClaimAnswer;
}

/** GET /api/host: the group whose own host this page opened on, or null on the product's (cloud/src/http/hosts.ts). */
export async function hostGroupOf(): Promise<string | null> {
  const response = await call('/api/host', '/api/host');
  const body = (await response.json().catch(() => undefined)) as { groupId?: string | null } | undefined;
  return response.ok ? (body?.groupId ?? null) : null;
}

/**
 * POST /api/client-errors: one page error (client-errors.ts), sent and
 * forgotten. It never throws, never retries and never waits on the page;
 * `keepalive` lets it leave while the tab unloads.
 */
export function sendClientError(report: unknown): void {
  try {
    void fetch('/api/client-errors', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(report), credentials: 'same-origin', keepalive: true }).catch(() => undefined);
  } catch {
    // Nowhere to report a report that cannot be sent.
  }
}
