import type { TemplateLine } from './line.ts';

/**
 * The line on the station Android build (seams/package.json `imports`, the
 * react-native condition): reach the Kotlin module through
 * @makan/hardware-android here (rule R27), opened only at `address`. No
 * hardware module is wired for this seam, so it answers none.
 */
export const nativeLine: (address: string) => TemplateLine | undefined = () => undefined;
