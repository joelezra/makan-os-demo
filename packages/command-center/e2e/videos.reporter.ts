import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';

const SURFACES: ReadonlyMap<string, 'browser' | 'station'> = new Map([
  ['journeys', 'browser'],
  ['station-web', 'station'],
]);

const SCREENS = ['kiosk', 'kitchen display'] as const;

type Screen = (typeof SCREENS)[number];

interface VideoRecord {
  readonly journey: string;
  readonly surface: 'browser' | 'station';
  readonly screen?: Screen;
  readonly title: string;
  readonly at: string;
  readonly project: string;
  readonly spec: string;
  readonly key: string;
  readonly specSha: string;
}

export interface Options {
  /** Where the videos and their records go: .data/showroom/videos, which the showroom reads. */
  readonly dir?: string;
  /** The repository root, which spec paths are relative to. */
  readonly root?: string;
}

const annotated = (test: TestCase, result: TestResult, type: string) => [...new Set([...test.annotations, ...result.annotations].flatMap((annotation) => (annotation.type === type && annotation.description !== undefined ? [annotation.description] : [])))];

const firstPageVideo = (result: TestResult): string | undefined =>
  result.attachments
    .flatMap((attachment) => (attachment.name === 'video' && attachment.path !== undefined && existsSync(attachment.path) ? [{ path: attachment.path, opened: Number(/video-(\d+)\.webm$/.exec(attachment.path)?.[1] ?? 0) }] : []))
    .sort((a, b) => a.opened - b.opened)[0]?.path;

const replace = (path: string, write: (temporary: string) => void) => {
  const temporary = `${path}.${randomUUID()}.tmp`;
  write(temporary);
  renameSync(temporary, path);
};

/**
 * Keeps the video of each passing test tagged `journey()` (e2e/fixture.ts) in a recorded project: for each of its
 * journeys, `<journey>.<key>.webm` and its record `<journey>.<key>.json` (VideoRecord), each through a temporary file
 * and a rename, the video first. A tagged test that fails, times out or is interrupted removes its own pairs, so a red
 * test shows no green video; one that is skipped (it did not run) leaves its last pairs as they are. It touches no
 * other file: runs that end together write different files, or the same one whole. Which
 * records are still a test of the code is the showroom's to judge when it reads them (tools/showroom/src/server.ts).
 */
export default class JourneyVideos implements Reporter {
  private readonly dir: string;
  private readonly root: string;

  constructor(options: Options = {}) {
    this.dir = options.dir ?? fileURLToPath(new URL('../../../.data/showroom/videos', import.meta.url));
    this.root = options.root ?? fileURLToPath(new URL('../../../', import.meta.url));
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const project = test.parent.project()?.name ?? '';
    const surface = SURFACES.get(project);
    const journeys = annotated(test, result, 'journey');
    if (surface === undefined || journeys.length === 0) return;
    const spec = relative(this.root, test.location.file);
    const titles = test.titlePath().slice(3);
    const key = createHash('sha256').update(JSON.stringify([project, spec, titles])).digest('hex').slice(0, 10);
    const pair = (journey: string) => ({ video: join(this.dir, `${journey}.${key}.webm`), record: join(this.dir, `${journey}.${key}.json`) });
    if (result.status === 'skipped') return;
    if (result.status !== 'passed') {
      for (const journey of journeys) {
        const { video, record } = pair(journey);
        rmSync(record, { force: true });
        rmSync(video, { force: true });
      }
      return;
    }
    const recorded = firstPageVideo(result);
    if (recorded === undefined) return;
    const screen = annotated(test, result, 'screen').find((one): one is Screen => (SCREENS as readonly string[]).includes(one));
    const specSha = createHash('sha256').update(readFileSync(test.location.file)).digest('hex');
    mkdirSync(this.dir, { recursive: true });
    for (const journey of journeys) {
      const { video, record } = pair(journey);
      const kept: VideoRecord = { journey, surface, ...(surface === 'station' && screen !== undefined && { screen }), title: titles.join(' > '), at: new Date().toISOString(), project, spec, key, specSha };
      replace(video, (temporary) => {
        copyFileSync(recorded, temporary);
      });
      replace(record, (temporary) => {
        writeFileSync(temporary, `${JSON.stringify(kept, null, 2)}\n`);
      });
    }
  }
}
