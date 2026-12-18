import { useWindowDimensions } from 'react-native';

/**
 * The widest window the kit draws as a phone (the kiosk demo opened on an
 * iPhone): below it the kiosk's parts take their phone sizes, so nothing
 * overflows a 390 px screen and every tap target stays at least 44 px. A
 * 1080 px kiosk, and a laptop's kiosk column beside the demo panel, are
 * always wider.
 */
const PHONE_WIDTH = 600;

/** True when the window is a phone's width. */
export function usePhone(): boolean {
  return useWindowDimensions().width < PHONE_WIDTH;
}
