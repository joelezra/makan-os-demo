import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { Touch } from './touch.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space, type } from './tokens.ts';

/**
 * The bill's money column: every amount right-aligned in tabular figures, and,
 * on a bill a line can be taken off, a fixed slot after it for Remove. A line
 * with no Remove keeps the slot empty, so the bowls, the voucher and the total
 * all end on the same edge.
 */
const Removable = createContext(false);

export function BillColumnProvider({ removable, children }: { readonly removable: boolean; readonly children: ReactNode }) {
  return <Removable.Provider value={removable}>{children}</Removable.Provider>;
}

export type BillLineAction = { readonly label: string; readonly onPress: () => void; readonly testID: string; readonly accessibilityLabel: string };

/** A line's amount, then its Remove slot when the bill has one. `big` is the total's size. */
export function BillAmount({ amount, tone = 'ink', action, testID, big = false, removable }: { readonly amount: string; readonly tone?: 'ink' | 'ok'; readonly action?: BillLineAction; readonly testID?: string; readonly big?: boolean; readonly removable?: boolean }) {
  const phone = usePhone();
  const inBill = useContext(Removable);
  const slot = removable ?? inBill;
  return (
    <View style={styles.end}>
      <Text style={[big ? styles.total : styles.amount, big ? phone && phoneStyles.total : phone && phoneStyles.amount, tone === 'ok' && styles.ok]} {...(testID !== undefined && { testID })}>
        {amount}
      </Text>
      {(slot || action !== undefined) && (
        <View style={[styles.slot, phone && phoneStyles.slot]}>
          {action !== undefined && (
            <Touch testID={action.testID} onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.accessibilityLabel} style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}>
              <Text style={styles.actionText}>{action.label}</Text>
            </Touch>
          )}
        </View>
      )}
    </View>
  );
}

const SLOT = 112;
const SLOT_PHONE = 88;

const styles = StyleSheet.create({
  end: { flexDirection: 'row', alignItems: 'center', gap: space.m, flexShrink: 0 },
  amount: { fontFamily: face.textSemi, fontSize: type.lineAmount, color: colour.ink, fontVariant: ['tabular-nums'], textAlign: 'right' },
  total: { fontFamily: face.textBold, fontSize: type.sheetTotal, color: colour.ink, fontVariant: ['tabular-nums'], textAlign: 'right' },
  ok: { color: colour.ok },
  slot: { width: SLOT, alignItems: 'stretch' },
  action: { minHeight: 48, paddingHorizontal: space.s, borderRadius: radius.ghost, borderWidth: 1, borderColor: colour.line2, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center' },
  actionPressed: { backgroundColor: colour.sunk },
  actionText: { fontFamily: face.textSemi, fontSize: type.small, color: colour.ink },
});

const phoneStyles = StyleSheet.create({
  amount: { fontSize: type.lineAmountPhone },
  total: { fontSize: type.sheetTotalPhone },
  slot: { width: SLOT_PHONE },
});
