import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import Svg, { Circle, Path } from 'react-native-svg';
import { AlertIcon } from './icons.tsx';
import { Heading } from './kiosk.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';
import { Touch } from './touch.tsx';

/** A number the diner holds, on the pay screen's top line: its label, its number, and the testID that number is read by. */
export type PayTag = { readonly label: string; readonly value: string; readonly testID: string };

/** The pay screen's top line: the amount to pay (none when the bill cannot be priced), and, each set apart by a rule, the numbers the diner holds (the buzzer, the bowls' clips) side by side on the right. */
export function PayAmount({ label, amount, tags }: { readonly label: string; readonly amount?: string; readonly tags: readonly PayTag[] }) {
  const phone = usePhone();
  return (
    <View style={[styles.amountBar, phone && phoneStyles.amountBar]}>
      {amount !== undefined && (
        <View style={[styles.amountPart, styles.amountMain]}>
          <Text style={[styles.amountLabel, phone && phoneStyles.amountLabel]}>{label}</Text>
          <Text style={[styles.amount, phone && phoneStyles.amount]} testID="pay-amount">
            {amount}
          </Text>
        </View>
      )}
      {tags.length > 0 && (
        <View style={[styles.amountTags, phone && phoneStyles.amountTags]}>
          {tags.map((tag) => (
            <View key={tag.testID} style={[styles.amountPart, styles.amountTag, phone && phoneStyles.amountTag]}>
              <Text style={[styles.amountLabel, phone && phoneStyles.amountLabel]}>{tag.label}</Text>
              <Text style={[styles.amount, phone && phoneStyles.amount]} testID={tag.testID}>
                {tag.value}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** The mark's full size, and its icon's, on a kiosk and on a phone. */
const MARK = { kiosk: { mark: 168, icon: 78 }, phone: { mark: 64, icon: 32 } } as const;

/** What each card measured, by its testID: its mark slot's room and its note's height. MethodCards draws every mark at the least room and holds every note at the tallest, so the cards in a row line up. */
type Measured = Readonly<Record<string, number>>;
const MarkRoom = createContext<{ readonly rooms: Measured; readonly notes: Measured; readonly report: (what: 'rooms' | 'notes', testID: string, height: number) => void }>({ rooms: {}, notes: {}, report: () => undefined });

/** The question and the ways to pay, side by side and centred in the screen's height on the kiosk, or one under the other on a phone. */
export function MethodCards({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const phone = usePhone();
  const [measured, setMeasured] = useState<{ readonly rooms: Measured; readonly notes: Measured }>({ rooms: {}, notes: {} });
  const report = useCallback((what: 'rooms' | 'notes', testID: string, height: number) => {
    setMeasured((was) => (was[what][testID] === height ? was : { ...was, [what]: { ...was[what], [testID]: height } }));
  }, []);
  return (
    <View style={[styles.choice, phone && phoneStyles.choice]}>
      <Heading>{title}</Heading>
      <MarkRoom.Provider value={{ ...measured, report }}>
        <View style={[styles.methods, phone && phoneStyles.methods]}>{children}</View>
      </MarkRoom.Provider>
    </View>
  );
}

/**
 * One way to pay, as a big card: its mark, its name and a note. The card is as
 * tall as the screen leaves it (MethodCards), so the mark is what gives when
 * that is less than the card's content: it shrinks to the room its slot gets
 * (the least any card's slot gets), and the name and the note stay whole
 * inside the card's border.
 */
export function MethodCard({ kind, name, note, onPress, testID }: { readonly kind: 'qr' | 'card'; readonly name: string; readonly note: string; readonly onPress: () => void; readonly testID: string }) {
  const phone = usePhone();
  const full = MARK[phone ? 'phone' : 'kiosk'];
  const { rooms, notes, report } = useContext(MarkRoom);
  const mark = Math.min(full.mark, ...Object.values(rooms));
  // Side by side, a note that wraps would lift its card's mark and name above the other's; on a phone the cards stack.
  const noteHeight = phone ? 0 : Math.max(0, ...Object.values(notes));
  const Icon = kind === 'qr' ? ScanMark : CardMark;
  return (
    <Touch testID={testID} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.method, !phone && styles.methodRow, phone && phoneStyles.method, pressed && styles.pressed]}>
      <View style={[styles.methodSlot, { height: full.mark }]} onLayout={(event) => { report('rooms', testID, event.nativeEvent.layout.height); }}>
        <View style={[styles.methodMark, { width: mark, height: mark, borderRadius: mark / 2 }]}>
          <Icon size={Math.round((mark * full.icon) / full.mark)} tint={colour.brand} />
        </View>
      </View>
      <Text style={[styles.methodName, phone && phoneStyles.methodName]}>{name}</Text>
      <View style={[styles.methodNoteBox, { minHeight: noteHeight }]}>
        <Text style={[styles.methodNote, phone && phoneStyles.methodNote]} onLayout={(event) => { report('notes', testID, event.nativeEvent.layout.height); }}>{note}</Text>
      </View>
    </Touch>
  );
}

/** A QR code read by a phone: three corner squares and the scattered modules, in light strokes. */
function ScanMark({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d={`${box(3, 3, 5, 5, 1)}${box(16, 3, 5, 5, 1)}${box(3, 16, 5, 5, 1)}`} />
      <Path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1" />
    </Svg>
  );
}

/** A bank card: its outline and the magnetic stripe, in light strokes. */
function CardMark({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d={`${box(2, 5, 20, 14, 2)}M2 10h20`} />
    </Svg>
  );
}

/** A wait on a payment (a spinner, or what it shows under its head: the QR) or a payment that did not go through (alert): its head and a note. */
export function PayWait({ tone, head, note, children }: { readonly tone: 'waiting' | 'problem'; readonly head: string; readonly note?: string; readonly children?: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={[styles.wait, phone && phoneStyles.wait, tone === 'problem' && styles.waitProblem]} accessibilityRole={tone === 'problem' ? 'alert' : 'none'} testID={`pay-${tone}`}>
      {tone === 'problem' ? <AlertIcon size={phone ? 44 : 96} tint={colour.late} /> : children === undefined && <ActivityIndicator size={phone ? 'large' : 88} color={colour.brand} />}
      <Text style={[styles.waitHead, phone && phoneStyles.waitHead]}>{head}</Text>
      {note !== undefined && <Text style={[styles.waitNote, phone && phoneStyles.waitNote]}>{note}</Text>}
      {children}
    </View>
  );
}

/**
 * A payment that did not go through, or an order it ended: a calm alert mark,
 * what happened, the next step, and, set apart, the line that says when the
 * order ends. The buttons that answer it are the screen's footer.
 */
export function PayProblem({ head, note, warning, testID }: { readonly head: string; readonly note?: string; readonly warning?: string; readonly testID: string }) {
  const phone = usePhone();
  const mark = phone ? 72 : 144;
  return (
    <View style={[styles.wait, phone && phoneStyles.wait]} accessibilityRole="alert" testID={testID}>
      <View style={[styles.problemMark, { width: mark, height: mark, borderRadius: mark / 2 }]}>
        <WarningMark size={Math.round(mark * 0.42)} tint={colour.brand} />
      </View>
      <Text style={[styles.waitHead, phone && phoneStyles.waitHead]}>{head}</Text>
      {note !== undefined && <Text style={[styles.waitNote, phone && phoneStyles.waitNote]}>{note}</Text>}
      {warning !== undefined && (
        <View style={[styles.warning, phone && phoneStyles.warning]} testID={`${testID}-warning`}>
          <WarningMark size={phone ? 18 : 26} tint={colour.warnInk} />
          <Text style={[styles.warningText, phone && phoneStyles.warningText]}>{warning}</Text>
        </View>
      )}
    </View>
  );
}

/** A warning triangle with its mark: the sign of something to heed, never of a fault. */
function WarningMark({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <Path d="M12 9v4M12 17h.01" />
    </Svg>
  );
}

/** A rounded rectangle as a path: the drawings use paths only. */
const box = (x: number, y: number, w: number, h: number, r: number) => `M${String(x + r)} ${String(y)}h${String(w - 2 * r)}a${String(r)} ${String(r)} 0 0 1 ${String(r)} ${String(r)}v${String(h - 2 * r)}a${String(r)} ${String(r)} 0 0 1 ${String(-r)} ${String(r)}h${String(-(w - 2 * r))}a${String(r)} ${String(r)} 0 0 1 ${String(-r)} ${String(-r)}v${String(-(h - 2 * r))}a${String(r)} ${String(r)} 0 0 1 ${String(r)} ${String(-r)}z`;

/**
 * Where to look while the terminal is asked: the bottom edge of this screen,
 * an arrow down, and the card terminal under it with its own screen lit. The
 * eye goes to the terminal, which is where the diner taps, inserts or shows
 * the QR. A drawing, not a photo: it reads at a glance in any language.
 */
export function TerminalBelow() {
  const phone = usePhone();
  const width = phone ? 231 : 420;
  return (
    <View testID="terminal-below" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={width * (300 / 220)} viewBox="0 0 220 300">
        {/* The kiosk's own bottom edge. */}
        <Path d={box(10, 4, 200, 14, 7)} fill={colour.line} />
        {/* The arrow down to the terminal. */}
        <Path d="M110 34v52M88 66l22 22 22-22" stroke={colour.brand} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {/* The terminal: its body, its lit screen and its keys. */}
        <Path d={box(50, 110, 120, 184, 18)} fill={colour.ink} />
        <Path d={box(64, 124, 92, 70, 6)} fill={colour.surface} />
        <Path d={box(78, 148, 64, 8, 4)} fill={colour.line} />
        <Path d={box(90, 164, 40, 8, 4)} fill={colour.line} />
        {[0, 1, 2].map((row) => [0, 1, 2].map((col) => <Path key={`${String(row)}${String(col)}`} d={box(72 + col * 28, 210 + row * 24, 20, 14, 4)} fill={colour.muted} />))}
      </Svg>
    </View>
  );
}

/**
 * The time the terminal has left, as a calm ring that empties with it and the
 * time in its middle (`label` is the sentence a screen reader says): no red,
 * no flashing; the wait ends by itself.
 */
export function WaitRing({ left, time, label }: { readonly left: number; readonly time: string; readonly label: string }) {
  const phone = usePhone();
  const size = phone ? 132 : 240;
  const stroke = phone ? 7 : 13;
  const r = (size - stroke) / 2;
  const round = 2 * Math.PI * r;
  const share = Math.min(1, Math.max(0, left));
  return (
    <View style={[styles.ring, { width: size, height: size }]} accessibilityRole="timer" accessibilityLabel={label}>
      <Svg width={size} height={size} style={styles.ringArt}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colour.sunk} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colour.muted} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${String(round)} ${String(round)}`} strokeDashoffset={round * (1 - share)} transform={`rotate(-90 ${String(size / 2)} ${String(size / 2)})`} />
      </Svg>
      <Text style={[styles.countdown, phone && phoneStyles.countdown]} testID="qr-countdown">
        {time}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  amountBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 28, paddingHorizontal: 36, borderRadius: radius.card, backgroundColor: colour.bar },
  amountPart: { gap: space.xs },
  amountMain: { flex: 1, minWidth: 0 },
  // The buzzer sits apart from the amount, centred under its label, behind a thin rule.
  amountTags: { marginLeft: 'auto', flexDirection: 'row', gap: 36 },
  amountTag: { alignItems: 'center', paddingLeft: 36, borderLeftWidth: 2, borderLeftColor: colour.ink2 },
  amountLabel: { fontFamily: face.text, fontSize: type.barMeta, color: colour.barMeta },
  amount: { fontFamily: face.textBold, fontSize: type.amount, lineHeight: type.amount * 1.1, color: colour.surface, fontVariant: ['tabular-nums'] },
  // The cards take the height the body leaves (KioskBody fit), so they end above the footer with their whole border.
  choice: { flex: 1, minHeight: 0, gap: 28 },
  methods: { flex: 1, minHeight: 0, flexDirection: 'row', gap: space.l },
  methodRow: { flex: 1, minWidth: 0 },
  method: { alignItems: 'center', justifyContent: 'center', gap: space.m, padding: space.xl, borderRadius: radius.card, borderWidth: 2, borderColor: colour.line, backgroundColor: colour.surface },
  // Shrinks (to nothing, at worst) when the card is shorter than its content; the name and the note never do.
  methodSlot: { flexShrink: 1, minHeight: 0, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  methodMark: { backgroundColor: colour.lateSoft, alignItems: 'center', justifyContent: 'center' },
  methodName: { fontFamily: face.textSemi, fontSize: type.methodName, color: colour.ink, textAlign: 'center' },
  // Holds the note at the tallest note in the row, its words at the top, so the cards' marks and names line up.
  methodNoteBox: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-start' },
  // A reading measure, so a note breaks into balanced lines, not one word left on its own.
  methodNote: { maxWidth: 330, fontFamily: face.text, fontSize: type.small, lineHeight: type.small * 1.4, color: colour.muted, textAlign: 'center' },
  pressed: { backgroundColor: colour.sunk, transform: [{ translateY: 1 }] },
  wait: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: space.l, padding: 40, borderRadius: radius.card, borderWidth: 1, borderColor: colour.line, backgroundColor: colour.surface },
  waitProblem: { borderColor: colour.late, borderWidth: 2, backgroundColor: colour.lateSoft },
  problemMark: { backgroundColor: colour.lateSoft, alignItems: 'center', justifyContent: 'center' },
  warning: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.ml, borderRadius: radius.tile, backgroundColor: colour.warnSoft },
  warningText: { fontFamily: face.textSemi, fontSize: type.notice, color: colour.warnInk },
  // A reading measure: a long head or note wraps into balanced lines, not one line across the kiosk.
  waitHead: { maxWidth: 820, fontFamily: face.textSemi, fontSize: type.sheetHeading, lineHeight: type.sheetHeading * 1.2, color: colour.ink, textAlign: 'center' },
  waitNote: { maxWidth: 640, fontFamily: face.text, fontSize: type.lead, lineHeight: type.lead * 1.45, color: colour.muted, textAlign: 'center' },
  ring: { alignItems: 'center', justifyContent: 'center' },
  ringArt: { position: 'absolute', top: 0, left: 0 },
  countdown: { fontFamily: face.textMedium, fontSize: type.countdown, color: colour.ink2, fontVariant: ['tabular-nums'], textAlign: 'center' },
});

const phoneStyles = StyleSheet.create({
  amountBar: { gap: space.m, paddingVertical: space.sm, paddingHorizontal: space.m, borderRadius: radius.tile },
  amountLabel: { fontSize: type.barMetaPhone },
  amountTags: { gap: space.m },
  amountTag: { paddingLeft: space.m },
  amount: { fontSize: type.amountPhone, lineHeight: type.amountPhone * 1.1 },
  choice: { flex: 0, justifyContent: 'flex-start', gap: space.ml },
  methods: { flex: 0, flexDirection: 'column', gap: space.sm },
  method: { minHeight: 0, padding: space.m, gap: space.s },
  methodName: { fontSize: type.methodNamePhone },
  methodNote: { fontSize: type.smallPhone },
  wait: { padding: space.ml, gap: space.m },
  warning: { paddingVertical: space.s, paddingHorizontal: space.sm },
  warningText: { fontSize: type.smallPhone },
  waitHead: { fontSize: type.sheetHeadingPhone, lineHeight: type.sheetHeadingPhone * 1.2 },
  waitNote: { fontSize: type.leadPhone, lineHeight: type.leadPhone * 1.45 },
  countdown: { fontSize: type.countdownPhone },
});
