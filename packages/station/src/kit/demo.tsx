import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { Touch } from './touch.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, type } from './tokens.ts';

/**
 * The demo controls beside the kiosk on a laptop, or folded behind the Demo
 * controls strip on a narrow window (KioskLayout places it): they stand in for the
 * scale, the scanner and the outlet's settings while every seam runs on its
 * emulator. Never on a station with real devices (the shell draws it only
 * when every adapter is an emulator).
 */
export function DemoPanel({ children, note }: { readonly children: ReactNode; readonly note: string }) {
  const phone = usePhone();
  return (
    <ScrollView style={styles.panel} contentContainerStyle={[styles.panelBody, phone && styles.panelBodyPhone]} testID="demo-panel">
      {children}
      <Text style={[styles.note, styles.last]}>{note}</Text>
    </ScrollView>
  );
}

export function DemoGroup({ title, note, children }: { readonly title: string; readonly note?: string; readonly children?: ReactNode }) {
  return (
    <View style={children === undefined ? styles.lead : styles.group}>
      <Text style={styles.head}>{title}</Text>
      {children}
      {note !== undefined && <Text style={styles.note}>{note}</Text>}
    </View>
  );
}

export function DemoReading({ children }: { readonly children: ReactNode }) {
  return <Text style={styles.reading}>{children}</Text>;
}

/** One line of a list the panel shows (a manager alert): the size of a button's label, not of a reading. */
export function DemoLine({ children }: { readonly children: ReactNode }) {
  return <Text style={styles.line}>{children}</Text>;
}

/** Buttons in rows of `columns`; the chosen one is lit. */
export function DemoButtons<T extends string>({ choices, chosen, onChoose, columns = 2 }: { readonly choices: readonly { readonly value: T; readonly label: string }[]; readonly chosen?: T; readonly onChoose: (value: T) => void; readonly columns?: number }) {
  const rows: (typeof choices)[number][][] = [];
  for (let at = 0; at < choices.length; at += columns) rows.push(choices.slice(at, at + columns));
  return (
    <View style={styles.grid}>
      {rows.map((row, index) => (
        <View key={index} style={styles.row}>
          {row.map((choice) => {
            const on = choice.value === chosen;
            return (
              <Touch key={choice.value} testID={`demo-${choice.value}`} onPress={() => {
                  onChoose(choice.value);
                }} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.button, on && styles.on]}>
                <Text style={[styles.buttonText, on && styles.onText]}>{choice.label}</Text>
              </Touch>
            );
          })}
          {Array.from({ length: columns - row.length }, (_, pad) => (
            <View key={`pad${String(pad)}`} style={styles.pad} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, backgroundColor: colour.panel },
  panelBody: { flexGrow: 1, paddingVertical: 32, paddingHorizontal: 28, gap: 24 },
  panelBodyPhone: { paddingVertical: 20, paddingHorizontal: 16, gap: 20 },
  group: { gap: 12 },
  lead: { gap: 8 },
  head: { fontFamily: face.textBold, fontSize: type.panelHead, letterSpacing: 1.3, textTransform: 'uppercase', color: colour.panelHead },
  reading: { fontFamily: face.textSemi, fontSize: type.panelReading, color: colour.surface },
  line: { fontFamily: face.textSemi, fontSize: type.panelNote, lineHeight: type.panelNote * 1.5, color: colour.surface },
  note: { fontFamily: face.text, fontSize: type.panelNote, lineHeight: type.panelNote * 1.5, color: colour.panelNote },
  last: { marginTop: 'auto' },
  grid: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  pad: { flex: 1, flexBasis: 0, paddingHorizontal: 6, borderWidth: 1, borderColor: 'transparent' },
  button: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 48, paddingVertical: 6, borderRadius: radius.s + 2, borderWidth: 1, borderColor: colour.panelButtonLine, backgroundColor: colour.panelButton, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  buttonText: { flexShrink: 1, textAlign: 'center', fontFamily: face.textMedium, fontSize: type.panel, color: colour.panelButtonInk },
  on: { backgroundColor: colour.panelOn, borderColor: colour.panelOn },
  onText: { color: colour.panelOnInk, fontFamily: face.textSemi },
});
