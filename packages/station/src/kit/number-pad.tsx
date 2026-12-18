import { StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { BackspaceIcon } from './icons.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';
import { Touch } from './touch.tsx';

const ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

/**
 * The kiosk's own number pad: no soft keyboard ever rises on the kiosk.
 * Keys are `${testID}-0` to `${testID}-9` and `${testID}-back`; a full entry
 * turns the digits off, never Backspace; `locked` turns every key off (an
 * entry sent and not answered yet).
 */
export function NumberPad({ onDigit, onBack, backLabel, full = false, locked = false, testID = 'pad' }: { readonly onDigit: (digit: string) => void; readonly onBack: () => void; readonly backLabel: string; readonly full?: boolean; readonly locked?: boolean; readonly testID?: string }) {
  const phone = usePhone();
  const off = full || locked;
  const key = (digit: string) => (
    <Touch key={digit} testID={`${testID}-${digit}`} onPress={() => {
        onDigit(digit);
      }} disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off }} style={({ pressed }) => [styles.key, phone && phoneStyles.key, pressed && styles.keyPressed]}>
      <Text style={[styles.keyText, phone && phoneStyles.keyText, off && styles.keyTextOff]}>{digit}</Text>
    </Touch>
  );
  return (
    <View style={[styles.pad, phone && phoneStyles.pad]}>
      {ROWS.map((row) => (
        <View key={row[0]} style={[styles.row, phone && phoneStyles.row]}>
          {row.map(key)}
        </View>
      ))}
      <View style={[styles.row, phone && phoneStyles.row]}>
        <View style={styles.blank} />
        {key('0')}
        <Touch testID={`${testID}-back`} onPress={onBack} disabled={locked} accessibilityRole="button" accessibilityState={{ disabled: locked }} accessibilityLabel={backLabel} style={({ pressed }) => [styles.key, styles.keyBack, phone && phoneStyles.key, pressed && styles.keyPressed]}>
          <BackspaceIcon size={phone ? 30 : 40} tint={locked ? colour.stepOffInk : colour.ink} />
        </Touch>
      </View>
    </View>
  );
}

/** What has been typed on the pad, big, or a muted placeholder while nothing is; `grow` fills a row beside another part. */
export function NumberEntry({ value, placeholder, testID, grow = false }: { readonly value: string; readonly placeholder: string; readonly testID?: string; readonly grow?: boolean }) {
  const phone = usePhone();
  const empty = value === '';
  return (
    <View style={[styles.entry, grow ? styles.entryGrow : styles.entryAlone, phone && phoneStyles.entry]} testID={testID}>
      <Text style={[styles.entryText, phone && phoneStyles.entryText, empty && styles.placeholder, empty && phone && phoneStyles.placeholder]} numberOfLines={1}>
        {empty ? placeholder : value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // A short screen (KioskBody fit) takes height from the keys first, down to a 56 px key; with room to spare each key is 96 px.
  pad: { width: '100%', maxWidth: 600, alignSelf: 'center', gap: space.sm, flexShrink: 1 },
  row: { flexDirection: 'row', gap: space.sm, flexBasis: 96, flexShrink: 1, minHeight: 56 },
  key: { flex: 1, borderRadius: radius.button, borderWidth: 2, borderColor: colour.line2, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center' },
  keyBack: { backgroundColor: colour.sunk, borderColor: colour.sunk },
  keyPressed: { backgroundColor: colour.sunk, transform: [{ translateY: 1 }] },
  keyText: { fontFamily: face.textSemi, fontSize: type.padKey, color: colour.ink, fontVariant: ['tabular-nums'] },
  keyTextOff: { color: colour.stepOffInk },
  blank: { flex: 1, borderWidth: 2, borderColor: 'transparent' },
  entryGrow: { flex: 1, minWidth: 0 },
  entryAlone: { width: '100%', maxWidth: 600, alignSelf: 'center' },
  entry: { height: 96, justifyContent: 'center', paddingHorizontal: space.l, borderRadius: radius.button, borderWidth: 2, borderColor: colour.ink, backgroundColor: colour.surface },
  entryText: { fontFamily: face.textSemi, fontSize: type.entry, color: colour.ink, letterSpacing: 1, fontVariant: ['tabular-nums'] },
  placeholder: { fontFamily: face.text, fontSize: type.entryPlaceholder, letterSpacing: 0, color: colour.muted2 },
});

const phoneStyles = StyleSheet.create({
  pad: { gap: space.s },
  row: { gap: space.s, flexBasis: 60, minHeight: 48 },
  key: { borderRadius: radius.sm },
  keyText: { fontSize: type.padKeyPhone },
  entry: { height: 64, paddingHorizontal: space.m, borderRadius: radius.sm },
  entryText: { fontSize: type.entryPhone },
  placeholder: { fontSize: type.entryPlaceholderPhone },
});
