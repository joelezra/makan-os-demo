import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { MediaStoreAdapter } from '@makan/contracts';
import { bodyOf, jsonFileBytes } from './json.ts';

/**
 * The media store on this machine's disk: dev and staging until a bucket
 * exists. Each object is a file under `root` at its key, with its content
 * type beside it (`<file>.type`). A put writes a temporary file and renames
 * it once every byte arrived, so a stream cut off halfway leaves nothing
 * readable. Reads answer the bytes; the cloud streams them on behind its own
 * sign-in check, so there is no link to leak.
 *
 * No lifecycle: nothing is deleted. On a container whose disk does not
 * outlive a restart (Cloud Run), the objects do not either; use the gcs
 * adapter there.
 */
export function diskAdapter(root: string): MediaStoreAdapter {
  const base = resolve(root);
  const pathOf = (key: string) => {
    const path = resolve(base, key);
    if (!path.startsWith(base + sep) || key.includes('..')) throw new Error(`media store: the key '${key}' leaves the store`);
    return path;
  };
  const adapter: MediaStoreAdapter = {
    async put({ key, contentType, body }) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      const partial = `${path}.partial`;
      try {
        await pipeline(Readable.from(body), createWriteStream(partial));
        await writeFile(`${path}.type`, contentType);
        await rename(partial, path);
      } catch (error) {
        await rm(partial, { force: true });
        throw error;
      }
      return { bytes: (await stat(path)).size };
    },
    async read(key) {
      const path = pathOf(key);
      const size = await stat(path).then(
        (found) => found.size,
        () => null,
      );
      if (size === null) return null;
      const contentType = await readFile(`${path}.type`, 'utf8');
      return { kind: 'bytes', contentType, bytes: size, body: createReadStream(path) };
    },
    async copy({ from, to }) {
      const source = pathOf(from);
      const target = pathOf(to);
      const contentType = await readFile(`${source}.type`, 'utf8').catch(() => null);
      if (contentType === null) return null;
      await mkdir(dirname(target), { recursive: true });
      const partial = `${target}.partial`;
      try {
        await copyFile(source, partial);
        await writeFile(`${target}.type`, contentType);
        await rename(partial, target);
      } catch (error) {
        await rm(partial, { force: true });
        throw error;
      }
      return { bytes: (await stat(target)).size };
    },
    putJson: ({ key, value }) => adapter.put({ key, contentType: 'application/json', body: bodyOf(jsonFileBytes(value)) }),
  };
  return adapter;
}

/** Where the disk adapter keeps objects when MEDIA_DIR is unset: beside the cloud's PGlite data. */
export const DEFAULT_MEDIA_DIR = join('.data', 'media');
