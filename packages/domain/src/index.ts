import { buildRegistry } from '@makan/contracts';
import { manifests } from './features.gen.ts';

/**
 * The feature registry, and this package's whole interface: every
 * features/<name>/domain, from the generated features.gen.ts (`pnpm
 * features gen` writes it from the folders; never edit it). The cloud
 * runtime, the `pos` CLI and the tools read this and nothing else to learn
 * what exists. It owns the pure compiler profile for every feature's domain
 * surface and every seam's port (tsconfig.json).
 */
export const registry = buildRegistry(manifests);
