import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import Svg, { Circle, Path } from 'react-native-svg';
import { usePhone } from './phone.ts';
import type { BundledImage } from './screens.ts';
import { colour, face, radius, space } from './tokens.ts';
import { Touch } from './touch.tsx';

/**
 * The kiosk's start page, laid out as the client's reference kiosk (Joel
 * 2026-11-15): a full-screen ad a tap anywhere starts, the languages under
 * it, and dine in or takeaway as a pop-up of two big cards over it.
 */

/** Sizes in px these parts alone use (the kiosk's, then a phone's). */
const size = { prompt: 38, promptPhone: 22, title: 38, titlePhone: 24, choice: 34, choicePhone: 20, icon: 150, iconPhone: 72 } as const;

const source = (image: BundledImage) => (typeof image === 'string' ? { uri: image } : image);

/**
 * The start page: the ad fills the screen down to the prompt band, and all
 * of it is one tap target; the languages sit under it. `popup` is drawn over
 * the whole page.
 */
export function Attract({ ad, adLabel, prompt, onStart, languages, popup }: { readonly ad: BundledImage; readonly adLabel: string; readonly prompt: string; readonly onStart: () => void; readonly languages: ReactNode; readonly popup?: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={styles.screen}>
      <Touch testID="start" onPress={onStart} accessibilityRole="button" accessibilityLabel={prompt} style={styles.tap}>
        <Image testID="ad" source={source(ad)} resizeMode="cover" style={styles.ad} accessibilityLabel={adLabel} accessibilityIgnoresInvertColors />
      </Touch>
      <View style={styles.overlay} pointerEvents="box-none">
        <View style={[styles.band, phone && phoneStyles.band]}>
          <Touch testID="start-prompt" onPress={onStart} accessibilityRole="button" accessibilityLabel={prompt} style={styles.promptTap}>
            <Text style={[styles.prompt, phone && phoneStyles.prompt]}>{prompt}</Text>
          </Touch>
          <View style={[styles.languages, phone && phoneStyles.languages]}>{languages}</View>
        </View>
      </View>
      {popup}
    </View>
  );
}

/** An ad across the top of a page (the order page's banner): the whole width, 5 by 1. */
export function AdBanner({ ad, label }: { readonly ad: BundledImage; readonly label: string }) {
  return (
    <View style={styles.banner} testID="ad-banner">
      {/* The frame holds the shape: a picture alone takes its own pixel height. */}
      <Image source={source(ad)} resizeMode="cover" style={styles.bannerPicture} accessibilityLabel={label} accessibilityIgnoresInvertColors />
    </View>
  );
}

/**
 * A pop-up over the dimmed page: a title, what it asks, and its way out under
 * it. A tap on the dimmed page is the way out too. `bare` has no panel: the
 * page steps back further and the title and the content lie straight on it
 * (the dining choice over the start photo, as the reference kiosk draws it).
 */
export function Popup({ title, children, foot, onClose, testID, variant = 'panel' }: { readonly title: string; readonly children: ReactNode; readonly foot?: ReactNode; readonly onClose: () => void; readonly testID?: string; readonly variant?: 'panel' | 'bare' }) {
  const phone = usePhone();
  const bare = variant === 'bare';
  return (
    <View style={styles.layer} testID={testID}>
      <Touch style={[styles.dim, bare && styles.dimDeep]} onPress={onClose} accessibilityRole="button" accessibilityLabel={title} />
      <View style={[styles.panel, phone && phoneStyles.panel, bare && styles.bare, bare && phone && phoneStyles.bare]} accessibilityRole="alert" accessibilityLabel={title} pointerEvents="box-none">
        {/* A bare pop-up shows no title (Joel 2026-11-17: the two cards say it); a screen reader still hears it. */}
        {!bare && (
          <Text style={[styles.title, phone && phoneStyles.title]} accessibilityRole="header">
            {title}
          </Text>
        )}
        {children}
        {foot}
      </View>
    </View>
  );
}

/** A way out on a bare pop-up: a white-outlined pill on the dimmed photo. */
export function OutlinePill({ label, onPress, testID }: { readonly label: string; readonly onPress: () => void; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <Touch testID={testID} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.pill, phone && phoneStyles.pill, pressed && styles.pillPressed]}>
      <Text style={[styles.pillText, phone && phoneStyles.pillText]}>{label}</Text>
    </Touch>
  );
}

/** A plate with its fork and knife lying over its rim. */
function DineInIcon({ size: px }: { readonly size: number }) {
  const fork = 'M7 7h3v11h2V7h3v11h2V7h3v14a6 6 0 0 1-4 5.6V55a2.5 2.5 0 0 1-5 0V26.6A6 6 0 0 1 7 21z';
  const knife = 'M49 7c5.5 3 8 10 8 19v7h-3v22a2.5 2.5 0 0 1-5 0z';
  return (
    <Svg width={px} height={px} viewBox="0 0 64 64" fill="none">
      <Circle cx={32} cy={32} r={22} fill={colour.surface} stroke={colour.brand} strokeWidth={3} />
      <Circle cx={32} cy={32} r={13.5} stroke={colour.brand} strokeWidth={2} />
      {/* A white edge first, so each utensil reads where it crosses the rim. */}
      <Path d={fork} stroke={colour.surface} strokeWidth={4.4} strokeLinejoin="round" />
      <Path d={knife} stroke={colour.surface} strokeWidth={4.4} strokeLinejoin="round" />
      <Path d={fork} fill={colour.brand} />
      <Path d={knife} fill={colour.brand} />
    </Svg>
  );
}

