import { useEffect, useRef } from 'react';
import { StyleSheet, TextInput, type TextInputInstance } from 'react-native';

/** Past this many characters held, the input starts empty again (a screen left up through many refused scans). */
const MOST_HELD = 4096;

/**
 * Where a keyboard-wedge scanner types (the iMin's): an input no one sees,
 * focused while a screen watches for scans, with no on-screen keyboard. It
 * hands each new run of keys to the scanner (Enter included, as a new line),
 * and takes the focus back when a tap takes it away, so a scan never types
 * into anything else.
 */
export function ScanKeys({ onKeys }: { readonly onKeys: (text: string) => void }) {
  const input = useRef<TextInputInstance>(null);
  const seen = useRef('');
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <TextInput
      ref={input}
      testID="scan-keys"
      style={styles.hidden}
      autoFocus
      multiline
      showSoftInputOnFocus={false}
      caretHidden
      contextMenuHidden
      autoCorrect={false}
      autoCapitalize="none"
      autoComplete="off"
      spellCheck={false}
      importantForAutofill="no"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onChangeText={(text) => {
        const fresh = text.startsWith(seen.current) ? text.slice(seen.current.length) : text;
        seen.current = text;
        if (fresh !== '') onKeys(fresh);
        if (text.length > MOST_HELD) {
          input.current?.clear();
          seen.current = '';
        }
      }}
      onBlur={() => {
        setTimeout(() => {
          input.current?.focus();
        }, 0);
      }}
    />
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 },
});
