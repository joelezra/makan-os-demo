import type { ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { usePhone } from './phone.ts';
import { PersonIcon, RestartIcon, SwapIcon } from './icons.tsx';
import kampongMala from './kampong-mala.png';
import { useShellWords } from './language.tsx';
import type { MemberChip } from './kiosk.tsx';
import type { BundledImage } from './screens.ts';
import { colour, face, logo, radius, space } from './tokens.ts';
import { Touch } from './touch.tsx';

/**
 * The order page's categories down the left side, a picture each, and the
 * chosen category's items beside them (after the client's reference kiosk,
 * Joel 2026-11-15).
 */

/** Sizes in px the rail alone uses (the kiosk's, then a phone's). */
const size = { width: 132, widthPhone: 76, picture: 76, picturePhone: 44, label: 17, labelPhone: 12, badge: 15, mini: 15, miniPhone: 11, chip: 13, logo: 92, logoPhone: 56 } as const;

export interface RailCategory {
  readonly key: string;
  readonly label: string;
  readonly picture: BundledImage;
  /** How many of this category's items the order holds; shown when one or more. */
  readonly count?: number;
}

/**
 * The top of the rail, where the reference kiosk keeps them (Joel
 * 2026-11-15, "1 both"): the logo, Start over, and dine in or takeaway as a
 * button that flips the answer on a tap; under them the member's chip once
 * one is identified ("Member <number>" when the cloud answered one; never a
 * character of the pass).
 */
export function RailHead({ onStartOver, dining, diningLabel, onDining, member }: { readonly onStartOver: () => void; readonly dining?: string; readonly diningLabel?: string; readonly onDining?: () => void; readonly member?: MemberChip }) {
  const word = useShellWords();
  const phone = usePhone();
  const width = phone ? size.logoPhone : size.logo;
  const icon = phone ? 14 : 18;
  return (
    <View style={[styles.head, phone && phoneStyles.head]}>
      <View style={styles.logoTile}>
        <Image source={typeof kampongMala === 'string' ? { uri: kampongMala } : kampongMala} resizeMode="contain" style={{ width, height: width / logo.aspect }} accessibilityRole="image" accessibilityLabel="Kampong Mala" testID="brand-logo" />
      </View>
      <Touch testID="start-over" onPress={onStartOver} accessibilityRole="button" style={({ pressed }) => [styles.mini, phone && phoneStyles.mini, pressed && styles.miniPressed]}>
        <RestartIcon size={icon} tint={colour.ink} />
        <Text style={[styles.miniText, phone && phoneStyles.miniText]}>{word('startOver')}</Text>
      </Touch>
      {dining !== undefined && onDining !== undefined && (
        <Touch testID="dining-toggle" onPress={onDining} accessibilityRole="button" {...(diningLabel !== undefined && { accessibilityLabel: diningLabel })} style={({ pressed }) => [styles.mini, phone && phoneStyles.mini, pressed && styles.miniPressed]}>
          <Text style={[styles.miniText, phone && phoneStyles.miniText]} testID="dining-chip">
            {dining}
          </Text>
          <SwapIcon size={icon} tint={colour.ink} />
        </Touch>
      )}
      {member !== undefined && (
        <View style={styles.member} testID="member-chip">
          <PersonIcon size={16} tint={colour.ink2} />
          <Text style={styles.memberText}>{member.number === null ? word('member') : `${word('member')} ${String(member.number)}`}</Text>
        </View>
      )}
    </View>
  );
}

/** The rail and, beside it, the chosen category's items. The picked category: a brand bar, the page's ground and ink, never colour alone. `head` sits on top of the rail (RailHead). */
export function RailPage({ categories, chosen, onChoose, head, children }: { readonly categories: readonly RailCategory[]; readonly chosen: string; readonly onChoose: (key: string) => void; readonly head?: ReactNode; readonly children: ReactNode }) {
  const phone = usePhone();
  const picture = phone ? size.picturePhone : size.picture;
  return (
    <View style={styles.page}>
      <View style={[styles.rail, phone && phoneStyles.rail]}>
      {head}
      <ScrollView style={styles.railScroll} contentContainerStyle={styles.railContent} accessibilityRole="tablist">
        {categories.map((category) => {
          const on = category.key === chosen;
          return (
            <Touch key={category.key} testID={`rail-${category.key}`} onPress={() => {
                onChoose(category.key);
              }} accessibilityRole="tab" aria-selected={on} style={[styles.tile, phone && phoneStyles.tile, on && styles.tileOn]}>
              {on && <View style={styles.bar} />}
              <View>
                <Image source={typeof category.picture === 'string' ? { uri: category.picture } : category.picture} resizeMode="contain" style={{ width: picture, height: picture }} accessibilityIgnoresInvertColors />
                {category.count !== undefined && category.count > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText} testID={`rail-count-${category.key}`}>
                      {String(category.count)}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.label, phone && phoneStyles.label, on && styles.labelOn]}>{category.label}</Text>
            </Touch>
          );
        })}
      </ScrollView>
      </View>
      <View style={styles.items}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: 0, flexDirection: 'row' },
  rail: { width: size.width, flexGrow: 0, flexShrink: 0, backgroundColor: colour.sunk, borderRightWidth: 1, borderRightColor: colour.line2 },
  railScroll: { flex: 1, minHeight: 0 },
  railContent: { paddingBottom: space.s },
  head: { gap: space.s, paddingTop: space.sm, paddingHorizontal: 10, paddingBottom: space.sm, borderBottomWidth: 1, borderBottomColor: colour.line2 },
  logoTile: { alignItems: 'center', paddingVertical: space.s, borderRadius: radius.sm, backgroundColor: colour.surface },
  mini: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, paddingHorizontal: 6, borderRadius: radius.sm, borderWidth: 1, borderColor: colour.line2, backgroundColor: colour.surface },
  miniPressed: { backgroundColor: colour.ground, borderColor: colour.ink },
  miniText: { flexShrink: 1, fontFamily: face.textSemi, fontSize: size.mini, lineHeight: size.mini * 1.2, color: colour.ink, textAlign: 'center' },
  member: { alignItems: 'center', gap: space.xxs, paddingVertical: 6, borderRadius: radius.sm, backgroundColor: colour.surface },
  memberText: { fontFamily: face.textMedium, fontSize: size.chip, color: colour.ink2, textAlign: 'center' },
  tile: { minHeight: 124, alignItems: 'center', justifyContent: 'center', gap: space.s, paddingVertical: space.sm, paddingHorizontal: space.s, borderBottomWidth: 1, borderBottomColor: colour.divider },
  tileOn: { backgroundColor: colour.ground },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, backgroundColor: colour.brand, borderTopRightRadius: radius.s, borderBottomRightRadius: radius.s },
  badge: { position: 'absolute', top: -6, right: -10, minWidth: 28, height: 28, borderRadius: 14, backgroundColor: colour.ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { fontFamily: face.textBold, fontSize: size.badge, color: colour.surface },
  label: { fontFamily: face.textMedium, fontSize: size.label, lineHeight: size.label * 1.2, color: colour.muted, textAlign: 'center' },
  labelOn: { fontFamily: face.textBold, color: colour.ink },
  items: { flex: 1, minWidth: 0, minHeight: 0 },
});

const phoneStyles = StyleSheet.create({
  rail: { width: size.widthPhone },
  head: { gap: space.xs, paddingTop: space.s, paddingHorizontal: space.xs, paddingBottom: space.s },
  mini: { minHeight: 44, flexDirection: 'column', gap: 0, paddingHorizontal: space.xxs, paddingVertical: space.xs },
  miniText: { fontSize: size.miniPhone, lineHeight: size.miniPhone * 1.2 },
  tile: { minHeight: 88, gap: space.xs, paddingVertical: space.s, paddingHorizontal: space.xs },
  label: { fontSize: size.labelPhone, lineHeight: size.labelPhone * 1.2 },
});
