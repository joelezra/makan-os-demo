import { readFile } from 'node:fs/promises';
import { SourceMap } from 'node:module';
import { join, posix } from 'node:path';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

/**
 * `POST /api/client-errors`: a page error from a browser (the command
 * center's kit/client-errors.ts), handed to `report` as the error it was,
 * its stack read back to our own files. Public, as the pages that throw are;
 * capped at CLIENT_ERROR_BYTES, limited per address (http/rate-limit.ts,
 * `client/errors`), answered 204 with nothing in it.
 *
 * What a page may send is closed: the route as its pattern (`/m/:groupId`,
 * never a path or a query), the release, and a trail of the last steps
 * (pages by pattern, taps by test id, label or kind, API calls by method,
 * route pattern and status). No body, cookie, pass or typed text has a
 * field. The cloud masks what is left on the line (main.ts
 * `clientErrorReportLine`).
 *
 * Stacks: the build's source maps sit beside the server (`sourceMapsDir`,
 * never served to a browser: http/statics.ts), one per bundle file, named
 * `<file>.js.map`. A frame in `/assets/<file>.js` with a map is written as
 * the place in our source it came from; any other frame as its own path,
 * without the host, the query or the hash.
 */
export const CLIENT_ERRORS_PATH = '/api/client-errors';
const CLIENT_ERROR_BYTES = 16 * 1024;

const RoutePattern = z.union([z.literal('(unmatched)'), z.string().max(160).regex(/^\/(?:(?::?[\w.-]+)(?:\/(?::?[\w.-]+))*)?$/)]);
const At = z.number().int().min(0).max(864_000_000);

const Step = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('page'), route: RoutePattern, at: At }),
  z.object({ kind: z.literal('tap'), target: z.string().min(1).max(64), at: At }),
  z.object({ kind: z.literal('api'), method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']), route: RoutePattern, status: z.number().int().min(0).max(599), at: At }),
]);
type TrailStep = z.infer<typeof Step>;

/** Where a page catches an error: the kit's `reportPageError` takes only these (its type is `ClientErrorWhere`). */
export const KNOWN_WHERE = ['error', 'unhandledrejection', 'page boundary', 'layer boundary', 'slot section', 'handler', 'no words'] as const;
export type ClientErrorWhere = (typeof KNOWN_WHERE)[number];

/**
 * Where the page caught it. A newer page may name a place this cloud does not
 * know yet (a mixed-version rollout); its report is kept as `other`, with
 * what it sent beside it, and never refused for its `where`, whatever its
 * length (the route's body cap bounds it): an error report is evidence, not
 * dropped for its label. The sent text reaches the line only as a short
 * lowercase label (main.ts `WHERE_LABEL`), else as `[label]`.
 */
const Where = z.string().transform((sent): { readonly where: ClientErrorWhere } | { readonly where: 'other'; readonly whereSent: string } => {
  const known = KNOWN_WHERE.find((where) => where === sent);
  return known === undefined ? { where: 'other', whereSent: sent } : { where: known };
});

export const ClientErrorReport = z.strictObject({
  where: Where,
  name: z.string().min(1).max(100),
  message: z.string().max(2_000),
  stack: z.string().max(12_000),
  route: RoutePattern,
  release: z.string().regex(/^[\w.-]{1,64}$/),
  trail: z.array(Step).max(20),
});

/** A page error as the cloud reports it: the stack is a V8-style one, `at fn (file:line:col)` per frame, whatever browser threw it. */
export type ClientError = z.infer<typeof Where> & {
  readonly name: string;
  readonly message: string;
  readonly frames: readonly string[];
  readonly route: string;
  readonly release: string;
  readonly device: string;
  readonly trail: readonly TrailStep[];
};

export function mountClientErrorRoute(app: Hono, options: { readonly report: (error: ClientError) => void; readonly sourceMapsDir?: string }): void {
  const maps = sourceMaps(options.sourceMapsDir);
  app.post(CLIENT_ERRORS_PATH, bodyLimit({ maxSize: CLIENT_ERROR_BYTES, onError: (c) => c.body(null, 413) }), async (c) => {
    const parsed = ClientErrorReport.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.body(null, 400);
    const { stack, where, ...rest } = parsed.data;
    const frames = await maps.read(framesOf(stack));
    options.report({ ...where, ...rest, frames, device: deviceOf(c.req.header('user-agent')) });
    return c.body(null, 204);
  });
}

interface Frame {
  readonly fn: string | undefined;
  readonly url: string;
  readonly line: number;
  readonly column: number;
}

