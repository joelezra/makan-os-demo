import { useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from './text.tsx';
import { Touch } from './touch.tsx';
import { useKioskFonts } from './fonts.ts';
import { BottomTaken, useInsets } from './frame.tsx';
import { colour, face, type } from './tokens.ts';

/** The demo panel's width beside the kiosk. */
const PANEL_WIDTH = 360;

/**
 * The narrowest kiosk the panel may stand beside: below it (a phone, a narrow
 * window) the kiosk takes the whole window and the panel folds away behind
 * the Demo controls strip pinned under it, so the kiosk is never squeezed
 * into a thin column.
 */
const KIOSK_BESIDE_PANEL = 720;

/**
 * The kiosk with the demo panel beside it (laptop) or folded under it (a
 * narrow window: closed at first, opened over the lower part of the kiosk so
 * the bowl bar stays in sight), or alone (a station with real devices).
 * Touches anywhere count as activity.
 */
export function KioskLayout({ kiosk, panel, onActivity }: { readonly kiosk: ReactNode; readonly panel?: ReactNode; readonly onActivity: () => void }) {
  const screen = useWindowDimensions();
  const [open, setOpen] = useState(false);
  // The layout reaches the bottom edge, not the kiosk's frame inside it: the gesture bar's inset is kept here.
  const { bottom } = useInsets();
  // The strip's label and the panel beside the kiosk wait for the kiosk's faces like the frame does: text measured in the fallback face is not measured again on Android, so it clips once the wider face arrives.
  const loaded = useKioskFonts();
  if (panel !== undefined && screen.width < KIOSK_BESIDE_PANEL + PANEL_WIDTH) {
    return (
      <View style={[styles.column, { paddingBottom: bottom }]} onTouchStart={onActivity} onPointerDown={onActivity}>
        <View style={styles.kiosk} testID="kiosk">
          <BottomTaken>{kiosk}</BottomTaken>
          {open && <View style={styles.panelOver}>{panel}</View>}
        </View>
        {loaded && (
          <Touch
            testID="demo-toggle"
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => {
              setOpen(!open);
            }}
            style={styles.toggle}
          >
            <Text style={styles.toggleText}>{open ? 'Hide demo controls' : 'Demo controls'}</Text>
            <Text style={styles.toggleMark}>{open ? '▾' : '▴'}</Text>
          </Touch>
        )}
      </View>
    );
  }
  return (
    <View style={[styles.row, { paddingBottom: bottom }]} onTouchStart={onActivity} onPointerDown={onActivity}>
      <View style={styles.kiosk} testID="kiosk">
        <BottomTaken>{kiosk}</BottomTaken>
      </View>
      {panel !== undefined && open && <View style={styles.drawer}>{loaded && panel}</View>}
      {panel !== undefined && loaded && (
        <Touch
          testID="demo-toggle"
          accessibilityRole="button"
          accessibilityLabel={open ? 'Hide demo controls' : 'Demo controls'}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            setOpen(!open);
          }}
          style={[styles.tab, open ? { right: PANEL_WIDTH } : { right: 0 }]}
        >
          <Text style={styles.tabMark}>{open ? '›' : '‹'}</Text>
          <Text style={styles.tabText}>Demo</Text>
        </Touch>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, height: '100%', flexDirection: 'row', backgroundColor: colour.panel },
  column: { flex: 1, height: '100%', backgroundColor: colour.panel },
  kiosk: { flex: 1, minWidth: 0, minHeight: 0, backgroundColor: colour.ground },
  drawer: { position: 'absolute', top: 0, right: 0, bottom: 0, width: PANEL_WIDTH, borderLeftWidth: 1, borderLeftColor: colour.panelButtonLine, boxShadow: '-12px 0 32px rgba(0,0,0,0.28)', backgroundColor: colour.panel },
  tab: { position: 'absolute', top: '45%', width: 30, paddingVertical: 12, alignItems: 'center', gap: 6, backgroundColor: colour.panel, borderTopLeftRadius: 10, borderBottomLeftRadius: 10, opacity: 0.85 },
  tabMark: { fontFamily: face.textSemi, fontSize: type.panel, color: colour.panelHead },
  tabText: { fontFamily: face.textSemi, fontSize: 11, letterSpacing: 0.4, color: colour.panelButtonInk },
  // Over the lower part of the kiosk: the bowl bar on top stays in sight while the panel weighs a bowl.
  panelOver: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%', borderTopWidth: 1, borderTopColor: colour.panelButtonLine, boxShadow: '0 -12px 32px rgba(0,0,0,0.28)' },
  toggle: { height: 48, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colour.panel, borderTopWidth: 1, borderTopColor: colour.panelButtonLine },
  toggleText: { fontFamily: face.textSemi, fontSize: type.panel, letterSpacing: 0.4, color: colour.panelButtonInk },
  toggleMark: { fontFamily: face.textSemi, fontSize: type.panel, color: colour.panelHead },
});
