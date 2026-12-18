import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { z } from 'zod';
import { board } from './board.ts';
import { Arrival, FeatureCatalog, RunRequest, VerifyRun } from './contract.ts';
import { arrivals, dirty, head, repo, since } from './git.ts';
import { runs, type Runner } from './runs.ts';
import { readVideos } from './videos.ts';

export const SHOWROOM_PATH = '/__showroom';

export type VerifyAnswer = { readonly passed: readonly string[]; readonly failed: readonly { readonly name: string; readonly why: string }[] } | { readonly broken: string };

export interface ShowroomOptions {
  readonly environment: string;
  readonly root: string;
  readonly catalogs: () => readonly string[];
  readonly evidenceDir: string;
  readonly pageDir: string;
  readonly verify: (feature: string) => Promise<VerifyAnswer>;
  /** When features never checked are checked: as soon as the board is read (`pnpm dev`), or only when an owner asks (the e2e journeys, whose runs would compete with every feature's verify). */
  readonly checks: 'when the board is read' | 'when asked';
  readonly runner: Runner;
  readonly staffOf: (request: Request) => Promise<{ readonly role: string; readonly email: string } | null>;
}

interface Product {
  fetch(request: Request): Response | Promise<Response>;
}

const NEW_VISIT_MS = 30 * 60_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const daysAgo = (days: number) => {
  const day = new Date(Date.now() - days * 24 * 60 * 60_000);
  return `${String(day.getFullYear())}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
};

const Visits = z.record(z.string(), z.strictObject({ previous: z.string().optional(), current: z.string() }));

const ArrivalsFile = z.strictObject({ head: z.string(), arrivals: z.record(z.string(), Arrival) });

const readJson = <T>(path: string, schema: z.ZodType<T>): T | undefined => {
  if (!existsSync(path)) return undefined;
  const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  return parsed.success ? parsed.data : undefined;
};

const writeJson = (path: string, value: unknown) => {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

export function showroom(product: Product, options: ShowroomOptions): Hono {
  if (options.environment !== 'local') throw new Error(`the showroom runs only on pnpm dev (MAKAN_ENV local), not ${options.environment}`);
  const verifyDir = join(options.evidenceDir, 'verify');
  mkdirSync(verifyDir, { recursive: true });
  const arrivalsFile = join(options.evidenceDir, 'arrivals.json');

  const catalogs = () => options.catalogs().map((path) => FeatureCatalog.parse(JSON.parse(readFileSync(path, 'utf8'))));
  const verifiedFile = (feature: string) => join(verifyDir, `${feature}.json`);
  const verified = (features: readonly string[]) => new Map(features.flatMap((feature) => {
    const run = readJson(verifiedFile(feature), VerifyRun);
    return run === undefined ? [] : [[feature, run] as const];
  }));

  const checking = new Set<string>();
  let queue = Promise.resolve();
  const check = (features: readonly string[]) => {
    for (const feature of features) {
      if (checking.has(feature)) continue;
      checking.add(feature);
      queue = queue.then(async () => {
        const commit = head(options.root);
        const changed = dirty(options.root);
        const answer = await options.verify(feature).catch((error: unknown) => ({ broken: error instanceof Error ? error.message : String(error) }));
        const at = new Date().toISOString();
        writeJson(verifiedFile(feature), 'broken' in answer ? { commit, dirty: changed, at, passed: [], failed: [], broken: answer.broken } : { commit, dirty: changed, at, passed: answer.passed, failed: answer.failed });
        checking.delete(feature);
      });
    }
  };

  let traced = readJson(arrivalsFile, ArrivalsFile);
  let tracing: Promise<void> | undefined;
  const arrivalsAt = (commit: string, all: readonly FeatureCatalog[]) => {
    if (traced?.head !== commit && tracing === undefined) {
      tracing = arrivals(options.root, all.flatMap((catalog) => catalog.journeys.map((journey) => ({ id: journey.id, ...journey.trace }))))
        .then((found) => {
          traced = { head: commit, arrivals: Object.fromEntries(found) };
          writeJson(arrivalsFile, traced);
        })
        .finally(() => {
          tracing = undefined;
        });
    }
    return new Map(Object.entries(traced?.arrivals ?? {}));
  };

  const videosDir = join(options.evidenceDir, 'videos');
  const visitsFile = join(options.evidenceDir, 'visits.json');
  const visit = (email: string): string | undefined => {
    const visits = readJson(visitsFile, Visits) ?? {};
    const mine = visits[email];
    const now = new Date().toISOString();
    const fresh = mine === undefined || Date.now() - Date.parse(mine.current) > NEW_VISIT_MS;
    const previous = fresh ? mine?.current : mine.previous;
    writeJson(visitsFile, { ...visits, [email]: { ...(previous !== undefined && { previous }), current: fresh ? now : mine.current } });
    return previous;
  };

  const remote = repo(options.root);
  const runner = runs(join(options.evidenceDir, 'runs'), options.runner);
  const app = new Hono();
  const api = new Hono();
  api.use('*', async (c, next) => {
    const staff = await options.staffOf(c.req.raw);
    if (staff === null) return c.json({ refused: 'not signed in' }, 401);
    if (staff.role !== 'owner') return c.json({ refused: 'owners only' }, 403);
    await next();
  });
  api.get('/board', async (c) => {
    const all = catalogs();
    if (options.checks === 'when the board is read') check(all.map((catalog) => catalog.feature).filter((feature) => !existsSync(verifiedFile(feature))));
    const commit = head(options.root);
    const staff = await options.staffOf(c.req.raw);
    const asked = c.req.query('since')?.trim() ?? '';
    const lastVisit = staff === null ? undefined : visit(staff.email);
    const videos = readVideos(videosDir, options.root);
    const kind = asked === '' ? 'last visit' : asked === 'today' || asked === 'week' ? asked : DATE.test(asked) ? 'date' : 'commit';
    const ref = kind === 'last visit' ? (lastVisit ?? daysAgo(7)) : kind === 'today' ? daysAgo(0) : kind === 'week' ? daysAgo(7) : asked;
    return c.json(
      board(all, {
        head: commit,
        ...(remote !== undefined && { repo: remote }),
        dirty: dirty(options.root),
        verified: verified(all.map((catalog) => catalog.feature)),
        arrivals: arrivalsAt(commit, all),
        videos: videos.videos,
        ...(videos.skipped > 0 && { videosSkipped: videos.skipped }),
        checking: [...checking],
        tracing: tracing !== undefined,
        since: { ...since(options.root, ref), kind, firstVisit: kind === 'last visit' && lastVisit === undefined },
      }),
    );
  });
  api.post('/verify', (c) => {
    check(catalogs().map((catalog) => catalog.feature));
    return c.json({ checking: [...checking] }, 202);
  });
  api.post('/runs', async (c) => {
    const parsed = RunRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ refused: 'a run names a journey, a recipe and its inputs' }, 400);
    const { journey, recipe } = parsed.data;
    const known = catalogs().some((catalog) => catalog.journeys.some((j) => j.id === journey && j.recipes.some((r) => r.name === recipe)));
    if (!known) return c.json({ refused: 'no such journey or recipe' }, 404);
    return c.json({ id: runner.start(parsed.data, `${head(options.root)}${dirty(options.root) ? '+' : ''}`) }, 201);
  });
  api.get('/videos/:file', async (c) => {
    const file = c.req.param('file');
    const path = join(videosDir, file);
    if (!/^[\w.-]+\.webm$/.test(file) || !existsSync(path)) return c.json({ refused: 'no such video' }, 404);
    const bytes = await readFile(path);
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('range') ?? '');
    const headers = { 'content-type': 'video/webm', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
    if (range === null) return c.body(bytes, 200, headers);
    const start = range[1] === '' ? Math.max(0, bytes.length - Number(range[2])) : Number(range[1]);
    const end = range[1] !== '' && range[2] !== '' ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (start > end || start >= bytes.length) return c.body(null, 416, { 'content-range': `bytes */${String(bytes.length)}` });
    return c.body(bytes.subarray(start, end + 1), 206, { ...headers, 'content-range': `bytes ${String(start)}-${String(end)}/${String(bytes.length)}` });
  });
  api.get('/runs/:id', (c) => {
    const run = runner.read(c.req.param('id'));
    return run === undefined ? c.json({ refused: 'no such run' }, 404) : c.json(run);
  });
  api.get('/runs/:id/:file', async (c) => {
    const path = runner.evidence(c.req.param('id'), c.req.param('file'));
    if (path === undefined) return c.json({ refused: 'no such file' }, 404);
    return c.body(await readFile(path), 200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable' });
  });

  const page = options.pageDir;
  app.route(`${SHOWROOM_PATH}/api`, api);
  app.all(`${SHOWROOM_PATH}/api/*`, (c) => c.json({ refused: 'no such showroom route' }, 404));
  app.get(`${SHOWROOM_PATH}/assets/*`, serveStatic({ root: page, rewriteRequestPath: (path) => path.slice(SHOWROOM_PATH.length) }));
  app.get(SHOWROOM_PATH, (c) => c.redirect(`${SHOWROOM_PATH}/`));
  app.get(`${SHOWROOM_PATH}/*`, serveStatic({ root: page, path: 'index.html' }));
  app.all('*', (c) => product.fetch(c.req.raw));
  return app;
}
