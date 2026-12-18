import type { TemplateLine } from './line.ts';

/** Node, vitest and the laptop browser (seams/package.json `imports`, the default condition): no hardware, so no line. */
export const nativeLine: (address: string) => TemplateLine | undefined = () => undefined;
