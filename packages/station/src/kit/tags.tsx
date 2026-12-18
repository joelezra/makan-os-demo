import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { TickIcon } from './icons.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';
import { Touch } from './touch.tsx';

/** The buzzer and clip page under its scan demo: the title and the steps, with room to breathe. */
export function TagsPage({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={[styles.page, phone && phoneStyles.page]}>
      <Text style={[styles.title, phone && phoneStyles.title]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The steps of the page, one under the other. */
export function TagSteps({ children }: { readonly children: ReactNode }) {
  const phone = usePhone();
  return <View style={[styles.steps, phone && phoneStyles.steps]}>{children}</View>;
}

/**
 * One thing to scan before paying (the buzzer, a clip), as a row: `on` is
 * the one to scan now (the brand's line and ground, and its number filled,
 * never colour alone: its status says so in words), `wait` comes after it,
 * `done` shows its tick, the number read and a way to change it. `compact`
 * (an order of several bowls, so many rows): a shorter row whose note shows
 * only while it is the one to scan, so every row fits with no scroll. With
 * no `index` (the only row on the page) there is no number to count by: the
 * circle shows only its tick once done.
 */
export function TagStep({ testID, index, state, title, note, status, number, changeLabel, onChange, compact = false }: { readonly testID: string; readonly index?: number; readonly state: 'on' | 'wait' | 'done'; readonly title: string; readonly note: string; readonly status?: string; readonly number?: number; readonly changeLabel: string; readonly onChange: () => void; readonly compact?: boolean }) {
  const phone = usePhone();
  const on = state === 'on';
  const done = state === 'done';
  return (
    <View style={[styles.step, phone && phoneStyles.step, compact && styles.stepCompact, on && styles.stepOn]} testID={testID}>
      {(done || index !== undefined) && <View style={[styles.dot, phone && phoneStyles.dot, on && styles.dotOn, done && styles.dotDone]}>{done ? <TickIcon size={phone ? 18 : 26} tint={colour.surface} /> : <Text style={[styles.dotText, phone && phoneStyles.dotText, on && styles.dotTextOn]}>{String(index)}</Text>}</View>}
      <View style={styles.words}>
        <Text style={[styles.stepTitle, phone && phoneStyles.stepTitle]}>{title}</Text>
        {(!compact || on) && <Text style={[styles.stepNote, phone && phoneStyles.stepNote]}>{note}</Text>}
      </View>
      {done && number !== undefined ? (
        <View style={styles.read}>
          <Text style={[styles.readNumber, phone && phoneStyles.readNumber]} testID={`${testID}-number`}>
            {String(number)}
          </Text>
          <Touch testID={`${testID}-change`} onPress={onChange} accessibilityRole="button" style={({ pressed }) => [styles.change, pressed && styles.pressed]}>
            <Text style={[styles.changeText, phone && phoneStyles.changeText]}>{changeLabel}</Text>
          </Touch>
        </View>
      ) : (
        status !== undefined && <Text style={[styles.status, phone && phoneStyles.status, on && styles.statusOn]}>{status}</Text>
      )}
    </View>
  );
}

/**
 * The page's foot: the way back, what the middle holds now (the way to type,
 * or Pay), and the amount to pay on the right; `note` (the wait before
 * typing) goes on its own line under them, across the foot's width, as the
 * order page's footer says what is missing.
 */
export function TagsFoot({ back, children, note, amountLabel, amount }: { readonly back: ReactNode; readonly children?: ReactNode; readonly note?: string; readonly amountLabel: string; readonly amount: string }) {
  const phone = usePhone();
  return (
    <>
      <View style={[styles.foot, phone && phoneStyles.foot]}>
        {back}
        <View style={styles.footMiddle}>{children}</View>
        <View style={styles.footAmount}>
          <Text style={[styles.amountLabel, phone && phoneStyles.amountLabel]}>{amountLabel}</Text>
          <Text style={[styles.amount, phone && phoneStyles.amount]} testID="tags-amount">
            {amount}
          </Text>
        </View>
      </View>
      {note !== undefined && (
        <Text style={[styles.footNote, phone && phoneStyles.footNote]} testID="tags-note">
          {note}
        </Text>
      )}
    </>
  );
}

/** A number the diner takes away, big (the buzzer on the last screen), with its label above. */
export function BigNumber({ label, value, testID }: { readonly label: string; readonly value: string; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <View style={[styles.big, phone && phoneStyles.big]}>
      <Text style={[styles.bigLabel, phone && phoneStyles.head]}>{label}</Text>
      <Text style={[styles.bigValue, phone && phoneStyles.bigValue]} testID={testID}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: 0, paddingTop: 26, paddingHorizontal: 30, gap: space.m },
  title: { fontFamily: face.textBold, fontSize: 32, lineHeight: 38, color: colour.ink },
  steps: { gap: space.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: 18, minHeight: 118, paddingVertical: 14, paddingHorizontal: 18, borderWidth: 3, borderColor: colour.line, borderRadius: radius.tile, backgroundColor: colour.surface },
  stepCompact: { minHeight: 72, paddingVertical: 10 },
  stepOn: { borderColor: colour.brand, backgroundColor: colour.lateSoft },
  dot: { width: 52, height: 52, borderRadius: 26, flexShrink: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.sunk },
  dotOn: { backgroundColor: colour.brand },
  dotDone: { backgroundColor: colour.ok },
  dotText: { fontFamily: face.textBold, fontSize: 24, color: colour.muted },
  dotTextOn: { color: colour.onBrand },
  words: { flex: 1, minWidth: 0, gap: space.xs },
  stepTitle: { fontFamily: face.textBold, fontSize: 22, lineHeight: 27, color: colour.ink },
  stepNote: { fontFamily: face.text, fontSize: 17, lineHeight: 23, color: colour.muted },
  status: { fontFamily: face.textSemi, fontSize: 18, color: colour.muted, textAlign: 'right', flexShrink: 0 },
  statusOn: { color: colour.late },
  read: { alignItems: 'flex-end', flexShrink: 0 },
  readNumber: { fontFamily: face.textBold, fontSize: 34, lineHeight: 38, color: colour.ok, fontVariant: ['tabular-nums'] },
  change: { minHeight: 44, minWidth: 72, alignItems: 'flex-end', justifyContent: 'center' },
  changeText: { fontFamily: face.textSemi, fontSize: 16, color: colour.ink, textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  footMiddle: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  footAmount: { alignItems: 'flex-end', flexShrink: 0 },
  footNote: { fontFamily: face.text, fontSize: type.small, lineHeight: type.small * 1.45, color: colour.muted },
  amountLabel: { fontFamily: face.text, fontSize: 15, color: colour.muted },
  amount: { fontFamily: face.textBold, fontSize: 26, color: colour.ink, fontVariant: ['tabular-nums'] },
  big: { alignItems: 'center', gap: space.xs, paddingVertical: space.ml, paddingHorizontal: 56, borderRadius: radius.card, backgroundColor: colour.ink },
  bigLabel: { fontFamily: face.textSemi, fontSize: type.tagTitle, color: colour.barMeta },
  bigValue: { fontFamily: face.textBold, fontSize: type.bigNumber, lineHeight: type.bigNumber * 1.1, color: colour.surface, fontVariant: ['tabular-nums'] },
});

const phoneStyles = StyleSheet.create({
  page: { paddingTop: space.sm, paddingHorizontal: space.m, gap: space.s },
  title: { fontSize: 22, lineHeight: 27 },
  steps: { gap: space.s },
  step: { gap: space.sm, minHeight: 84, paddingVertical: space.s, paddingHorizontal: space.sm },
  dot: { width: 36, height: 36, borderRadius: 18 },
  dotText: { fontSize: 17 },
  stepTitle: { fontSize: 16, lineHeight: 20 },
  stepNote: { fontSize: 14, lineHeight: 18 },
  status: { fontSize: 14 },
  readNumber: { fontSize: 24, lineHeight: 28 },
  changeText: { fontSize: 14 },
  foot: { gap: space.s },
  footNote: { fontSize: type.smallPhone, lineHeight: type.smallPhone * 1.45 },
  amountLabel: { fontSize: 13 },
  amount: { fontSize: 19 },
  head: { fontSize: type.tagTitlePhone },
  big: { paddingHorizontal: space.xl },
  bigValue: { fontSize: type.bigNumberPhone, lineHeight: type.bigNumberPhone * 1.1 },
});
