import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from './text.tsx';
import { TickIcon } from './icons.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';
import { Touch } from './touch.tsx';
import { native, quad, useReducedMotion } from './motion.ts';
import { BillAmount } from './bill-column.tsx';

/**
 * A member's voucher on the order page (Joel's voucher UX, 2026-11-18): the
 * vouchers to pick from, and the chip in the top right corner that tracks
 * the minimum spend. The screen says the words and the amounts; these parts
 * draw them.
 */

/** Sizes in px these parts alone use. */
const size = { chipWidth: 272, chipWidthPhone: 196, chipMost: 380, chipMostPhone: 260, inset: space.m, title: 20, titlePhone: 15, detail: 15, detailPhone: 12, meter: 8, icon: 22, iconPhone: 16, cardTitle: 28, cardName: 18, cardTerms: 17 } as const;

/** A voucher: a ticket with its two notches. */
export function TicketIcon({ size: px, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={px} height={px} viewBox="0 0 24 24" fill="none">
      <Path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.2a2.8 2.8 0 0 0 0 5.6V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.2a2.8 2.8 0 0 0 0-5.6z" fill={tint} />
      <Path d="M14.5 6.5v11" stroke={colour.surface} strokeWidth={1.6} strokeDasharray="1.6 1.8" />
      <Circle cx={9} cy={12} r={1.7} fill={colour.surface} />
    </Svg>
  );
}

/** How far the minimum is reached (0 to 1), as a bar: the brand's red on the way, green once reached. */
export function VoucherMeter({ progress, reached }: { readonly progress: number; readonly reached: boolean }) {
  const share = Math.min(1, Math.max(0, progress));
  return (
    <View style={styles.meter} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      <View style={[styles.meterFill, { width: `${String(share * 100)}%` }, reached && styles.meterDone]} />
    </View>
  );
}

/**
 * The voucher in use, as a chip in the page's top right corner, over the ad
 * banner, clear of the rail's Start over and dining toggle and of every
 * price. `progress` (0 to 1) draws the meter toward the minimum; null has
 * none (no minimum). `unlocked` turns it the success colour with a tick, and
 * a short pulse when it turns. `arrive` says how it came: `fly` shrinks it in
 * from the middle of the screen, where the pop-up was, into its corner;
 * with reduced motion it fades in where it sits; `still` draws it there.
 * A tap opens the voucher's details; `disabled` (a sheet is up) takes none.
 */
