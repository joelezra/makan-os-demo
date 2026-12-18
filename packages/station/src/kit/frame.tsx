import { StatusBar } from 'expo-status-bar';
import { useContext, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, type EdgeInsets, type Metrics } from 'react-native-safe-area-context';
import type { TradingStamp } from '@makan/contracts';
import { useKioskFonts } from './fonts.ts';
import { colour } from './tokens.ts';

/**
 * The root frame of every station screen (RATIONALE 3.4). A test outlet
 * carries no band or other test mark (Joel 2026-11-15, "B Nothing"): `trading`
 * stays a prop so every screen is still framed with its outlet's stamp, null
 * on a kiosk not set up yet, which has no outlet.
 * Nothing shows until the kiosk's faces load, so no screen flashes in a
 * fallback face. On Android the app draws edge to edge: the frame keeps the
 * screen clear of the status bar and the gesture bar.
 */
export function StationFrame({ children }: { readonly trading: TradingStamp | null; readonly children: ReactNode }) {
  const loaded = useKioskFonts();
  const insets = useInsets();
  return <View style={[styles.frame, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>{loaded && <View style={styles.screen}>{children}</View>}</View>;
}

const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Insets of zero until the device reports its own, so the first frame draws at once (the web, tests). */
const NO_INSETS_YET: Metrics = { frame: { x: 0, y: 0, width: 0, height: 0 }, insets: NO_INSETS };

/**
 * The app's root (main.tsx, which renders the entry `#entry` picks): the device's safe-area insets for every frame
 * under it, and dark status bar icons (the bar sits over the light ground).
 */
export function StationRoot({ children }: { readonly children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={NO_INSETS_YET}>
      <StatusBar style="dark" />
      {children}
    </SafeAreaProvider>
  );
}

/** The insets left for this part of the screen: none outside a StationRoot (a test renders a screen alone). */
export function useInsets(): EdgeInsets {
  return useContext(SafeAreaInsetsContext) ?? NO_INSETS;
}

/** `children` drawn as if nothing sits below them: the part under them (the demo strip) keeps the bottom inset. */
export function BottomTaken({ children }: { readonly children: ReactNode }) {
  const insets = useInsets();
  return <SafeAreaInsetsContext.Provider value={{ ...insets, bottom: 0 }}>{children}</SafeAreaInsetsContext.Provider>;
}

const styles = StyleSheet.create({
  frame: { flex: 1, height: '100%', backgroundColor: colour.ground },
  screen: { flex: 1, minHeight: 0 },
});
