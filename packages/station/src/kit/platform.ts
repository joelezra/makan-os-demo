import { Platform } from 'react-native';

/**
 * Whether the app runs as the installed kiosk app (Android) rather than in a
 * browser (the laptop browser, `pnpm station:web`). The installed app keeps its
 * station event store on disk; a browser runs the emulator. Read from the
 * platform, never from a build setting, so no kiosk build can forget it.
 */
export const installedApp: boolean = Platform.OS !== 'web';