export function VoucherChip({ title, detail, progress, unlocked, arrive, label, onPress, disabled = false, testID = 'voucher-chip' }: { readonly title: string; readonly detail?: string; readonly progress: number | null; readonly unlocked: boolean; readonly arrive: 'fly' | 'still'; readonly label: string; readonly onPress: () => void; readonly disabled?: boolean; readonly testID?: string }) {
  const phone = usePhone();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const width = phone ? size.chipWidthPhone : size.chipWidth;
  const flying = arrive === 'fly';
  const shown = useRef(new Animated.Value(flying ? 0 : 1)).current;
  const travel = useRef(new Animated.Value(flying ? 0 : 1)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  // From the middle of the page (where the pop-up stood) to the corner: the chip's centre sits `inset` and half its width in from the right.
  const fromX = window.width / 2 - (window.width - size.inset - width / 2);
  const fromY = window.height / 2 - size.inset - 50;
  useEffect(() => {
    if (!flying || reduced === undefined) return;
    const motion = reduced
      ? Animated.timing(shown, { toValue: 1, duration: 220, easing: Easing.out(quad), useNativeDriver: native })
      : Animated.parallel([
          Animated.timing(shown, { toValue: 1, duration: 120, useNativeDriver: native }),
          Animated.timing(travel, { toValue: 1, duration: 560, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: native }),
        ]);
    if (reduced) travel.setValue(1);
    motion.start();
    return () => {
      motion.stop();
      shown.setValue(1);
      travel.setValue(1);
    };
  }, [flying, reduced, shown, travel]);
  const was = useRef(unlocked);
  useEffect(() => {
    const turned = unlocked && !was.current;
    was.current = unlocked;
    if (!turned || reduced !== false) return;
    const beat = Animated.sequence([
      Animated.timing(pulse, { toValue: 1.08, duration: 140, easing: Easing.out(quad), useNativeDriver: native }),
      Animated.timing(pulse, { toValue: 1, duration: 220, easing: Easing.inOut(quad), useNativeDriver: native }),
    ]);
    beat.start();
    return () => {
      beat.stop();
      pulse.setValue(1);
    };
  }, [unlocked, reduced, pulse]);
  const motion = {
    opacity: shown,
    transform: [
      { translateX: travel.interpolate({ inputRange: [0, 1], outputRange: [fromX, 0] }) },
      { translateY: travel.interpolate({ inputRange: [0, 1], outputRange: [fromY, 0] }) },
      { scale: Animated.multiply(travel.interpolate({ inputRange: [0, 1], outputRange: [1.7, 1] }), pulse) },
    ],
  };
  const icon = phone ? size.iconPhone : size.icon;
  return (
    <Animated.View style={[styles.corner, { minWidth: width, maxWidth: phone ? size.chipMostPhone : size.chipMost }, motion]} pointerEvents="box-none">
      <Touch testID={testID} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={({ pressed }) => [styles.chip, phone && phoneStyles.chip, unlocked && styles.chipDone, pressed && styles.chipPressed]}>
        <View style={styles.chipHead}>
          {unlocked ? (
            <View style={[styles.tick, { width: icon, height: icon, borderRadius: icon / 2 }]}>
              <TickIcon size={icon - 8} tint={colour.surface} />
            </View>
          ) : (
            <TicketIcon size={icon} tint={colour.brand} />
          )}
          <Text style={[styles.chipTitle, phone && phoneStyles.chipTitle, unlocked && styles.chipTitleDone]} numberOfLines={2}>
            {title}
          </Text>
        </View>
        {progress !== null && !unlocked && <VoucherMeter progress={progress} reached={false} />}
        {detail !== undefined && (
          <Text style={[styles.chipDetail, phone && phoneStyles.chipDetail]} numberOfLines={2}>
            {detail}
          </Text>
        )}
      </Touch>
    </Animated.View>
  );
}

/** A quiet line where the chip would sit: vouchers need something first (a typed phone: scan the member QR). */
export function VoucherHint({ text, testID = 'voucher-hint' }: { readonly text: string; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <View style={[styles.corner, { width: phone ? size.chipWidthPhone : size.chipWidth }]} pointerEvents="none">
      <View style={[styles.hint, phone && phoneStyles.chip]}>
        <TicketIcon size={phone ? size.iconPhone : size.icon} tint={colour.muted2} />
        <Text style={[styles.hintText, phone && phoneStyles.chipDetail]} testID={testID}>
          {text}
        </Text>
      </View>
    </View>
  );
}

/**
 * One voucher to pick: what it takes off (big), its name, and its terms.
 * `off` greys it with the reason it cannot be used on this order (one for
 * dine in only on a takeaway order), and a tap does nothing.
 */
export function VoucherCard({ title, name, terms, off, onPress, testID }: { readonly title: string; readonly name: string; readonly terms: string; readonly off?: string; readonly onPress: () => void; readonly testID?: string }) {
  const phone = usePhone();
  const usable = off === undefined;
  return (
    <Touch testID={testID} onPress={onPress} disabled={!usable} accessibilityRole="button" accessibilityState={{ disabled: !usable }} style={({ pressed }) => [styles.card, phone && phoneStyles.card, !usable && styles.cardOff, pressed && usable && styles.cardPressed]}>
      <View style={[styles.stub, !usable && styles.stubOff]}>
        <TicketIcon size={phone ? 28 : 40} tint={colour.surface} />
      </View>
      <View style={styles.cardWords}>
        <Text style={[styles.cardTitle, phone && phoneStyles.cardTitle, !usable && styles.offInk]}>{title}</Text>
        <Text style={[styles.cardName, phone && phoneStyles.cardName, !usable && styles.offInk]}>{name}</Text>
        <Text style={[styles.cardTerms, phone && phoneStyles.cardTerms]}>{off ?? terms}</Text>
      </View>
    </Touch>
  );
}

/** The vouchers to pick from, one under another across the pop-up. */
export function VoucherCards({ children }: { readonly children: ReactNode }) {
  const phone = usePhone();
  return <View style={[styles.cards, phone && phoneStyles.cards]}>{children}</View>;
}

/** The voucher's line on the bill: a ticket where a photo would be, its name, and the amount it takes off, in green. */
export function BillDiscount({ name, detail, amount, testID = 'bill-discount' }: { readonly name: string; readonly detail: string; readonly amount: string; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <View style={[styles.line, phone && phoneStyles.line]} testID={testID}>
      <View style={[styles.lineIcon, phone && phoneStyles.lineIcon]}>
        <TicketIcon size={phone ? 26 : 34} tint={colour.ok} />
      </View>
      <View style={styles.lineWords}>
        <Text style={[styles.lineName, phone && phoneStyles.lineName]}>{name}</Text>
        <Text style={[styles.lineNote, phone && phoneStyles.lineNote]}>{detail}</Text>
      </View>
      <BillAmount amount={amount} tone="ok" testID={`${testID}-amount`} />
    </View>
  );
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', top: size.inset, right: size.inset },
  chip: { gap: space.s, paddingTop: space.sm, paddingBottom: space.sm, paddingHorizontal: space.m, borderRadius: radius.button, backgroundColor: colour.surface, borderWidth: 1, borderColor: colour.line2, boxShadow: '0 10px 28px rgba(0,0,0,0.22)' },
  chipDone: { backgroundColor: colour.okSoft, borderColor: colour.ok },
  chipPressed: { backgroundColor: colour.ground },
  chipHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  chipTitle: { flexShrink: 1, fontFamily: face.textBold, fontSize: size.title, lineHeight: size.title * 1.2, color: colour.ink },
  chipTitleDone: { color: colour.ok },
  chipDetail: { fontFamily: face.textMedium, fontSize: size.detail, lineHeight: size.detail * 1.3, color: colour.muted, fontVariant: ['tabular-nums'] },
  tick: { backgroundColor: colour.ok, alignItems: 'center', justifyContent: 'center' },
  meter: { height: size.meter, borderRadius: size.meter / 2, backgroundColor: colour.sunk, overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: size.meter / 2, backgroundColor: colour.brand },
  meterDone: { backgroundColor: colour.ok },
  hint: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: space.sm, paddingHorizontal: space.m, borderRadius: radius.button, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colour.line },
  hintText: { flexShrink: 1, fontFamily: face.textMedium, fontSize: size.detail, lineHeight: size.detail * 1.3, color: colour.ink2 },
  cards: { alignSelf: 'stretch', gap: space.m },
  card: { flexDirection: 'row', alignItems: 'stretch', minHeight: 120, borderRadius: radius.tile, borderWidth: 2, borderColor: colour.line2, backgroundColor: colour.surface, overflow: 'hidden' },
  cardOff: { backgroundColor: colour.ground, borderColor: colour.line },
  cardPressed: { backgroundColor: colour.ground, borderColor: colour.brand },
  stub: { width: 88, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.brand },
  stubOff: { backgroundColor: colour.off },
  cardWords: { flex: 1, minWidth: 0, justifyContent: 'center', gap: space.xs, paddingVertical: space.m, paddingHorizontal: space.ml },
  cardTitle: { fontFamily: face.textBold, fontSize: size.cardTitle, lineHeight: size.cardTitle * 1.15, color: colour.ink },
  cardName: { fontFamily: face.textSemi, fontSize: size.cardName, lineHeight: size.cardName * 1.25, color: colour.ink2 },
  cardTerms: { fontFamily: face.text, fontSize: size.cardTerms, lineHeight: size.cardTerms * 1.3, color: colour.muted },
  offInk: { color: colour.offInk },
  line: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colour.divider },
  lineIcon: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: colour.okSoft, alignItems: 'center', justifyContent: 'center' },
  lineWords: { flex: 1, minWidth: 0 },
  lineName: { fontFamily: face.textSemi, fontSize: type.lineName, color: colour.ink },
  lineNote: { fontFamily: face.text, fontSize: type.lineNote, color: colour.muted, marginTop: space.xs },
});

const phoneStyles = StyleSheet.create({
  chip: { gap: space.xs, paddingVertical: space.s, paddingHorizontal: space.sm },
  chipTitle: { fontSize: size.titlePhone, lineHeight: size.titlePhone * 1.2 },
  chipDetail: { fontSize: size.detailPhone, lineHeight: size.detailPhone * 1.3 },
  cards: { gap: space.sm },
  card: { minHeight: 84 },
  cardTitle: { fontSize: 20, lineHeight: 23 },
  cardName: { fontSize: 15, lineHeight: 19 },
  cardTerms: { fontSize: 14, lineHeight: 18 },
  line: { gap: space.sm, paddingVertical: 10 },
  lineIcon: { width: 52, height: 52 },
  lineName: { fontSize: type.lineNamePhone },
  lineNote: { fontSize: type.lineNotePhone },
});
