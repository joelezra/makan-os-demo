import type { Context, Hono } from 'hono';
import { GroupId, MEDIA_EXTENSIONS, MEDIA_ID_PATTERN, MediaId, type Actor, SNIFF_BYTES, imageSizeOf, mediaKeyOf, sizeProblem, sniffMatches, type AnyFeature, type FeatureMedia, type MediaSize, type MediaSlotSpec, type MediaStoreAdapter, type Registry, type StaffAccess, type StaffId } from '@makan/contracts';
import type { Authenticate } from '../auth/actor.ts';

/**
 * Media routes, derived from the registry, for every feature that declares
 * `media` (contracts kit/media.ts):
 *
 *   POST /api/g/:groupId/:feature/media/:slot   the raw bytes, `content-type` one of the slot's types
 *        -> 201 { mediaId, contentType, bytes } | 401 | 403 not staff, or not an owner where the slot says so | 404 no such slot
 *           | 413 past the slot's maxBytes | 415 a type the slot does not take, or bytes that are not that type
 *           | 422 a slot that states a size, and a picture of another, or one whose size cannot be read
 *             (`wrong size: needs a square image at least 240 px wide, this one is 200x200`)
 *           | 503 the store failed
 *   GET  /api/g/:groupId/:feature/media/:mediaId
 *        -> 302 to a short-lived signed link | 200 the bytes | 401 | 403 not an owner | 404 | 503
 *   GET  /api/g/:groupId/:feature/media/:slot/:mediaId   a public slot's medium, for anyone
 *        -> 302 to a short-lived signed link | 200 the bytes, cached for good | 404 | 503
 *   GET  /api/media-slots   every feature's single slots, read from the registry, for anyone
 *        -> 200 { slots: [{ feature, slot, title, usedOn, size, types, maxBytes }] }: what the Pictures page lists
 *
 * An upload streams through the cloud into the feature's media store, not
 * through a signed upload link: one place checks the type (the declared one
 * against the slot, the first bytes against it) and counts the bytes, so a
 * browser cannot store more or other than the slot allows, whatever it
 * claims. The 64 KB limit on /api does not apply to these uploads (main.ts);
 * the slot's own does.
 *
 * Any staff member uploads, or only an owner where the slot says so
 * (`uploadBy`); an owner reads, but anyone reads a public
 * slot's (a business's public face, like an offer's picture). A public slot
 * keeps its media under the slot's own key (`<group>/<feature>/<slot>/<id>`),
 * so the public route can never reach a private slot's.
 */
const MEDIA_LINK_SECONDS = 300;
const UPLOAD = /^\/api\/g\/[^/]+\/[^/]+\/media\/[^/]+$/;

/** Whether a request is an upload these routes take: main.ts lets its body past the /api size limit. */
export function isMediaUpload(method: string, path: string): boolean {
  return method === 'POST' && UPLOAD.test(path);
}

const PUBLIC_READ = /^\/api\/g\/[^/]+\/[^/]+\/media\/[^/]+\/[^/]+$/;

/**
 * Whether a request reads a public slot's medium: main.ts lets another origin
 * embed its answer (Cross-Origin-Resource-Policy: cross-origin), since the
 * group's own hosts (member., admin.) show a logo the cloud's host serves.
 * Every other route keeps same-origin, an owner's private media included.
 */
export function isPublicMediaRead(method: string, path: string): boolean {
  return (method === 'GET' || method === 'HEAD') && PUBLIC_READ.test(path);
}

export interface MediaRoutesDeps {
  readonly registry: Registry;
  readonly authenticate: Authenticate;
  readonly adapterOf: (seam: string) => unknown;
  readonly uuid: () => string;
  /** What a staff account reaches now, from the staff list (the runtime's `staffAccess`, R11): null for an ended or unknown one. */
  readonly staffAccess: (groupId: GroupId, staffId: StaffId) => Promise<StaffAccess | null>;
  /** The rows a query of a feature's projection answers the actor, as the query route answers them (the runtime's `query`, its `staffReads` applied); null for anything but rows. */
  readonly rowsFor: (groupId: GroupId, actor: Actor, feature: string, projection: string, query: unknown) => Promise<readonly unknown[] | null>;
}

class Refusal extends Error {
  readonly status: 413 | 415 | 422;
  constructor(status: 413 | 415 | 422, message: string) {
    super(message);
    this.status = status;
  }
}

