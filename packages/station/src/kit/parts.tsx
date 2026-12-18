import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { Touch } from './touch.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';

/**
 * The parts a station screen composes (RATIONALE 3.2, R26): only the kit
 * imports react-native, so a screen states what it shows and the kit draws it.
 */
export function Title({ children }: { readonly children: ReactNode }) {
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Body({ children, tone = 'ink' }: { readonly children: ReactNode; readonly tone?: 'ink' | 'muted' }) {
  return <Text style={[styles.body, tone === 'muted' && styles.muted]}>{children}</Text>;
}

/**
 * A full-screen notice at kiosk size: the headline and the line under it,
 * then whatever the notice adds (a staff note), centred in the space the
 * screen leaves above its small cards (`Fill`).
 */
export function NoticeHero({ title, lead, children }: { readonly title: string; readonly lead: string; readonly children?: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={[styles.hero, phone && phoneStyles.hero]}>
      <Text style={[styles.heroTitle, phone && phoneStyles.heroTitle]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[styles.heroLead, phone && phoneStyles.heroLead]}>{lead}</Text>
      {children}
    </View>
  );
}

/** What the staff read on a notice, at kiosk size: a title and one line each. */
export function StaffNote({ title, lines, tone = 'alert' }: { readonly title: string; readonly lines: readonly string[]; readonly tone?: 'alert' | 'info' }) {
  const phone = usePhone();
  const alert = tone === 'alert';
  return (
    <View style={[styles.panel, alert && styles.problems, styles.staffNote, phone && phoneStyles.staffNote]} {...(alert && { accessibilityRole: 'alert' as const })}>
      <Text style={[styles.staffNoteTitle, !alert && styles.staffNoteTitleInfo, phone && phoneStyles.staffNoteTitle]}>{title}</Text>
      {lines.map((line) => (
        <Text key={line} style={[styles.staffNoteLine, phone && phoneStyles.staffNoteLine]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

/**
 * The whole height of the screen: a NoticeHero takes what its other children
 * leave. On a screen shorter than its content (a short laptop window) it
 * scrolls inside the frame, so the frame's ground stays behind every line.
 */
export function Fill({ testID, children }: { readonly testID?: string; readonly children: ReactNode }) {
  return (
    <ScrollView style={styles.fillScroll} contentContainerStyle={styles.fill} {...(testID !== undefined && { testID })}>
      {children}
    </ScrollView>
  );
}

/** A card of the screen, with a small label above it. */
export function Panel({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

/** Label and value side by side. */
export function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

export type ReadingTone = 'ok' | 'pending' | 'fault';

/** A big number with its unit, and a status line under it: a weight on the scale. No value: the device gives none, and the status says why. */
export function Reading({ value, unit, status, tone, testID }: { readonly value: string | undefined; readonly unit: string; readonly status: string; readonly tone: ReadingTone; readonly testID?: string }) {
  return (
    <View style={styles.reading} testID={testID}>
      <View style={styles.readingRow}>
        {/* No value keeps the row's height, so the card does not jump when the device comes back. */}
        <Text style={[styles.readingValue, tone === 'fault' && styles.faded]}>{value ?? '\u00a0'}</Text>
        {value !== undefined && <Text style={[styles.readingUnit, tone === 'fault' && styles.faded]}>{unit}</Text>}
      </View>
      <View style={[styles.status, styles[tone]]}>
        <Text style={[styles.statusText, styles[`${tone}Text`]]}>{status}</Text>
      </View>
    </View>
  );
}

/** A row of choices, one may be marked as chosen. */
export function Choices<T extends string>({ choices, chosen, onChoose }: { readonly choices: readonly { readonly value: T; readonly label: string }[]; readonly chosen?: T; readonly onChoose: (value: T) => void }) {
  return (
    <View style={styles.choices}>
      {choices.map((choice) => {
        const on = choice.value === chosen;
        return (
          <Touch key={choice.value} onPress={() => {
              onChoose(choice.value);
            }} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.choice, on && styles.choiceOn]}>
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{choice.label}</Text>
          </Touch>
        );
      })}
    </View>
  );
}

/** What stops a station from selling, one line each. */
export function Problems({ title, problems }: { readonly title: string; readonly problems: readonly string[] }) {
  return (
    <View style={[styles.panel, styles.problems]} accessibilityRole="alert">
      <Text style={styles.problemsTitle}>{title}</Text>
      {problems.map((problem) => (
        <Text key={problem} style={styles.body}>
          {problem}
        </Text>
      ))}
    </View>
  );
}

export function Stack({ children }: { readonly children: ReactNode }) {
  return <View style={styles.stack}>{children}</View>;
}

const styles = StyleSheet.create({
  title: { color: colour.ink, fontSize: type.title, fontFamily: face.textBold, marginTop: space.m },
  body: { color: colour.ink2, fontFamily: face.text, fontSize: type.body, lineHeight: type.body * 1.35 },
  muted: { color: colour.muted },
  panel: { backgroundColor: colour.surface, borderRadius: radius.button, borderWidth: 1, borderColor: colour.line, padding: space.m, gap: space.s },
  label: { color: colour.muted, fontSize: type.label, fontFamily: face.textBold, textTransform: 'uppercase', letterSpacing: 1 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: space.m },
  factLabel: { color: colour.muted, fontFamily: face.text, fontSize: type.body - 2 },
  factValue: { color: colour.ink, fontSize: type.body - 2, fontFamily: face.textSemi, flexShrink: 1, textAlign: 'right' },
  reading: { alignItems: 'center', gap: space.s, paddingVertical: space.s },
  readingRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  readingValue: { color: colour.ink, fontSize: type.reading, fontFamily: face.textBold, fontVariant: ['tabular-nums'] },
  readingUnit: { color: colour.ink2, fontSize: type.unit, fontFamily: face.textBold },
  faded: { color: colour.muted, opacity: 0.4 },
  status: { borderRadius: radius.pill, paddingVertical: space.xs, paddingHorizontal: space.m },
  statusText: { fontSize: type.label + 2, fontFamily: face.textBold },
  ok: { backgroundColor: colour.okSoft },
  okText: { color: colour.ok },
  pending: { backgroundColor: colour.warnSoft },
  pendingText: { color: colour.warnInk },
  fault: { backgroundColor: colour.lateSoft },
  faultText: { color: colour.late },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  choice: { borderRadius: radius.pill, borderWidth: 1, borderColor: colour.line, backgroundColor: colour.surface, paddingVertical: space.s, paddingHorizontal: space.m, minHeight: 44, justifyContent: 'center' },
  choiceOn: { backgroundColor: colour.ink, borderColor: colour.ink },
  choiceText: { color: colour.ink, fontSize: type.label + 2, fontFamily: face.textSemi },
  choiceTextOn: { color: colour.surface },
  problems: { borderColor: colour.late, backgroundColor: colour.lateSoft },
  problemsTitle: { color: colour.late, fontSize: type.body, fontFamily: face.textBold },
  stack: { gap: space.m },
  // The frame draws edge to edge, so a notice keeps its own inset and a readable width.
  fillScroll: { flex: 1, minHeight: 0 },
  fill: { flexGrow: 1, gap: space.m, width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: space.m, paddingVertical: space.l },
  // Grows into the space the notice has, and never shrinks under its own content.
  hero: { flexGrow: 1, flexShrink: 0, justifyContent: 'center', alignItems: 'center', gap: space.l, paddingVertical: space.xl },
  heroTitle: { color: colour.ink, fontSize: type.noticeHero, lineHeight: type.noticeHero * 1.15, fontFamily: face.textBold, textAlign: 'center' },
  heroLead: { color: colour.ink2, fontFamily: face.text, fontSize: type.noticeLead, lineHeight: type.noticeLead * 1.35, textAlign: 'center' },
  staffNote: { alignSelf: 'stretch', padding: space.l, gap: space.m, marginTop: space.l },
  staffNoteTitle: { color: colour.late, fontSize: type.noticeNote + 2, fontFamily: face.textBold },
  staffNoteTitleInfo: { color: colour.ink },
  staffNoteLine: { color: colour.ink2, fontFamily: face.text, fontSize: type.noticeNote, lineHeight: type.noticeNote * 1.35 },
});

/** The notice parts on a phone's width (usePhone): the kiosk-size type read from a step back would fill a 390 px screen. */
const phoneStyles = StyleSheet.create({
  hero: { gap: space.m, paddingVertical: space.l },
  heroTitle: { fontSize: type.noticeHeroPhone, lineHeight: type.noticeHeroPhone * 1.15 },
  heroLead: { fontSize: type.noticeLeadPhone, lineHeight: type.noticeLeadPhone * 1.35 },
  staffNote: { padding: space.m, gap: space.s, marginTop: space.s },
  staffNoteTitle: { fontSize: type.noticeNotePhone + 2 },
  staffNoteLine: { fontSize: type.noticeNotePhone, lineHeight: type.noticeNotePhone * 1.35 },
});
