import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { encode } from 'uqr';
import { Text } from './text.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space } from './tokens.ts';
import { native, quad, useReducedMotion } from './motion.ts';

const QUIET_MODULES = 4;
const QR_SIZE = 220;
const QR_SIZE_PHONE = 150;

function qrPath(value: string): { readonly size: number; readonly path: string } {
  const qr = encode(value, { ecc: 'M', border: QUIET_MODULES });
  const runs: string[] = [];
  qr.data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) runs.push(`M${String(x)} ${String(y)}h1v1h-1z`);
    });
  });
  return { size: qr.size, path: runs.join('') };
}

const keepsTouch = {
  onStartShouldSetResponder: () => true,
  onClick: (event: { stopPropagation(): void }) => {
    event.stopPropagation();
  },
} as const;

/**
 * A card a diner scans with their phone: what it gives them, the line on how,
 * and the QR of `value` (a link), large enough for a phone camera at arm's
 * length from the kiosk. A touch on it starts nothing (keepsTouch).
 * `arrive: 'celebrate'` brings it up from below and beats its title twice
 * (the cashback a diner just earned, Joel 2026-12-12); with reduced motion it
 * only fades in.
 */
export function QrCard({ title, note, lead, value, arrive = 'still', testID }: { readonly title: string; readonly note?: string; readonly lead: string; readonly value: string; readonly arrive?: 'celebrate' | 'still'; readonly testID?: string }) {
  const phone = usePhone();
  const qr = useMemo(() => qrPath(value), [value]);
  const side = phone ? QR_SIZE_PHONE : QR_SIZE;
  const reduced = useReducedMotion();
  const celebrating = arrive === 'celebrate';
  const shown = useRef(new Animated.Value(celebrating ? 0 : 1)).current;
  const beat = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!celebrating || reduced === undefined) return;
    const pulse = () => Animated.sequence([
      Animated.timing(beat, { toValue: 1.12, duration: 180, easing: Easing.out(quad), useNativeDriver: native }),
      Animated.timing(beat, { toValue: 1, duration: 260, easing: Easing.inOut(quad), useNativeDriver: native }),
    ]);
    const motion = reduced
      ? Animated.timing(shown, { toValue: 1, duration: 220, easing: Easing.out(quad), useNativeDriver: native })
      : Animated.sequence([Animated.timing(shown, { toValue: 1, duration: 420, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: native }), pulse(), Animated.delay(140), pulse()]);
    motion.start();
    return () => {
      motion.stop();
      shown.setValue(1);
      beat.setValue(1);
    };
  }, [celebrating, reduced, shown, beat]);
  const rise = { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [32, 0] }) }, { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] };
  return (
    <Animated.View style={[styles.card, phone && phoneStyles.card, rise]} testID={testID} {...keepsTouch} {...({ dataSet: { value } } as object)}>
      <View style={styles.words}>
        <Animated.View style={[styles.titleBox, { transform: [{ scale: beat }] }]}>
          <Text style={[styles.title, phone && phoneStyles.title]}>{title}</Text>
        </Animated.View>
        {note !== undefined && <Text style={[styles.note, phone && phoneStyles.note]}>{note}</Text>}
        <Text style={[styles.lead, phone && phoneStyles.lead]}>{lead}</Text>
      </View>
      <View style={styles.plate} accessibilityRole="image" accessibilityLabel={title}>
        <Svg width={side} height={side} viewBox={`0 0 ${String(qr.size)} ${String(qr.size)}`}>
          <Rect width={qr.size} height={qr.size} fill={colour.surface} />
          <Path d={qr.path} fill={colour.ink} />
        </Svg>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: space.l, padding: space.l, borderRadius: radius.card, backgroundColor: colour.okSoft },
  words: { flex: 1, gap: space.s },
  titleBox: { alignSelf: 'flex-start' },
  title: { fontFamily: face.textBold, fontSize: 30, lineHeight: 36, color: colour.ok },
  note: { fontFamily: face.textBold, fontSize: 20, lineHeight: 28, color: colour.ink },
  lead: { fontFamily: face.text, fontSize: 20, lineHeight: 28, color: colour.ink2 },
  plate: { borderRadius: radius.sm, overflow: 'hidden' },
});

const phoneStyles = StyleSheet.create({
  card: { gap: space.m, padding: space.m },
  title: { fontSize: 22, lineHeight: 28 },
  note: { fontSize: 16, lineHeight: 22 },
  lead: { fontSize: 16, lineHeight: 22 },
});