/** A single slot as `GET /api/media-slots` answers it. */
export interface MediaSlotView {
  readonly feature: string;
  readonly slot: string;
  readonly title: string;
  readonly usedOn: readonly string[];
  readonly size: MediaSize | null;
  readonly types: readonly string[];
  readonly maxBytes: number;
}

export function mountMediaRoutes(app: Hono, deps: MediaRoutesDeps): void {
  const declared = (name: string): { readonly feature: AnyFeature; readonly media: FeatureMedia; readonly store: MediaStoreAdapter } | undefined => {
    const feature = deps.registry.feature(name);
    if (feature?.media === undefined) return undefined;
    return { feature, media: feature.media, store: deps.adapterOf(feature.media.seam.name) as MediaStoreAdapter };
  };

  const readsThrough = async (feature: string, media: FeatureMedia, groupId: GroupId, actor: Actor, mediaId: string): Promise<boolean> => {
    const through = media.readThrough;
    const id = MediaId.safeParse(mediaId);
    if (through === undefined || !id.success) return false;
    const rows = await deps.rowsFor(groupId, actor, feature, through.projection.name, through.queryOf(id.data));
    return rows !== null && rows.length > 0;
  };

  // The slots are code, the same for every group, and name no person: anyone reads them.
  const slots: readonly MediaSlotView[] = deps.registry.singleSlots().map(({ feature, slot, title, spec }) => ({ feature, slot, title, usedOn: spec.usedOn, size: spec.size ?? null, types: spec.types, maxBytes: spec.maxBytes }));
  app.get('/api/media-slots', (c) => c.json({ slots }));

  app.post('/api/g/:groupId/:feature/media/:slot', async (c) => {
    const found = declared(c.req.param('feature'));
    const slot = found?.media.slots[c.req.param('slot')];
    if (found === undefined || slot === undefined) return refuse(c, 404, 'no such media slot');
    const caller = await callerOf(c, deps.authenticate);
    if ('status' in caller) return caller.response;
    const stationUploads = slot.uploadBy === 'station' && caller.actor.kind === 'device';
    if (caller.actor.kind !== 'staff' && !stationUploads) return refuse(c, 403, 'only staff upload media');
    const access = caller.actor.kind === 'staff' ? await deps.staffAccess(caller.groupId, caller.actor.staffId) : null;
    if (access === null && !stationUploads) return refuse(c, 403, 'only staff upload media');
    if (slot.uploadBy === 'owner' && access?.role !== 'owner') return refuse(c, 403, 'an owner uploads to this slot');
    const contentType = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const extension = MEDIA_EXTENSIONS[contentType];
    if (!slot.types.includes(contentType) || extension === undefined) return refuse(c, 415, `this slot takes ${slot.types.join(', ')}`);
    const declaredLength = Number(c.req.header('content-length') ?? Number.NaN);
    if (declaredLength > slot.maxBytes) return refuse(c, 413, `at most ${String(slot.maxBytes)} bytes`);
    const body = c.req.raw.body;
    if (body === null) return refuse(c, 415, 'no bytes');

    const mediaId = `${deps.uuid()}.${extension}`;
    try {
      const key = slot.public === true ? publicKeyOf(caller.groupId, found.feature.name, c.req.param('slot'), mediaId) : mediaKeyOf(caller.groupId, found.feature.name, mediaId);
      const { bytes } = await found.store.put({ key, contentType, body: checked(body, contentType, slot) });
      return c.json({ mediaId, contentType, bytes }, 201);
    } catch (error) {
      if (error instanceof Refusal) return refuse(c, error.status, error.message);
      return refuse(c, 503, 'the media store failed');
    }
  });

  app.get('/api/g/:groupId/:feature/media/:mediaId', async (c) => {
    const found = declared(c.req.param('feature'));
    const mediaId = c.req.param('mediaId');
    if (found === undefined || !MEDIA_ID_PATTERN.test(mediaId)) return refuse(c, 404, 'no such medium');
    const caller = await callerOf(c, deps.authenticate);
    if ('status' in caller) return caller.response;
    const access = caller.actor.kind === 'staff' ? await deps.staffAccess(caller.groupId, caller.actor.staffId) : null;
    if (access?.role !== 'owner' && !(access !== null && (await readsThrough(found.feature.name, found.media, caller.groupId, caller.actor, mediaId)))) return refuse(c, 403, 'an owner reads media');
    try {
      const read = await found.store.read(mediaKeyOf(caller.groupId, found.feature.name, mediaId), { expiresInSeconds: MEDIA_LINK_SECONDS });
      if (read === null) return refuse(c, 404, 'no such medium');
      c.header('cache-control', 'private, no-store');
      if (read.kind === 'link') return c.redirect(read.url, 302);
      return new Response(streamOf(read.body), {
        status: 200,
        headers: { 'content-type': read.contentType, 'content-length': String(read.bytes), 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' },
      });
    } catch {
      return refuse(c, 503, 'the media store failed');
    }
  });

  app.get('/api/g/:groupId/:feature/media/:slot/:mediaId', async (c) => {
    const found = declared(c.req.param('feature'));
    const slot = c.req.param('slot');
    const mediaId = c.req.param('mediaId');
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (found === undefined || found.media.slots[slot]?.public !== true || !MEDIA_ID_PATTERN.test(mediaId) || !groupId.success) return refuse(c, 404, 'no such medium');
    try {
      const read = await found.store.read(publicKeyOf(groupId.data, found.feature.name, slot, mediaId), { expiresInSeconds: MEDIA_LINK_SECONDS });
      if (read === null) return refuse(c, 404, 'no such medium');
      if (read.kind === 'link') {
        c.header('cache-control', `public, max-age=${String(MEDIA_LINK_SECONDS / 2)}`);
        return c.redirect(read.url, 302);
      }
      return new Response(streamOf(read.body), {
        status: 200,
        headers: { 'content-type': read.contentType, 'content-length': String(read.bytes), 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' },
      });
    } catch {
      return refuse(c, 503, 'the media store failed');
    }
  });
}

const publicKeyOf = (groupId: GroupId, feature: string, slot: string, mediaId: string) => `${groupId}/${feature}/${slot}/${mediaId}`;

function refuse(c: Context, status: 401 | 403 | 404 | 413 | 415 | 422 | 503, refused: string): Response {
  return c.json({ refused }, status);
}

async function callerOf(c: Context, authenticate: Authenticate): Promise<{ readonly groupId: GroupId; readonly actor: Actor } | { readonly status: 401 | 404; readonly response: Response }> {
  const groupId = GroupId.safeParse(c.req.param('groupId'));
  if (!groupId.success) return { status: 404, response: refuse(c, 404, 'a group id is a UUID') };
  const caller = await authenticate(c.req.raw, groupId.data);
  if ('refused' in caller) return { status: 401, response: refuse(c, 401, caller.refused) };
  return { groupId: groupId.data, actor: caller.actor };
}

/**
 * The upload's bytes as they pass, checked: past the slot's maxBytes, or
 * first bytes that are not its type, stop the stream. A slot that states a
 * size holds the bytes back until the image's header gives its width and
 * height (a JPEG's frame header may sit past its metadata), then refuses a
 * picture of another size; nothing reaches the store before that.
 */
async function* checked(body: ReadableStream<Uint8Array>, contentType: string, slot: Pick<MediaSlotSpec, 'maxBytes' | 'size'>): AsyncIterable<Uint8Array> {
  const { maxBytes, size } = slot;
  let total = 0;
  let head = new Uint8Array(0);
  let held = true;
  const decided = (final: boolean): boolean => {
    if (head.length < SNIFF_BYTES && !final) return false;
    if (!sniffMatches(contentType, head)) throw new Refusal(415, `these bytes are not ${contentType}`);
    if (size === undefined) return true;
    const read = imageSizeOf(contentType, head);
    if (read === 'more' && !final) return false;
    if (read === 'more' || read === null) throw new Refusal(422, 'wrong size: its width and height cannot be read');
    const problem = sizeProblem(size, read);
    if (problem !== null) throw new Refusal(422, problem);
    return true;
  };
  for await (const chunk of body) {
    total += chunk.length;
    if (total > maxBytes) throw new Refusal(413, `at most ${String(maxBytes)} bytes`);
    if (!held) {
      yield chunk;
      continue;
    }
    const joined = new Uint8Array(head.length + chunk.length);
    joined.set(head);
    joined.set(chunk, head.length);
    head = joined;
    if (!decided(false)) continue;
    held = false;
    yield head;
  }
  if (held) {
    decided(true);
    yield head;
  }
}

function streamOf(body: AsyncIterable<Uint8Array>): ReadableStream<Uint8Array> {
  const iterator = body[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done === true) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}
