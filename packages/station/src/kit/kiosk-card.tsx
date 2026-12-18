import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';

/**
 * A white card on the kiosk's ground with an optional head line (the phone
 * entry on Member). `narrow` keeps its content to the number pad's width,
 * centred.
 */
export function KioskCard({ head, children, testID, narrow = false }: { readonly head?: string; readonly children: ReactNode; readonly testID?: string; readonly narrow?: boolean }) {
  const phone = usePhone();
  return (
    <View style={[styles.card, phone && phoneStyles.card]} testID={testID}>
      {head !== undefined && <Text style={[styles.head, phone && phoneStyles.head]}>{head}</Text>}
      <View style={[styles.inner, phone && phoneStyles.inner, narrow && styles.narrow]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  // It may give height to its content's shrinkable parts (the number pad) on a body that fits the screen.
  card: { flexShrink: 1, minHeight: 0, gap: space.m, backgroundColor: colour.surface, borderWidth: 1, borderColor: colour.line, borderRadius: radius.card, padding: space.l },
  head: { fontFamily: face.textSemi, fontSize: type.scanHead, color: colour.ink, textAlign: 'center' },
  inner: { flexShrink: 1, minHeight: 0, gap: space.m },
  narrow: { width: '100%', maxWidth: 600, alignSelf: 'center' },
});

const phoneStyles = StyleSheet.create({
  card: { gap: space.m, padding: space.ml },
  head: { fontSize: type.scanHeadPhone },
  inner: { gap: space.m },
});
