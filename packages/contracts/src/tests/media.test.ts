import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SetMediaSlotBody, accept, buildRegistry, declareFeature, defineCommand, deciderFor, defineFeature, defineSeam, imageSizeOf, sizeNeeded, sizeProblem, type AnyFeature, type MediaSize, type MediaSlotSpec, type MediaStoreAdapter } from '../index.ts';

/**
 * A media slot states the shape and least width its pictures need
 * (kit/media.ts): the cloud reads the size from the first bytes of a PNG,
 * WebP or JPEG and refuses one that does not fit, in the owner's words.
 */

const ascii = (text: string) => Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const le16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff];
const riff = (chunk: string, body: readonly number[]) => new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(chunk), 0, 0, 0, 0, ...body]);

const png = (width: number, height: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), ...be32(width), ...be32(height), 8, 6, 0, 0, 0]);
const vp8 = (width: number, height: number) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(width), ...le16(height)]);
const vp8l = (width: number, height: number) => {
  const bits = (width - 1) | ((height - 1) << 14);
  return riff('VP8L', [0x2f, bits & 0xff, (bits >>> 8) & 0xff, (bits >>> 16) & 0xff, (bits >>> 24) & 0xff, 0, 0, 0, 0, 0]);
};
const vp8x = (width: number, height: number) => riff('VP8X', [0x10, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);
/** A JPEG with an APP0 segment, then fill, then a baseline frame header. */
const jpeg = (width: number, height: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xff, 0xc0, 0, 17, 8, height >>> 8, height & 0xff, width >>> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);

describe('imageSizeOf', () => {
  it('reads a PNG, each WebP form and a JPEG', () => {
    expect(imageSizeOf('image/png', png(640, 213))).toEqual({ width: 640, height: 213 });
    expect(imageSizeOf('image/webp', vp8(300, 300))).toEqual({ width: 300, height: 300 });
    expect(imageSizeOf('image/webp', vp8l(1200, 400))).toEqual({ width: 1200, height: 400 });
    expect(imageSizeOf('image/webp', vp8x(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(imageSizeOf('image/jpeg', jpeg(1024, 768))).toEqual({ width: 1024, height: 768 });
  });

  it('asks for more bytes until it reaches the size, at every cut', () => {
    for (const bytes of [png(10, 10), vp8l(10, 10), jpeg(10, 10)]) {
      const type = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff ? 'image/jpeg' : 'image/webp';
      const whole = imageSizeOf(type, bytes);
      for (let cut = 0; cut < bytes.length; cut += 1) {
        const part = imageSizeOf(type, bytes.subarray(0, cut));
        expect(part === 'more' ? whole : part, `${type} cut at ${String(cut)}`).toEqual(whole);
      }
    }
  });

  it('answers null for bytes with no size it can read', () => {
    expect(imageSizeOf('image/png', new Uint8Array(30))).toBeNull();
    expect(imageSizeOf('image/webp', riff('ALPH', new Array<number>(20).fill(0)))).toBeNull();
    expect(imageSizeOf('image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0]))).toBeNull();
    expect(imageSizeOf('video/mp4', png(10, 10))).toBeNull();
  });
});

describe('sizeProblem', () => {
  const badge: MediaSize = { aspect: { width: 1, height: 1 }, minWidth: 240 };
  const logo: MediaSize = { aspect: { width: 3, height: 1 }, minWidth: 480 };

  it('says what a slot needs in the owner words', () => {
    expect(sizeNeeded(badge)).toBe('a square image at least 240 px wide');
    expect(sizeNeeded(logo)).toBe('a 3:1 image (wide) at least 480 px wide');
  });

  it('takes the shape within 1 percent, at the least width or more', () => {
    expect(sizeProblem(badge, { width: 240, height: 240 })).toBeNull();
    expect(sizeProblem(badge, { width: 1000, height: 1000 })).toBeNull();
    expect(sizeProblem(badge, { width: 241, height: 240 })).toBeNull();
    expect(sizeProblem(logo, { width: 1200, height: 401 })).toBeNull();
  });

  it('refuses another shape or a smaller picture, naming what it needs and what it got', () => {
    expect(sizeProblem(badge, { width: 239, height: 239 })).toBe('wrong size: needs a square image at least 240 px wide, this one is 239x239');
    expect(sizeProblem(badge, { width: 300, height: 200 })).toBe('wrong size: needs a square image at least 240 px wide, this one is 300x200');
    expect(sizeProblem(logo, { width: 480, height: 480 })).toBe('wrong size: needs a 3:1 image (wide) at least 480 px wide, this one is 480x480');
    expect(sizeProblem(logo, { width: 0, height: 0 })).not.toBeNull();
  });
});

describe('single media slots in the registry', () => {
  const store = defineSeam<MediaStoreAdapter>()('media store', ['up']);
  const SetSlot = defineCommand({ kind: 'set slot', intent: 'Points a single slot at a picture.', actorKinds: ['staff'], schema: SetMediaSlotBody });
  const Touch = defineCommand({ kind: 'touch', intent: 'Nothing.', actorKinds: ['staff'], schema: z.object({}) });
  const wide: MediaSize = { aspect: { width: 3, height: 1 }, minWidth: 480 };
  const logo: MediaSlotSpec = { types: ['image/png'], maxBytes: 1024, public: true, uploadBy: 'owner', single: true, size: wide, title: 'Logo', usedOn: ['site: header'] };
  const photo: MediaSlotSpec = { types: ['image/jpeg'], maxBytes: 1024, public: true, usedOn: ['menu'] };

  const setter = (() => {
    const declared = declareFeature([SetSlot] as const, [] as const)({ name: 'setter', pillar: 'none', intent: 'A fixture.', commands: { 'set slot': { command: SetSlot, emits: [], refuses: [] } }, events: {} });
    const { on, define } = deciderFor<typeof declared>();
    return defineFeature(declared, { decider: define({ 'set slot': on('set slot', { load: () => ({}), decide: () => accept([]) }) }), records: [], projections: [], processes: [], seams: [store], consumes: [], mediaSlots: { set: SetSlot }, media: { seam: store, slots: { logo, photo } } });
  })();
  const other = (slots: Readonly<Record<string, MediaSlotSpec>>, name = 'other'): AnyFeature => {
    const declared = declareFeature([Touch] as const, [] as const)({ name, pillar: 'none', intent: 'A fixture.', commands: { touch: { command: Touch, emits: [], refuses: [] } }, events: {} });
    const { on, define } = deciderFor<typeof declared>();
    return defineFeature(declared, { decider: define({ touch: on('touch', { load: () => ({}), decide: () => accept([]) }) }), records: [], projections: [], processes: [], seams: [store], consumes: [], media: { seam: store, slots } });
  };

  it('lists every feature single slots, and only those, with the feature that sets them', () => {
    const registry = buildRegistry([setter, other({ badge: { ...logo, size: { aspect: { width: 1, height: 1 }, minWidth: 240 } }, photo })]);
    expect(registry.singleSlots().map(({ feature, slot }) => `${feature}/${slot}`)).toEqual(['setter/logo', 'other/badge']);
    expect(registry.mediaSlots()?.set).toBe(SetSlot);
  });

  it('refuses a single slot that is not public, not an owner upload, states no size or no use', () => {
    expect(() => buildRegistry([setter, other({ badge: { ...logo, public: false } })])).toThrow(/other: the media slot 'badge' is single, so it is public, uploaded by an owner and states its size/);
    expect(() => buildRegistry([setter, other({ badge: { types: logo.types, maxBytes: 1, public: true, single: true, size: wide, usedOn: ['x'] } })])).toThrow(/is single, so it is public, uploaded by an owner/);
    expect(() => buildRegistry([setter, other({ badge: { types: logo.types, maxBytes: 1, public: true, uploadBy: 'owner', single: true, usedOn: ['x'] } })])).toThrow(/is single, so it is public/);
    expect(() => buildRegistry([setter, other({ badge: { ...logo, usedOn: [] } })])).toThrow(/is single, so it states its title and where it is used/);
    expect(() => buildRegistry([setter, other({ badge: { types: logo.types, maxBytes: 1, public: true, uploadBy: 'owner', single: true, size: wide, usedOn: ['x'] } })])).toThrow(/is single, so it states its title/);
  });

  it('refuses a size on a slot the cloud cannot read one from', () => {
    expect(() => buildRegistry([setter, other({ clip: { types: ['video/mp4'], maxBytes: 1, usedOn: ['x'], size: wide } })])).toThrow(/other: the media slot 'clip' states a size, so it takes only image\/png, image\/webp, image\/jpeg/);
  });

  it('refuses two features that set single slots, and a setter command another feature owns', () => {
    expect(() => buildRegistry([setter, { ...setter, name: 'twin', commands: {}, decider: {} }])).toThrow(/single media slots are set by both setter and twin/);
    expect(() => buildRegistry([{ ...other({}), mediaSlots: { set: SetSlot } }])).toThrow(/other: sets media slots with 'set slot', a command it does not own/);
  });
});