const MAX_FRAMES = 40;
/** V8: `    at fn (url:1:2)`, `    at url:1:2`, `    at async fn (url:1:2)`. */
const V8_FRAME = /^\s*at (?:(?:async )?(.+?) \()?(.+?):(\d+):(\d+)\)?$/;
/** Safari and Firefox: `fn@url:1:2`, `@url:1:2`. */
const AT_SIGN_FRAME = /^(.*?)@(.+?):(\d+):(\d+)$/;

function framesOf(stack: string): Frame[] {
  return stack
    .split('\n')
    .flatMap((text) => {
      const found = V8_FRAME.exec(text) ?? AT_SIGN_FRAME.exec(text.trim());
      if (found === null) return [];
      const [, fn, url = '', line = '0', column = '0'] = found;
      return [{ fn: fn === '' ? undefined : fn, url, line: Number(line), column: Number(column) }];
    })
    .slice(0, MAX_FRAMES);
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.replace(/[?#].*$/, '');
  }
}

const ASSETS = 'packages/command-center/dist/assets';
const BUNDLE_FILE = /^\/assets\/([\w.-]+\.js)$/;
const MAPS_HELD = 30;
const SCRIPT = /\.[cm]?js$/;

type Placed = { readonly source: string; readonly line: number; readonly column: number; readonly name: string | undefined };

function sourceMaps(dir: string | undefined): { read(frames: readonly Frame[]): Promise<string[]> } {
  const held = new Map<string, Promise<SourceMap | null>>();
  const mapOf = (file: string): Promise<SourceMap | null> => {
    const known = held.get(file);
    if (known !== undefined) return known;
    if (held.size >= MAPS_HELD) held.delete(held.keys().next().value as string);
    const loading =
      dir === undefined
        ? Promise.resolve(null)
        : readFile(join(dir, `${file}.map`), 'utf8').then(
            (text) => new SourceMap(JSON.parse(text) as ConstructorParameters<typeof SourceMap>[0]),
            () => null,
          );
    held.set(file, loading);
    return loading;
  };
  const place = async (frame: Frame): Promise<Placed | undefined> => {
    const file = BUNDLE_FILE.exec(pathOf(frame.url))?.[1];
    const map = file === undefined ? null : await mapOf(file).catch(() => null);
    const entry = map?.findEntry(frame.line - 1, frame.column - 1);
    if (entry === undefined || !('originalSource' in entry) || entry.generatedLine !== frame.line - 1) return undefined;
    return { source: entry.originalSource, line: entry.originalLine, column: entry.originalColumn, name: 'name' in entry && typeof entry.name === 'string' ? entry.name : undefined };
  };
  return {
    async read(frames) {
      const placed = await Promise.all(frames.map(place));
      return frames.map((frame, at) => {
        const found = placed[at];
        if (found === undefined) {
          const path = pathOf(frame.url);
          // A frame outside a script (inline in the page) would name the page's path, which may hold a value: only that it was the page.
          if (!SCRIPT.test(path)) return `    at ${frame.fn ?? '<anonymous>'} (page:${String(frame.line)}:${String(frame.column)})`;
          return frame.fn === undefined ? `    at ${path}:${String(frame.line)}:${String(frame.column)}` : `    at ${frame.fn} (${path}:${String(frame.line)}:${String(frame.column)})`;
        }
        const name = placed[at + 1]?.name ?? '<anonymous>';
        return `    at ${name} (${sourcePath(found.source)}:${String(found.line + 1)}:${String(found.column + 1)})`;
      });
    },
  };
}

function sourcePath(source: string): string {
  const path = posix.normalize(posix.join(ASSETS, source.replace(/^[a-z]+:\/\/\/?/i, '')));
  const vendored = path.lastIndexOf('node_modules/');
  return vendored === -1 ? path : path.slice(vendored + 'node_modules/'.length);
}

/** The browser and OS family of a user agent (`Safari on iOS`), nothing finer: no version, no model. */
export function deviceOf(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const browser = /SamsungBrowser\//.test(ua)
    ? 'Samsung Internet'
    : /\bEdg(?:A|iOS)?\//.test(ua)
      ? 'Edge'
      : /FBAN|FBAV|Instagram|Line\//.test(ua)
        ? 'In-app'
        : /; wv\)/.test(ua)
          ? 'WebView'
          : /FxiOS|Firefox\//.test(ua)
            ? 'Firefox'
            : /CriOS|Chrome\//.test(ua)
              ? 'Chrome'
              : /Safari\//.test(ua)
                ? 'Safari'
                : 'Other';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  return `${browser} on ${os}`;
}
