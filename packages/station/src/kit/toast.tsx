import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { AlertIcon, TickIcon } from './icons.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';

/** How long a toast stays. */
const TOAST_MS = 4000;

/**
 * A short line over whatever the screen shows (a page, a pop-up, a sheet),
 * near the top, that goes away by itself: `tick` when something went
 * through, `alert` when it did not. It never takes a tap or the focus, so a
 * tap lands on what is under it. Give it a new `key` to show it again.
 */
export function Toast({ text, tone, testID = 'toast' }: { readonly text: string; readonly tone: 'tick' | 'alert'; readonly testID?: string }) {
  const phone = usePhone();
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const hide = setTimeout(() => {
      setShown(false);
    }, TOAST_MS);
    return () => {
      clearTimeout(hide);
    };
  }, []);
  if (!shown) return null;
  const ok = tone === 'tick';
  return (
    <View style={[styles.layer, phone && phoneStyles.layer]} pointerEvents="none">
      <View style={[styles.toast, ok ? styles.ok : styles.alert, phone && phoneStyles.toast]} accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
        {ok ? <TickIcon size={phone ? 22 : 30} tint={colour.surface} /> : <AlertIcon size={phone ? 22 : 30} tint={colour.surface} />}
        <Text style={[styles.text, phone && phoneStyles.text]}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: space.l, left: space.xl, right: space.xl, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: space.m, maxWidth: 900, paddingVertical: space.ml, paddingHorizontal: 28, borderRadius: radius.card, boxShadow: '0 12px 36px rgba(0,0,0,0.28)' },
  ok: { backgroundColor: colour.ok },
  alert: { backgroundColor: colour.ink },
  text: { flexShrink: 1, fontFamily: face.textSemi, fontSize: type.lead, lineHeight: type.lead * 1.35, color: colour.surface },
});

const phoneStyles = StyleSheet.create({
  layer: { top: space.sm, left: space.m, right: space.m },
  toast: { gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.m, borderRadius: radius.tile },
  text: { fontSize: type.leadPhone, lineHeight: type.leadPhone * 1.35 },
});
