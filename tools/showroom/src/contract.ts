import { z } from 'zod';

export const JourneyPromise = z.strictObject({ id: z.string().min(1), says: z.string().min(1) });

export const Step = z.strictObject({ who: z.string(), does: z.string(), records: z.array(z.string()), promises: z.array(z.string()), screen: z.string().optional(), one: z.string().optional(), many: z.string().optional(), storage: z.record(z.string(), z.string()).optional(), place: z.string().optional(), phone: z.boolean().optional() });

export type Step = z.infer<typeof Step>;

const Leaf = z.union([z.string(), z.number(), z.boolean()]);

export const Field = z.strictObject({ path: z.string(), label: z.string(), choices: z.array(z.strictObject({ value: Leaf, label: z.string() })).optional() });

export type Field = z.infer<typeof Field>;

export const Input = z.strictObject({ file: z.string().min(1), title: z.string(), value: z.unknown(), fields: z.array(Field) });

export type Input = z.infer<typeof Input>;

export const Recipe = z.strictObject({ name: z.string().min(1), about: z.string(), steps: z.array(Step), setup: z.number().int().nonnegative(), inputs: z.array(Input), diagram: z.string() });

export const Trace = z.strictObject({ text: z.string().min(1), paths: z.array(z.string().min(1)).min(1) });

export const Journey = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  promises: z.array(JourneyPromise).min(1),
  recipes: z.array(Recipe),
  trace: Trace,
  proposed: z.literal(true).optional(),
});

export const FeatureCatalog = z.strictObject({
  contract: z.literal(1),
  feature: z.string().min(1),
  title: z.string().min(1),
  about: z.string(),
  journeys: z.array(Journey),
});

export type FeatureCatalog = z.infer<typeof FeatureCatalog>;

export const VerifyRun = z.strictObject({
  commit: z.string(),
  dirty: z.boolean(),
  at: z.string(),
  passed: z.array(z.string()),
  failed: z.array(z.strictObject({ name: z.string(), why: z.string() })),
  broken: z.string().optional(),
});

export type VerifyRun = z.infer<typeof VerifyRun>;

export const Arrival = z.strictObject({ commit: z.string(), date: z.string(), subject: z.string(), pr: z.number().int().optional() });

export type Arrival = z.infer<typeof Arrival>;

/**
 * The record beside a journey's video (packages/command-center/e2e/videos.reporter.ts writes `<journey>.<key>.json`
 * beside `<journey>.<key>.webm`): where it runs (a browser, or the station app on this screen), the test that
 * recorded it (project, spec file from the root, title path joined by ` > `, key) and the sha256 of its spec file then.
 */
export const VideoRecord = z.strictObject({
  journey: z.string().min(1),
  surface: z.enum(['browser', 'station']),
  screen: z.enum(['kiosk', 'kitchen display']).optional(),
  title: z.string().min(1),
  at: z.string(),
  project: z.string(),
  spec: z.string().min(1),
  key: z.string().regex(/^[0-9a-f]{10}$/),
  specSha: z.string(),
});

export type VideoRecord = z.infer<typeof VideoRecord>;

/** A video the showroom shows: its record, its file, and whether its spec file has changed since it was recorded. */
export type Video = VideoRecord & { readonly file: string; readonly changed?: true };

export type Status = 'proven' | 'not proven' | 'not checked';

export type SinceKind = 'last visit' | 'today' | 'week' | 'date' | 'commit';

export interface BoardJourney {
  readonly id: string;
  readonly title: string;
  readonly promises: readonly z.infer<typeof JourneyPromise>[];
  readonly recipes: readonly (z.infer<typeof Recipe> & { readonly held?: boolean; readonly why?: string })[];
  readonly status: Status;
  readonly arrival?: Arrival;
  readonly videos: readonly Video[];
  readonly proposed?: true;
  readonly isNew: boolean;
}

export interface BoardFeature {
  readonly feature: string;
  readonly title: string;
  readonly about: string;
  readonly verified?: Omit<VerifyRun, 'passed' | 'failed'>;
  readonly journeys: readonly BoardJourney[];
}

export interface Board {
  readonly head: string;
  readonly repo?: string;
  readonly dirty: boolean;
  readonly since?: { readonly ref: string; readonly found: boolean; readonly kind: SinceKind; readonly firstVisit: boolean };
  readonly checking: readonly string[];
  readonly tracing: boolean;
  /** How many video records could not be read (not JSON of a record, or their video is gone): none of them is shown. */
  readonly videosSkipped?: number;
  readonly features: readonly BoardFeature[];
}

export const RunRequest = z.strictObject({ journey: z.string().min(1), recipe: z.string().min(1), inputs: z.record(z.string(), z.string()) });

export type RunRequest = z.infer<typeof RunRequest>;

export const RunStep = z.strictObject({
  n: z.number().int(),
  who: z.string(),
  does: z.string(),
  promises: z.array(z.string()),
  recorded: z.array(z.string()),
  kinds: z.array(z.string()).optional(),
  refused: z.string().optional(),
  shown: z.number().int().optional(),
  held: z.boolean(),
  detail: z.string().optional(),
  screenshot: z.string().optional(),
  message: z.strictObject({ channel: z.string(), to: z.string(), text: z.string() }).optional(),
});

export type RunStep = z.infer<typeof RunStep>;

export interface Run {
  readonly id: string;
  readonly request: RunRequest;
  readonly startedAt: string;
  readonly commit?: string;
  readonly steps: readonly RunStep[];
  readonly total?: number;
  readonly result?: { readonly verdict: 'PASS' | 'FAIL' | 'ERROR' | 'BLOCKED'; readonly summary: string };
  readonly signature?: string;
  readonly outcome?: string;
  readonly before?: { readonly id: string; readonly startedAt: string; readonly same: boolean; readonly commit?: string };
}
