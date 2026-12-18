import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { VideoRecord, type Video } from './contract.ts';

const RECORD = /^([\w.-]+)\.([0-9a-f]{10})\.json$/;

/**
 * The journeys' videos in `dir`, as packages/command-center/e2e/videos.reporter.ts leaves them: one record per video.
 * A record that is not JSON of a record, is not of its own file name, or whose video is gone is skipped and counted.
 * A video is shown only while its test still reads so: its spec file (under `root`) exists and holds each part of its
 * title and its journey id, by plain text, so a title built from a variable reads as gone, and a journey id another
 * test of the file carries reads as present. One whose spec file has changed since it was recorded is marked `changed`.
 */
export function readVideos(dir: string, root: string): { readonly videos: readonly Video[]; readonly skipped: number } {
  if (!existsSync(dir)) return { videos: [], skipped: 0 };
  const specs = new Map<string, string | undefined>();
  const specText = (spec: string) => {
    if (!specs.has(spec)) {
      const path = resolve(root, spec);
      specs.set(spec, !relative(root, path).startsWith('..') && existsSync(path) ? readFileSync(path, 'utf8') : undefined);
    }
    return specs.get(spec);
  };
  let skipped = 0;
  const videos = readdirSync(dir)
    .filter((name) => RECORD.test(name))
    .sort()
    .flatMap((name): Video[] => {
      const record = parse(join(dir, name));
      const file = name.replace(/\.json$/, '.webm');
      if (record === undefined || name !== `${record.journey}.${record.key}.json` || !existsSync(join(dir, file))) {
        skipped += 1;
        return [];
      }
      const text = specText(record.spec);
      if (text === undefined || !text.includes(record.journey) || !record.title.split(' > ').every((part) => text.includes(part))) return [];
      const changed = createHash('sha256').update(text).digest('hex') !== record.specSha;
      return [{ ...record, file, ...(changed && { changed: true as const }) }];
    });
  return { videos, skipped };
}

const parse = (path: string): VideoRecord | undefined => {
  try {
    const parsed = VideoRecord.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};
