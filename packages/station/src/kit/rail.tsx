import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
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

/** Sizes in px the page's head and tab bar use (the kiosk's, then a phone's): the on-brand kiosk board at 1080 px wide, scaled to the 750 px kiosk. */
const size = { logo: 210, logoPhone: 110, pill: 17, pillPhone: 13, tabBar: 80, tabBarPhone: 60, picture: 52, picturePhone: 36, label: 20, labelPhone: 14, badge: 15, chip: 14 } as const;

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
      <Image source={typeof kampongMala === 'string' ? { uri: kampongMala } : kampongMala} resizeMode="contain" style={{ width, height: width / logo.aspect }} accessibilityRole="image" accessibilityLabel="Kampong Mala" testID="brand-logo" />
      <View style={styles.headPills}>
        {member !== undefined && (
          <View style={[styles.pill, styles.member, phone && phoneStyles.pill]} testID="member-chip">
            <PersonIcon size={icon} tint={colour.ink} />
            <Text style={[styles.pillText, phone && phoneStyles.pillText]}>{member.number === null ? word('member') : `${word('member')} ${String(member.number)}`}</Text>
          </View>
        )}
        {dining !== undefined && onDining !== undefined && (
          <Touch testID="dining-toggle" onPress={onDining} accessibilityRole="button" {...(diningLabel !== undefined && { accessibilityLabel: diningLabel })} style={({ pressed }) => [styles.pill, styles.pillOutline, phone && phoneStyles.pill, pressed && styles.pillPressed]}>
            <Text style={[styles.pillText, phone && phoneStyles.pillText]} testID="dining-chip">
              {dining}
            </Text>
            <SwapIcon size={icon} tint={colour.ink} />
          </Touch>
        )}
        <Touch testID="start-over" onPress={onStartOver} accessibilityRole="button" style={({ pressed }) => [styles.pill, styles.pillDark, phone && phoneStyles.pill, pressed && styles.pillPressed]}>
          <RestartIcon size={icon} tint={colour.cream} />
          <Text style={[styles.pillText, styles.pillTextDark, phone && phoneStyles.pillText]}>{word('startOver')}</Text>
        </Touch>
      </View>
    </View>
  );
}

/** The page's head on top, the categories as a white pill bar of tabs under it (the picked one red, its picture in a cream circle; its words bold too, never colour alone), and the chosen category's items under them. */
export function RailPage({ categories, chosen, onChoose, head, children }: { readonly categories: readonly RailCategory[]; readonly chosen: string; readonly onChoose: (key: string) => void; readonly head?: ReactNode; readonly children: ReactNode }) {
  const phone = usePhone();
  const picture = phone ? size.picturePhone : size.picture;
  return (
    <View style={styles.page}>
      {head}
      <View style={[styles.tabs, phone && phoneStyles.tabs]} accessibilityRole="tablist">
        {categories.map((category) => {
          const on = category.key === chosen;
          return (
            <Touch key={category.key} testID={`rail-${category.key}`} onPress={() => {
                onChoose(category.key);
              }} accessibilityRole="tab" aria-selected={on} style={[styles.tab, on && styles.tabOn]}>
              <View style={[styles.circle, { width: picture + 10, height: picture + 10, borderRadius: (picture + 10) / 2 }, on && styles.circleOn]}>
                <Image source={typeof category.picture === 'string' ? { uri: category.picture } : category.picture} resizeMode="contain" style={{ width: picture, height: picture }} accessibilityIgnoresInvertColors />
                {category.count !== undefined && category.count > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText} testID={`rail-count-${category.key}`}>
                      {String(category.count)}
                    </Text>
                  </View>
                )}
              </View>
              {!phone || on ? <Text style={[styles.label, phone && phoneStyles.label, on && styles.labelOn]}>{category.label}</Text> : null}
            </Touch>
          );
        })}
      </View>
      <View style={styles.items}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.ml, paddingHorizontal: 28, paddingBottom: space.sm },
  headPills: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.s, flexShrink: 1 },
  pill: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.ml, borderRadius: radius.pill },
  pillOutline: { borderWidth: 2, borderColor: colour.ink, backgroundColor: 'transparent' },
  pillDark: { backgroundColor: colour.ink },
  pillPressed: { opacity: 0.85, transform: [{ translateY: 1 }] },
  member: { backgroundColor: colour.sunk },
  pillText: { fontFamily: face.textBold, fontSize: size.pill, lineHeight: size.pill * 1.2, color: colour.ink },
  pillTextDark: { color: colour.cream },
  tabs: { flexDirection: 'row', gap: 6, marginHorizontal: 28, marginTop: space.s, padding: 6, borderRadius: radius.pill, backgroundColor: colour.surface, boxShadow: '0 2px 0 rgba(41,41,47,0.06), 0 14px 30px -18px rgba(41,41,47,0.3)' },
  tab: { flex: 1, minHeight: size.tabBar, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, paddingHorizontal: space.s, borderRadius: radius.pill },
  tabOn: { backgroundColor: colour.brand },
  circle: { alignItems: 'center', justifyContent: 'center' },
  circleOn: { backgroundColor: colour.cream },
  badge: { position: 'absolute', top: -6, right: -8, minWidth: 26, height: 26, borderRadius: 13, backgroundColor: colour.amber, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { fontFamily: face.display, fontSize: size.badge, color: colour.ink },
  label: { fontFamily: face.textSemi, fontSize: size.label, lineHeight: size.label * 1.2, color: colour.ink },
  labelOn: { fontFamily: face.textBold, color: colour.onBrand },
  items: { flex: 1, minWidth: 0, minHeight: 0 },
});

const phoneStyles = StyleSheet.create({
  head: { gap: space.s, paddingTop: space.sm, paddingHorizontal: space.sm },
  pill: { minHeight: 40, paddingHorizontal: space.sm },
  pillText: { fontSize: size.pillPhone, lineHeight: size.pillPhone * 1.2 },
  tabs: { marginHorizontal: space.sm },
  tab: { minHeight: size.tabBarPhone },
  label: { fontSize: size.labelPhone, lineHeight: size.labelPhone * 1.2 },
});