/** A carrier bag, solid, to weigh the same as the plate's utensils. */
function TakeawayIcon({ size: px }: { readonly size: number }) {
  return (
    <Svg width={px} height={px} viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <Path d="M22 24v-6a10 10 0 0 1 20 0v6" stroke={colour.brand} strokeWidth={3.5} />
      <Path d="M10 22h44l-4 35H14z" fill={colour.brand} stroke={colour.brand} strokeWidth={3} />
      <Path d="M12 31h40" stroke={colour.surface} strokeWidth={2.2} />
      <Circle cx={22} cy={26.5} r={2.2} fill={colour.surface} />
      <Circle cx={42} cy={26.5} r={2.2} fill={colour.surface} />
    </Svg>
  );
}

export interface Choice {
  readonly testID: string;
  readonly label: string;
  readonly icon: 'dine in' | 'takeaway';
  readonly onPress: () => void;
}

/** Two big cards side by side, each a picture over its word: one tap answers. */
export function ChoiceCards({ choices }: { readonly choices: readonly Choice[] }) {
  const phone = usePhone();
  const icon = phone ? size.iconPhone : size.icon;
  return (
    <View style={[styles.cards, phone && phoneStyles.cards]}>
      {choices.map((choice) => (
        <Touch key={choice.testID} testID={choice.testID} onPress={choice.onPress} accessibilityRole="button" style={({ pressed }) => [styles.card, phone && phoneStyles.card, pressed && styles.cardPressed]}>
          {choice.icon === 'dine in' ? <DineInIcon size={icon} /> : <TakeawayIcon size={icon} />}
          <Text style={[styles.cardText, phone && phoneStyles.cardText]}>{choice.label}</Text>
        </Touch>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colour.surface },
  tap: { flex: 1, minHeight: 0, overflow: 'hidden' },
  /** Full screen (Joel 2026-11-15: "full screen the background image"): the photo is the whole page's background; the band and the languages lie over its foot. */
  ad: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  overlay: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  /** The white band over the photo's foot (the reference kiosk's): the prompt in the brand's red, the languages under it. */
  band: { paddingTop: 28, paddingBottom: 32, paddingHorizontal: space.xl, backgroundColor: colour.surface, alignItems: 'stretch', gap: space.m },
  promptTap: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  prompt: { fontFamily: face.textBold, fontSize: size.prompt, lineHeight: size.prompt * 1.2, color: colour.brand, textAlign: 'center', letterSpacing: 0.4 },
  languages: {},
  banner: { width: '100%', aspectRatio: 5, flexShrink: 0, backgroundColor: colour.surface, borderBottomWidth: 1, borderBottomColor: colour.line },
  bannerPicture: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colour.dim },
  dimDeep: { backgroundColor: colour.dimDeep },
  bare: { backgroundColor: 'transparent', boxShadow: 'none', padding: 0, gap: 34, alignItems: 'center' },
  pill: { height: 60, paddingHorizontal: 34, borderRadius: radius.pill, borderWidth: 2, borderColor: colour.onBrand, alignItems: 'center', justifyContent: 'center' },
  pillPressed: { backgroundColor: 'rgba(255,255,255,0.16)' },
  pillText: { fontFamily: face.textSemi, fontSize: 20, color: colour.onBrand },
  panel: { alignSelf: 'stretch', backgroundColor: colour.surface, borderRadius: radius.sheet, padding: 32, gap: 28, boxShadow: '0 16px 48px rgba(0,0,0,0.24)' },
  title: { fontFamily: face.textSemi, fontSize: size.title, lineHeight: size.title * 1.2, color: colour.ink, textAlign: 'center', letterSpacing: -0.4 },
  cards: { alignSelf: 'stretch', flexDirection: 'row', gap: space.ml },
  card: { flex: 1, minWidth: 0, height: 310, borderRadius: radius.card, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center', gap: space.ml, paddingHorizontal: space.m },
  cardPressed: { backgroundColor: colour.sunk, transform: [{ translateY: 1 }] },
  cardText: { fontFamily: face.textSemi, fontSize: size.choice, lineHeight: size.choice * 1.2, color: colour.ink, textAlign: 'center' },
});

const phoneStyles = StyleSheet.create({
  band: { paddingTop: space.sm, paddingBottom: space.m, paddingHorizontal: space.m, gap: space.s },
  prompt: { fontSize: size.promptPhone, lineHeight: size.promptPhone * 1.2 },
  languages: {},
  panel: { padding: space.m, gap: space.m },
  bare: { gap: space.ml },
  pill: { height: 48, paddingHorizontal: space.l },
  pillText: { fontSize: 16 },
  title: { fontSize: size.titlePhone, lineHeight: size.titlePhone * 1.2 },
  cards: { gap: space.sm },
  card: { height: 160, gap: space.sm, paddingHorizontal: space.s },
  cardText: { fontSize: size.choicePhone, lineHeight: size.choicePhone * 1.2 },
});
