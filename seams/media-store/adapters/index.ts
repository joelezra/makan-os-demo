import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { mediaStore } from '../port/index.ts';
import { DEFAULT_MEDIA_DIR, diskAdapter } from './disk.ts';
import { gcsAdapter, type GcsBucket } from './gcs.ts';

/**
 * The real adapters of the media store seam, by the name an operator picks
 * with MEDIA_STORE (seamVariable):
 *
 *   disk  MEDIA_DIR (default .data/media): files on this machine. The default
 *         outside local and test (`outsideDev`), so a staging or production
 *         cloud starts without a bucket; the feedback toolkit is off in
 *         production unless a manager turns it on for testers.
 *   gcs   MEDIA_BUCKET (required), GCS_PROJECT (optional; else the
 *         credentials' project): a private bucket, reads by V4 signed URL.
 */
export const adapters = defineAdapters(
  mediaStore,
  {
    disk: realAdapter({
      env: z.object({ MEDIA_DIR: z.string().min(1).default(DEFAULT_MEDIA_DIR) }),
      build: (env) => diskAdapter(env.MEDIA_DIR),
    }),
    gcs: realAdapter({
      env: z.object({
        MEDIA_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/, 'MEDIA_BUCKET must be a bucket name, without gs://'),
        GCS_PROJECT: z.string().min(1).optional(),
      }),
      build: (env) => {
        let bucket: Promise<GcsBucket> | undefined;
        return gcsAdapter(() => {
          bucket ??= import('@google-cloud/storage').then(({ Storage }) => new Storage(env.GCS_PROJECT === undefined ? {} : { projectId: env.GCS_PROJECT }).bucket(env.MEDIA_BUCKET));
          return bucket;
        });
      },
    }),
  },
  { outsideDev: 'disk' },
);
