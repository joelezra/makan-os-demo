import { Children, createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Text } from './text.tsx';
import { Touch } from './touch.tsx';
import { STATION_LANGUAGES, useLanguage, useShellWords } from './language.tsx';
import { AlertIcon, CameraIcon, ChilliIcon, DownIcon, Hatch, NoChilliIcon, PersonIcon, TickIcon } from './icons.tsx';
import { usePhone } from './phone.ts';
import kampongMala from './kampong-mala.png';
import { colour, face, logo, radius, space, type } from './tokens.ts';
import { useMedia } from './station.tsx';
import { SHELL_WORDS } from './words.ts';
import { BillAmount, BillColumnProvider } from './bill-column.tsx';

/**
 * The self-serve kiosk's parts (board: B with pictures). A screen states
 * what it shows; these draw it. Only the kit imports react-native (R26).
 * On a phone's width (usePhone) each part takes its phone size, so the
 * kiosk demo fits a 390 px screen; the kiosk itself never changes.
 */

/**
 * A kiosk screen: the header, the body (fills the height), an optional footer
 * pinned at the bottom, an optional sheet over it all but the header, a
 * corner part drawn over the sheet's dim (the voucher chip: its change shows
 * while a sheet is up; the screen keeps it from taking a tap then), and a
 * toast over them all.
 */
export function KioskScreen({ header, children, footer, footTone, sheet, corner, toast }: { readonly header: ReactNode; readonly children: ReactNode; readonly footer?: ReactNode; readonly footTone?: 'brand'; readonly sheet?: ReactNode; readonly corner?: ReactNode; readonly toast?: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={styles.screen}>
      {header}
      <View style={styles.main}>
        {children}
        {footer !== undefined && (
          <OnBrand.Provider value={footTone === 'brand'}>
            <View style={[styles.foot, phone && phoneStyles.foot, footTone === 'brand' && styles.footBrand]}>{footer}</View>
          </OnBrand.Provider>
        )}
        {sheet}
        {corner}
        {toast}
      </View>
    </View>
  );
}

/** True inside the order page's red foot: its button turns cream with red words, its words cream. */
const OnBrand = createContext(false);

/** The brand's logo (Joel's file of 2026-11-08, its red ground cut away, the mark untouched), at the header's size. */
export function Wordmark() {
  const phone = usePhone();
  const height = phone ? logo.headerPhone : logo.header;
  return (
    <Image
      source={typeof kampongMala === 'string' ? { uri: kampongMala } : kampongMala}
      resizeMode="contain"
      style={{ height, width: height * logo.aspect, alignSelf: 'center' }}
      accessibilityRole="image"
      accessibilityLabel="Kampong Mala"
      testID="brand-logo"
    />
  );
}

/**
 * A member the kiosk identified, as its chip says it: their member number when
 * the cloud answered one (never a character of the pass). A test outlet's
 * lookup carries no mark: a test kiosk looks like a live one (Joel 2026-11-29).
 */
export interface MemberChip {
  readonly number: number | null;
}

/** The header: wordmark, dine in or takeaway once answered, the member's chip once one is identified ("Member <number>"; never a character of the scanned pass), and Start over (every screen but Start). */
export function KioskHeader({ member, dining, onStartOver }: { readonly member?: MemberChip; readonly dining?: string; readonly onStartOver?: () => void }) {
  const word = useShellWords();
  const phone = usePhone();
  const memberChip = member !== undefined && (
    <View style={styles.chip} testID="member-chip">
      <PersonIcon size={18} tint={colour.ink2} />
      <Text style={[styles.chipText, phone && phoneStyles.chipText]}>{member.number === null ? word('member') : `${word('member')} ${String(member.number)}`}</Text>
    </View>
  );
  // What the diner answered on the dining screen, in their words: dine in or takeaway.
  const diningChip = dining !== undefined && (
    <View style={styles.chip}>
      <Text style={[styles.chipText, phone && phoneStyles.chipText]} testID="dining-chip">
        {dining}
      </Text>
    </View>
  );
  const chip = (memberChip !== false || diningChip !== false) && (
    <View style={styles.chips}>
      {diningChip}
      {memberChip}
    </View>
  );
  return (
    <View style={[styles.top, phone && phoneStyles.top]}>
      <Wordmark />
      {!phone && chip}
      {onStartOver !== undefined && (
        <Touch style={[styles.ghost, phone && phoneStyles.ghost]} onPress={onStartOver} accessibilityRole="button" testID="start-over">
          <Text style={[styles.ghostText, phone && phoneStyles.ghostText]}>{word('startOver')}</Text>
        </Touch>
      )}
      {/* On a phone the chip takes a row of its own under the wordmark and Start over. */}
      {phone && chip}
    </View>
  );
}

/**
 * A screen's whole body as one tap target (the paid screen: a tap anywhere
 * starts a new order). It wakes only after `armAfterMs`, so the tap that
 * ended the screen before it can never carry over and press it.
 */
export function TapAnywhere({ testID, label, armAfterMs, onPress, children }: { readonly testID: string; readonly label: string; readonly armAfterMs: number; readonly onPress: () => void; readonly children: ReactNode }) {
  const shown = useRef(Date.now());
  return (
    <Touch
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.tapAnywhere}
      onPress={() => {
        if (Date.now() - shown.current >= armAfterMs) onPress();
      }}
    >
      {children}
    </Touch>
  );
}

/**
 * The padded body of a screen with no bowl bar: Member, After the bill. It
 * scrolls when its content is taller than the screen (a short laptop window),
 * never drawing over itself. `fit` makes it never scroll: its parts that can
 * give (a picture, the number pad's keys) shrink to the height there is, so
 * every button stays in sight. `fit="kiosk"` does so on a kiosk only, and
 * lets a phone's width scroll (a pad too tall for a phone held upright).
 */
export function KioskBody({ children, fit }: { readonly children: ReactNode; readonly fit?: 'always' | 'kiosk' }) {
  const phone = usePhone();
  if (fit === 'always' || (fit === 'kiosk' && !phone)) return <View style={[styles.bodyScroll, styles.body, styles.bodyFit, phone && phoneStyles.body]}>{children}</View>;
  return (
    <ScrollView style={styles.bodyScroll} contentContainerStyle={[styles.body, phone && phoneStyles.body]}>
      {children}
    </ScrollView>
  );
}

/** The centred middle of After the bill. */
export function Hero({ children }: { readonly children: ReactNode }) {
  return <View style={styles.hero}>{children}</View>;
}

export function Heading({ children, size = 'page' }: { readonly children: ReactNode; readonly size?: 'page' | 'sheet' | 'end' }) {
  const phone = usePhone();
  return (
    <Text style={[styles.heading, size === 'sheet' && styles.sheetHeading, size === 'end' && styles.endHeading, phone && phoneStyles[`${size}Heading`]]} accessibilityRole="header">
      {children}
    </Text>
  );
}

/** A lead line under a heading; `strong` is set in ink and semibold after it. */
export function Lead({ children, strong }: { readonly children: ReactNode; readonly strong?: string }) {
  const phone = usePhone();
  return (
    <Text style={[styles.lead, phone && phoneStyles.lead]}>
      {children}
      {strong !== undefined && (
        <>
          {' '}
          <Text style={styles.leadStrong}>{strong}</Text>
        </>
      )}
    </Text>
  );
}

export function Small({ children, align = 'center' }: { readonly children: ReactNode; readonly align?: 'center' | 'left' }) {
  const phone = usePhone();
  return <Text style={[styles.small, phone && phoneStyles.small, align === 'left' && styles.left]}>{children}</Text>;
}

/** The kiosk's languages, each named in its own, as big pills (Start). */
export function LanguagePills() {
  const { language, choose } = useLanguage();
  const phone = usePhone();
  return (
    <View style={[styles.lang, phone && phoneStyles.lang]} accessibilityRole="radiogroup">
      {STATION_LANGUAGES.map((each) => {
        const on = each === language;
        return (
          <Touch key={each} testID={`language-${each}`} onPress={() => {
              choose(each);
            }} accessibilityRole="radio" aria-checked={on} accessibilityState={{ checked: on }} style={[styles.langPill, phone && phoneStyles.langPill, on && styles.langPillOn]}>
            <Text style={[styles.langText, phone && phoneStyles.langText, on && styles.langTextOn]}>{SHELL_WORDS[each].languageName}</Text>
          </Touch>
        );
      })}
    </View>
  );
}

/** A row of buttons, the primary filling it; `stacked` puts them one under another, full width, for labels too long to share a row. */
export function Buttons({ children, stacked = false }: { readonly children: ReactNode; readonly stacked?: boolean }) {
  const phone = usePhone();
  return <View style={[styles.btns, phone && phoneStyles.btns, stacked && styles.btnsStacked]}>{children}</View>;
}

/** The kiosk's big button: primary (brand red, fills the row) or plain (outlined). */
export function KioskButton({ label, onPress, primary = false, disabled = false, testID, grow }: { readonly label: string; readonly onPress: () => void; readonly primary?: boolean; readonly disabled?: boolean; readonly testID?: string; readonly grow?: boolean }) {
  const phone = usePhone();
  const onBrand = useContext(OnBrand);
  return (
    <Touch
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.btn, phone && phoneStyles.btn, primary && styles.btnPrimary, (grow ?? primary) && styles.btnGrow, disabled && styles.btnOff, onBrand && styles.btnOnBrand, onBrand && disabled && styles.btnOnBrandOff, pressed && !disabled && styles.btnPressed]}
    >
      <Text style={[styles.btnText, phone && phoneStyles.btnText, primary && styles.btnTextPrimary, disabled && styles.btnTextOff, onBrand && styles.btnTextOnBrand, onBrand && disabled && styles.btnTextOnBrandOff]}>{label}</Text>
    </Touch>
  );
}

/** A quiet button under a screen's main part, for the other way to do it (Member: the phone entry instead of the QR, and back). */
export function QuietButton({ label, onPress, testID }: { readonly label: string; readonly onPress: () => void; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <Touch testID={testID} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.quiet, phone && phoneStyles.quiet, pressed && styles.quietPressed]}>
      <Text style={[styles.quietText, phone && phoneStyles.quietText]}>{label}</Text>
    </Touch>
  );
}

/**
 * A photo slot: the item's picture, cropped to fill the slot, when this
 * station holds it; else the hatched placeholder with the camera and the word
 * "Photo", until station sync brings item media.
 */
export function Photo({ variant, image }: { readonly variant: 'tile' | 'drink' | 'line' | 'bar' | 'row' | 'head' | 'card'; readonly image: string | null | undefined }) {
  const word = useShellWords();
  const id = useId().replace(/:/g, '');
  const phone = usePhone();
  const picture = useMedia(image);
  const dark = variant === 'bar';
  const small = variant === 'line' || variant === 'row' || variant === 'head' || (phone && variant === 'bar');
  if (picture !== undefined) {
    return <Image source={typeof picture === 'string' ? { uri: picture } : picture} resizeMode="cover" style={[styles.photo, styles.photoFill, dark && styles.photoDark, styles[`photo_${variant}`], phone && phoneStyles[`photo_${variant}`]]} testID="photo-image" accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.photo, dark && styles.photoDark, styles[`photo_${variant}`], phone && phoneStyles[`photo_${variant}`]]} testID="photo-placeholder">
      <Hatch id={`hatch${id}`} stripe={dark ? colour.photoDarkStripe : colour.photoStripe} band={dark ? 8 : 10} />
      <CameraIcon size={variant === 'line' || variant === 'row' || variant === 'head' ? 22 : variant === 'bar' ? (phone ? 20 : 26) : phone ? 26 : 30} tint={dark ? colour.photoDarkInk : colour.photoInk} />
      <Text style={[styles.photoText, dark && styles.photoTextDark, variant === 'line' && styles.photoTextLine, variant === 'bar' && styles.photoTextBar, small && styles.photoTextLine]}>{word('photo')}</Text>
    </View>
  );
}

/** The dark bar pinned on top of the order page: the bowl's photo slot, its live weight, what it is, the rate and its price. */
/** What stands where a weight or an amount would, when there is none to show (the scale gives no reading): never a zero, which reads as a weight or a price. */
export const NOTHING = '–';

/** The bowl bar: the live weight and its price; `null` for either when the scale gives no reading. */
export function BowlBar({ grams, unit, caption, rate, price, image, plain = false }: { readonly grams: string | null; readonly unit: string; readonly caption: string; readonly rate: string; readonly price: string | null; readonly image?: string | null; readonly plain?: boolean }) {
  const phone = usePhone();
  const meta = (
    <View style={[styles.barMeta, phone && phoneStyles.barMeta]}>
      <Text style={[styles.barMetaText, phone && phoneStyles.barMetaText]}>{caption}</Text>
      <Text style={[styles.barMetaText, phone && phoneStyles.barMetaText]}>{rate}</Text>
    </View>
  );
  return (
    <View style={[styles.bar, phone && phoneStyles.bar, plain && !phone && styles.barPlain]} testID="bowl-bar">
      {!plain && <Photo variant="bar" image={image} />}
      <Text style={[styles.grams, phone && phoneStyles.grams]} testID="bowl-grams">
        {grams ?? NOTHING}
        {grams !== null && <Text style={[styles.gramsUnit, phone && phoneStyles.gramsUnit]}>{` ${unit}`}</Text>}
      </Text>
      {!phone && meta}
      <Text style={[styles.barPrice, phone && phoneStyles.barPrice]} testID="bowl-price">
        {price ?? NOTHING}
      </Text>
      {/* On a phone the weight and the price share the first line and the caption takes the second. */}
      {phone && meta}
    </View>
  );
}

/** The amber strip under the bowl bar: what the scale needs from the diner. `boxed`: a box as wide as the number pad above or below it, in a sheet. */
export function Notice({ icon, strong, boxed = false, children }: { readonly icon: 'down' | 'alert'; readonly strong?: string; readonly boxed?: boolean; readonly children: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={[styles.warn, phone && phoneStyles.warn, boxed && styles.warnBoxed]} accessibilityRole="alert" testID="scale-notice">
      <View style={{ flexShrink: 0 }}>{icon === 'down' ? <DownIcon size={phone ? 20 : 24} tint={colour.warnInk} /> : <AlertIcon size={phone ? 20 : 24} tint={colour.warnInk} />}</View>
      <Text style={[styles.warnText, phone && phoneStyles.warnText]}>
        {strong !== undefined && <Text style={styles.warnStrong}>{`${strong} `}</Text>}
        {children}
      </Text>
    </View>
  );
}

/**
 * The order page's scroll between the bars. `toTop` brings it back to its
 * start when it turns true (the bill sheet opening), so the dimmed page under
 * the sheet never shows a tile cut in half under the bowl bar. `tight`: the
 * narrower insets of a scroll beside the category rail.
 */
export function Scroll({ children, toTop = false, tight = false }: { readonly children: ReactNode; readonly toTop?: boolean; readonly tight?: boolean }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const phone = usePhone();
  useEffect(() => {
    if (toTop) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [toTop]);
  return (
    <ScrollView ref={scroll} style={styles.scrollView} contentContainerStyle={[styles.scroll, tight && styles.scrollTight, phone && phoneStyles.scroll, phone && tight && phoneStyles.scrollTight]}>
      {children}
    </ScrollView>
  );
}

export function Section({ title, note, chip, lead, first = false, pill: _pill = false, testID, children }: { readonly title: string; readonly note: string; readonly chip?: string; readonly lead?: string; readonly first?: boolean; readonly pill?: boolean; readonly testID?: string; readonly children: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={[styles.section, phone && phoneStyles.section]} testID={testID}>
      <View style={[styles.sec, phone && phoneStyles.sec, first && styles.secFirst]}>
        <Text style={[styles.secTitle, phone && phoneStyles.secTitle]} accessibilityRole="header">
          {title}
        </Text>
        {chip !== undefined && (
          <View style={styles.secPill}>
            <Text style={[styles.secPillText, phone && phoneStyles.secPillText]}>{chip}</Text>
          </View>
        )}
        <Text style={[styles.secNote, phone && phoneStyles.secNote]}>{note}</Text>
      </View>
      {lead !== undefined && <Text style={[styles.secLead, phone && phoneStyles.secLead]}>{lead}</Text>}
      {children}
    </View>
  );
}

/** Tiles in rows of `columns`, equal widths, a gap between; on a phone at most two photo tiles a row, or three spice levels. */
export function Grid({ columns: wanted, gap = 'tile', children }: { readonly columns: number; readonly gap?: 'tile' | 'spice'; readonly children: ReactNode }) {
  const phone = usePhone();
  const columns = phone ? Math.min(wanted, gap === 'spice' ? 3 : 2) : wanted;
  const gapPx = gap === 'spice' ? (phone ? 8 : 10) : phone ? 10 : 14;
  const items = Children.toArray(children);
  const rows: ReactNode[][] = [];
  for (let at = 0; at < items.length; at += columns) rows.push(items.slice(at, at + columns));
  return (
    <View style={{ gap: gapPx }}>
      {rows.map((row, index) => (
        <View key={index} style={[styles.gridRow, { gap: gapPx }]}>
          {row}
          {Array.from({ length: columns - row.length }, (_, pad) => (
            <View key={`pad${String(pad)}`} style={styles.cell} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** A choice with a photo: pick one (soup). Picked: dark border and ring and a tick on the photo, never colour alone. */
export function PickTile({ name, note, picked, onPress, image, testID }: { readonly name: string; readonly note?: string; readonly picked: boolean; readonly onPress: () => void; readonly image?: string | null; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <Touch testID={testID} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: picked }} style={[styles.cell, styles.tile, picked && styles.tilePicked]}>
      <View>
        {image !== undefined && <Photo variant="tile" image={image} />}
        {picked && (
          <View style={styles.badge}>
            <TickIcon size={20} tint={colour.surface} />
          </View>
        )}
      </View>
      <View style={[styles.tx, phone && phoneStyles.tx]}>
        <Text style={[styles.tileName, phone && phoneStyles.tileName]}>{name}</Text>
        {note !== undefined && <Text style={[styles.tileNote, phone && phoneStyles.tileNote]}>{note}</Text>}
      </View>
    </Touch>
  );
}

/** A spice level: its chillies (none: a crossed-out one) and its name, no photo. */
export function SpiceTile({ name, chillies, picked, onPress, testID }: { readonly name: string; readonly chillies: number; readonly picked: boolean; readonly onPress: () => void; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <Touch testID={testID} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: picked }} style={[styles.cell, styles.spice, phone && phoneStyles.spice, picked && styles.spicePicked]}>
      {picked && (
        <View style={styles.spiceTick}>
          <TickIcon size={14} tint={colour.surface} />
        </View>
      )}
      <View style={styles.pep}>{chillies === 0 ? <NoChilliIcon size={20} /> : Array.from({ length: chillies }, (_, at) => <ChilliIcon key={at} size={20} />)}</View>
      <Text style={[styles.spiceName, phone && phoneStyles.spiceName, picked && styles.spiceNameOn]}>{name}</Text>
    </Touch>
  );
}

/** A counted choice with a photo (add-on, drink): minus, the count, plus. One or more: dark border and ring and the count on the photo. */
export function CountTile({ name, note, count, max, onAdd, onRemove, addLabel, removeLabel, drink = false, image, testID }: { readonly name: string; readonly note: string; readonly count: number; readonly max: number; readonly onAdd: () => void; readonly onRemove: () => void; readonly addLabel: string; readonly removeLabel: string; readonly drink?: boolean; readonly image?: string | null; readonly testID?: string }) {
  const some = count > 0;
  const full = count >= max;
  const phone = usePhone();
  return (
    <View testID={testID} style={[styles.cell, styles.tile, some && styles.tilePicked]}>
      <View>
        {image !== undefined && <Photo variant={drink ? 'drink' : 'tile'} image={image} />}
        {some && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{String(count)}</Text>
          </View>
        )}
      </View>
      <View style={[styles.tx, phone && phoneStyles.tx]}>
        <Text style={[styles.tileName, phone && phoneStyles.tileName]}>{name}</Text>
        <Text style={[styles.tileNote, phone && phoneStyles.tileNote]}>{note}</Text>
      </View>
      <View style={[styles.step, drink && styles.stepDrink, phone && phoneStyles.step]}>
        <Touch onPress={onRemove} disabled={!some} accessibilityRole="button" accessibilityLabel={removeLabel} accessibilityState={{ disabled: !some }} style={[styles.sbtn, drink && styles.sbtnDrink, phone && phoneStyles.sbtn, !some && styles.sbtnOff]}>
          <Text style={[styles.sbtnText, !some && styles.sbtnTextOff]}>−</Text>
        </Touch>
        <Text style={[styles.q, phone && phoneStyles.q]}>{String(count)}</Text>
        <Touch onPress={onAdd} disabled={full} accessibilityRole="button" accessibilityLabel={addLabel} accessibilityState={{ disabled: full }} style={[styles.sbtn, drink && styles.sbtnDrink, phone && phoneStyles.sbtn, full && styles.sbtnOff]}>
          <Text style={[styles.sbtnText, full && styles.sbtnTextOff]}>+</Text>
        </Touch>
      </View>
    </View>
  );
}

/** The order page's foot: the live subtotal, the action, and, when the action is off, one line saying why. */
export function TotalBar({ label, amount, action, why }: { readonly label: string; readonly amount: string; readonly action: ReactNode; readonly why?: string }) {
  const phone = usePhone();
  const onBrand = useContext(OnBrand);
  return (
    <>
      <View style={[styles.sum, phone && phoneStyles.sum]}>
        <View>
          <Text style={[styles.sumLabel, phone && phoneStyles.sumLabel, onBrand && styles.onBrandText]}>{label}</Text>
          <Text style={[styles.sumValue, phone && phoneStyles.sumValue, onBrand && styles.sumValueOnBrand]} testID="subtotal">
            {amount}
          </Text>
        </View>
        <View style={[styles.sumAction, phone && phoneStyles.sumAction]}>{action}</View>
      </View>
      {why !== undefined && (
        <Text style={[styles.need, phone && phoneStyles.need, onBrand && styles.onBrandText]} testID="why-not">
          {why}
        </Text>
      )}
    </>
  );
}

/** The bill as a sheet over the dimmed page: the grab handle, then its content. */
export function Sheet({ children }: { readonly children: ReactNode }) {
  const phone = usePhone();
  return (
    <View style={styles.sheetLayer} testID="bill-sheet">
      <View style={styles.dim} />
      <View style={[styles.sheet, phone && phoneStyles.sheet]}>
        <View style={styles.grab} />
        {children}
      </View>
    </View>
  );
}

/** One line of the bill: its picture, name and detail, its amount, and (a bowl's) a way to take it off under the amount. */
export function BillLine({ name, detail, amount, image, action }: { readonly name: string; readonly detail: string; readonly amount: string; readonly image?: string | null; readonly action?: { readonly label: string; readonly onPress: () => void; readonly testID: string } }) {
  const phone = usePhone();
  return (
    <View style={[styles.line, phone && phoneStyles.line]}>
      <Photo variant="line" image={image} />
      <View style={[styles.lineText, phone && phoneStyles.lineText]}>
        <Text style={[styles.lineName, phone && phoneStyles.lineName]}>{name}</Text>
        <Text style={[styles.lineNote, phone && phoneStyles.lineNote]}>{detail}</Text>
      </View>
      <BillAmount amount={amount} {...(action !== undefined && { action: { ...action, accessibilityLabel: `${action.label} ${name}` } })} />
    </View>
  );
}

/** The bill's lines; `removable` when a line can be taken off, so every line keeps the Remove slot and the amounts stay in one column. */
export function BillLines({ removable = false, children }: { readonly removable?: boolean; readonly children: ReactNode }) {
  return (
    <BillColumnProvider removable={removable}>
      <ScrollView style={styles.lines}>{children}</ScrollView>
    </BillColumnProvider>
  );
}

/**
 * The bill's one line under its title: the order type, then who is ordering
 * when that is said (a member or a guest). Never a name, a phone or a
 * character of the pass.
 */
export function BillStatus({ dining, who }: { readonly dining?: string; readonly who?: { readonly label: string; readonly member: boolean } }) {
  const phone = usePhone();
  const text = [styles.chipText, phone && phoneStyles.chipText];
  return (
    <View style={styles.billStatus} testID="bill-status">
      {dining !== undefined && <Text style={text}>{dining}</Text>}
      {dining !== undefined && who !== undefined && <View style={styles.billDot} />}
      {who?.member === true && <PersonIcon size={phone ? 18 : 22} tint={colour.ink2} />}
      {who !== undefined && <Text style={text}>{who.label}</Text>}
    </View>
  );
}

/** The bill's total, its amount in the lines' column (`removable` as the lines above it). */
export function BillTotal({ label, amount, removable = false }: { readonly label: string; readonly amount: string; readonly removable?: boolean }) {
  const phone = usePhone();
  return (
    <View style={[styles.tot, phone && phoneStyles.tot]}>
      <Text style={[styles.totLabel, phone && phoneStyles.totLabel]}>{label}</Text>
      <BillAmount big amount={amount} removable={removable} testID="bill-subtotal" />
    </View>
  );
}

const styles = StyleSheet.create({
  tapAnywhere: { flex: 1, minHeight: 0 },
  screen: { flex: 1, backgroundColor: colour.ground },
  main: { flex: 1, minHeight: 0 },
  top: { height: 84, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 32, backgroundColor: colour.surface, borderBottomWidth: 1, borderBottomColor: colour.line },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.s, height: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colour.sunk },
  chips: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  chipText: { fontFamily: face.textMedium, fontSize: type.chip, color: colour.ink2 },
  ghost: { marginLeft: 'auto', height: 56, paddingHorizontal: 18, borderRadius: radius.ghost, borderWidth: 1, borderColor: colour.line2, backgroundColor: colour.surface, justifyContent: 'center' },
  ghostText: { fontFamily: face.textMedium, fontSize: type.ghost, color: colour.ink2 },
  bodyScroll: { flex: 1, minHeight: 0 },
  body: { flexGrow: 1, paddingTop: 40, paddingHorizontal: 40, paddingBottom: space.l, gap: 28 },
  bodyFit: { gap: space.ml },
  // Grows into the space the body has, and never shrinks under its own content.
  hero: { flexGrow: 1, flexShrink: 0, alignItems: 'center', justifyContent: 'center', gap: 22 },
  heading: { fontFamily: face.display, fontSize: type.heading * 1.5, lineHeight: type.heading * 1.5, color: colour.brand, textTransform: 'uppercase', paddingTop: 6 },
  sheetHeading: { fontSize: type.sheetHeading * 1.45, lineHeight: type.sheetHeading * 1.45 },
  endHeading: { fontSize: type.endTitle * 1.6, lineHeight: type.endTitle * 1.6, textAlign: 'center' },
  lead: { fontFamily: face.text, fontSize: type.lead, lineHeight: type.lead * 1.45, color: colour.muted },
  leadStrong: { fontFamily: face.textBold, color: colour.ink },
  small: { fontFamily: face.text, fontSize: type.small, lineHeight: type.small * 1.45, color: colour.muted, textAlign: 'center' },
  left: { textAlign: 'left' },
  foot: { paddingTop: space.ml, paddingHorizontal: 40, paddingBottom: 36, backgroundColor: colour.surface, borderTopWidth: 1, borderTopColor: colour.line, gap: 14 },
  footBrand: { backgroundColor: colour.brand, borderTopWidth: 0, borderTopLeftRadius: 34, borderTopRightRadius: 34, paddingTop: 24, paddingBottom: 30, gap: space.s },
  onBrandText: { color: colour.cream },
  sumValueOnBrand: { color: colour.cream, fontFamily: face.display, fontSize: 48, lineHeight: 52, letterSpacing: 0.5 },
  lang: { flexDirection: 'row', gap: space.s, justifyContent: 'center' },
  langPill: { height: 52, minWidth: 72, paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 2, borderColor: colour.cream, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  langPillOn: { borderColor: colour.cream, backgroundColor: colour.cream },
  langText: { fontFamily: face.textBold, fontSize: 17, color: colour.cream },
  langTextOn: { color: colour.brand },
  btns: { flexDirection: 'row', gap: space.m },
  btnsStacked: { flexDirection: 'column', alignItems: 'stretch' },
  btn: { height: 88, borderRadius: radius.button, borderWidth: 2.5, borderColor: colour.ink, backgroundColor: 'transparent', paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' },
  btnGrow: { flex: 1 },
  btnPrimary: { backgroundColor: colour.brand, borderColor: colour.brand, boxShadow: `0 6px 0 ${colour.brandDeep}` },
  btnOnBrand: { backgroundColor: colour.cream, borderColor: colour.cream, boxShadow: `0 6px 0 ${colour.brandDeep}` },
  btnOnBrandOff: { backgroundColor: 'transparent', borderColor: 'rgba(255,244,225,0.55)', boxShadow: 'none' },
  btnOff: { backgroundColor: colour.off, borderColor: colour.off, boxShadow: 'none' },
  btnPressed: { transform: [{ translateY: 1 }], opacity: 0.94 },
  btnText: { fontFamily: face.textBold, fontSize: type.button, lineHeight: type.button * 1.15, color: colour.ink, textAlign: 'center' },
  btnTextPrimary: { color: colour.onBrand },
  btnTextOff: { color: colour.offInk },
  btnTextOnBrand: { color: colour.brand, fontFamily: face.display, fontSize: 30, lineHeight: 34, textTransform: 'uppercase' },
  btnTextOnBrandOff: { color: colour.cream, fontFamily: face.textBold, fontSize: type.button * 0.85, textTransform: 'none' },
  // The drawing takes what the card's words leave, up to its full size; it is what gives when the screen is short.
  quiet: { alignSelf: 'center', minHeight: 64, justifyContent: 'center', paddingHorizontal: space.l, borderRadius: radius.pill, borderWidth: 2, borderColor: colour.line2, backgroundColor: colour.surface },
  quietPressed: { backgroundColor: colour.sunk },
  quietText: { fontFamily: face.textSemi, fontSize: type.body, color: colour.ink, textAlign: 'center' },
  photo: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colour.photo },
  photoDark: { backgroundColor: colour.photoDark },
  // A bundled picture carries its own pixel size, which an image takes as its width unless told: fill the slot (line and bar set their own).
  photoFill: { width: '100%' },
  // Beside the category rail a food tile is 282 px wide (two a row), its slot 3 by 2 like the soup and snack pictures; a drink tile is 183 px (three a row), its slot 5 by 7 like the drink pictures, so each shows whole.
  photo_tile: { height: 200 },
  photo_drink: { height: 256 },
  photo_line: { width: 72, height: 72, borderRadius: radius.sm, gap: 4 },
  photo_bar: { width: 88, height: 88, borderRadius: radius.bar },
  // A row tile's picture, on the right of its words: 4 by 3, so a 3 by 2 menu picture loses only its plain sides.
  photo_row: { width: 116, height: 90, borderRadius: radius.sm, gap: 4, flexShrink: 0 },
  photo_head: { width: 96, height: 72, borderRadius: radius.sm, gap: 4, flexShrink: 0 },
  // An offer card's picture: the card's width, 3 by 2.
  photo_card: { height: 176 },
  photoText: { fontFamily: face.textSemi, fontSize: type.photo, letterSpacing: 1.1, textTransform: 'uppercase', color: colour.photoInk },
  photoTextDark: { color: colour.photoDarkInk, fontSize: type.photoBar },
  photoTextLine: { fontSize: type.photoSmall },
  photoTextBar: { fontSize: type.photoBar },
  // On a screen too narrow for one row, the caption and the price drop to a second line rather than squeeze the caption.
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 22, rowGap: 12, paddingVertical: 18, paddingHorizontal: 40, backgroundColor: colour.ground, borderBottomWidth: 1, borderBottomColor: colour.line },
  // Inside the bowl's sheet: the sheet's insets, and no picture (the sheet's head shows it).
  barPlain: { paddingVertical: space.ml, paddingHorizontal: space.l },
  // The weight and the price never wrap.
  grams: { flexShrink: 0, fontFamily: face.display, fontSize: type.grams * 1.5, lineHeight: type.grams * 1.5, color: colour.brand, fontVariant: ['tabular-nums'] },
  gramsUnit: { fontFamily: face.display, fontSize: type.gramsUnit * 1.4, color: colour.brand, letterSpacing: 0 },
  barMeta: { gap: 6, flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  barMetaText: { fontFamily: face.textSemi, fontSize: type.barMeta, color: colour.muted },
  barPrice: { flexShrink: 0, marginLeft: 'auto', fontFamily: face.display, fontSize: type.barPrice * 1.3, color: colour.ink, fontVariant: ['tabular-nums'] },
  warn: { flexDirection: 'row', gap: space.sm, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 40, backgroundColor: colour.warnSoft, borderBottomWidth: 1, borderBottomColor: colour.warnLine },
  warnBoxed: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingHorizontal: space.l, borderWidth: 1, borderColor: colour.warnLine, borderRadius: radius.button },
  warnText: { flexShrink: 1, fontFamily: face.text, fontSize: type.notice, lineHeight: type.notice * 1.35, color: colour.warnInk },
  warnStrong: { fontFamily: face.textBold },
  scrollView: { flex: 1 },
  scroll: { paddingTop: 28, paddingHorizontal: 40, paddingBottom: 40, gap: 14 },
  scrollTight: { paddingTop: space.ml, paddingHorizontal: space.ml, paddingBottom: space.l },
  section: { gap: 14 },
  sec: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, rowGap: space.xs, marginTop: 26, marginBottom: space.xxs },
  secFirst: { marginTop: 0 },
  secTitle: { fontFamily: face.display, fontSize: 66, lineHeight: 68, color: colour.brand, textTransform: 'uppercase', paddingTop: 4 },
  secNote: { fontFamily: face.textSemi, fontSize: type.sectionNote, color: colour.muted2 },
  secLead: { fontFamily: face.textMedium, fontSize: 19, lineHeight: 26, color: colour.muted, marginTop: -6, marginBottom: space.s },
  secPilled: { alignItems: 'center', flexWrap: 'wrap', rowGap: space.xs },
  secPill: { backgroundColor: colour.ok, borderRadius: radius.pill, paddingVertical: 7, paddingHorizontal: space.m },
  secPillText: { fontFamily: face.textBold, fontSize: 18, lineHeight: 22, color: colour.onBrand },
  gridRow: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0 },
  tile: { borderRadius: radius.tile, borderWidth: 3, borderColor: colour.surface, backgroundColor: colour.surface, overflow: 'hidden', boxShadow: '0 2px 0 rgba(41,41,47,0.06), 0 18px 40px -18px rgba(41,41,47,0.25)' },
  tilePicked: { borderColor: colour.ok, boxShadow: `0 0 0 2px ${colour.ok}, 0 18px 40px -18px rgba(41,41,47,0.25)` },
  badge: { position: 'absolute', top: 10, right: 10, minWidth: 44, height: 44, borderRadius: 22, backgroundColor: colour.amber, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.s },
  badgeText: { fontFamily: face.display, fontSize: 24, color: colour.ink },
  tx: { paddingTop: 14, paddingHorizontal: 18, paddingBottom: 16, gap: space.xs },
  tileName: { fontFamily: face.display, fontSize: 30, lineHeight: 32, color: colour.ink, textTransform: 'uppercase' },
  tileNote: { fontFamily: face.textSemi, fontSize: type.tileNote, lineHeight: type.tileNote * 1.35, color: colour.muted },
  step: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm, marginTop: 'auto' },
  // A narrow tile (four a row in the drink or snack pop-up on a 750 px kiosk) narrows the steppers, never below a 44 px target.
  sbtn: { width: 60, minWidth: 44, flexShrink: 1, height: 60, borderRadius: radius.step, borderWidth: 2.5, borderColor: colour.ink, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center' },
  stepDrink: { paddingHorizontal: space.s },
  sbtnDrink: { width: 52, height: 52 },
  sbtnOff: { borderColor: colour.stepOffLine },
  sbtnText: { fontFamily: face.textMedium, fontSize: type.step, lineHeight: type.step, color: colour.ink },
  sbtnTextOff: { color: colour.stepOffInk },
  q: { minWidth: 28, flexShrink: 1, textAlign: 'center', fontFamily: face.display, fontSize: type.count + 8, color: colour.ink },
  spice: { minHeight: 112, paddingVertical: space.sm, paddingHorizontal: space.s, borderRadius: radius.spice, borderWidth: 2, borderColor: colour.line, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center', gap: 6 },
  spicePicked: { borderColor: colour.brand, backgroundColor: colour.brand, boxShadow: `0 6px 0 ${colour.brandDeep}` },
  spiceNameOn: { color: colour.cream },
  spiceTick: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: colour.amber, alignItems: 'center', justifyContent: 'center' },
  pep: { flexDirection: 'row', gap: 1, height: 22, alignItems: 'center' },
  spiceName: { fontFamily: face.textSemi, fontSize: type.spiceName, lineHeight: type.spiceName * 1.2, color: colour.ink, textAlign: 'center' },
  sum: { flexDirection: 'row', alignItems: 'center', gap: space.ml },
  sumLabel: { fontFamily: face.textBold, fontSize: type.totalLabel, color: colour.muted },
  sumValue: { fontFamily: face.display, fontSize: type.total + 6, color: colour.ink, fontVariant: ['tabular-nums'] },
  sumAction: { marginLeft: 'auto', flexBasis: 420, flexShrink: 1, flexDirection: 'row' },
  need: { fontFamily: face.textMedium, fontSize: type.need, color: colour.warnInk },
  sheetLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colour.dim },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '96%', backgroundColor: colour.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: space.m, paddingHorizontal: 40, paddingBottom: 36, gap: 18, boxShadow: '0 -12px 40px rgba(0,0,0,0.18)' },
  grab: { width: 72, height: 6, borderRadius: 3, backgroundColor: colour.line2, alignSelf: 'center' },
  lines: { flexGrow: 0, minHeight: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colour.divider },
  lineText: { flex: 1, minWidth: 0 },
  lineName: { fontFamily: face.textSemi, fontSize: type.lineName, color: colour.ink },
  lineNote: { fontFamily: face.text, fontSize: type.lineNote, color: colour.muted, marginTop: space.xs },
  billStatus: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colour.sunk },
  billDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colour.muted2 },
  tot: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  totLabel: { fontFamily: face.textSemi, fontSize: type.sheetTotalLabel, color: colour.ink },
});

/** The kiosk parts on a phone's width (usePhone), laid over `styles`: smaller type and insets, every tap target still at least 44 px. */
const phoneStyles = StyleSheet.create({
  top: { height: 'auto', minHeight: 64, flexWrap: 'wrap', alignContent: 'center', rowGap: space.s, paddingVertical: 10, paddingHorizontal: space.m },
  chipText: { fontSize: type.chipPhone },
  ghost: { height: 44, paddingHorizontal: 14 },
  ghostText: { fontSize: type.ghostPhone },
  body: { paddingTop: space.l, paddingHorizontal: space.ml, gap: space.ml },
  pageHeading: { fontSize: type.headingPhone, lineHeight: type.headingPhone * 1.15 },
  sheetHeading: { fontSize: type.sheetHeadingPhone, lineHeight: type.sheetHeadingPhone * 1.15 },
  endHeading: { fontSize: type.endTitlePhone, lineHeight: type.endTitlePhone * 1.15 },
  lead: { fontSize: type.leadPhone, lineHeight: type.leadPhone * 1.45 },
  small: { fontSize: type.smallPhone, lineHeight: type.smallPhone * 1.45 },
  foot: { paddingTop: 14, paddingHorizontal: space.m, paddingBottom: space.m, gap: space.sm },
  lang: { gap: space.s },
  langPill: { flex: 1, minWidth: 0, height: 52, paddingHorizontal: space.s },
  langText: { fontSize: type.languagePhone },
  btns: { gap: space.sm },
  btn: { height: 'auto', minHeight: 64, paddingVertical: space.s, paddingHorizontal: space.m },
  btnText: { fontSize: type.buttonPhone, lineHeight: type.buttonPhone * 1.2 },
  quiet: { minHeight: 48, paddingHorizontal: space.ml },
  quietText: { fontSize: type.ghost },
  photo_tile: { height: 94 },
  photo_drink: { height: 199 },
  photo_line: { width: 52, height: 52 },
  photo_bar: { width: 56, height: 56, borderRadius: radius.sm },
  photo_row: { width: 72, height: 56 },
  photo_head: { width: 64, height: 48 },
  photo_card: { height: 92 },
  bar: { columnGap: 14, rowGap: space.s, paddingVertical: space.sm, paddingHorizontal: space.m },
  grams: { fontSize: type.gramsPhone, lineHeight: type.gramsPhone, letterSpacing: -0.8 },
  gramsUnit: { fontSize: type.gramsUnitPhone },
  barMeta: { flexBasis: '100%', gap: space.xxs },
  barMetaText: { fontSize: type.barMetaPhone },
  barPrice: { fontSize: type.barPricePhone },
  warn: { gap: 10, paddingVertical: 10, paddingHorizontal: space.m },
  warnText: { fontSize: type.noticePhone, lineHeight: type.noticePhone * 1.35 },
  scroll: { paddingTop: space.ml, paddingHorizontal: space.m, paddingBottom: space.l, gap: space.sm },
  scrollTight: { paddingTop: space.sm, paddingHorizontal: 10, paddingBottom: space.m },
  section: { gap: space.sm },
  sec: { flexWrap: 'wrap', columnGap: 10, rowGap: space.xxs, marginTop: space.sm },
  secTitle: { fontSize: 38, lineHeight: 40 },
  secNote: { fontSize: type.sectionNotePhone },
  secLead: { fontSize: 15, lineHeight: 21 },
  secPill: { paddingVertical: space.xs, paddingHorizontal: space.sm },
  secPillText: { fontSize: 14, lineHeight: 18 },
  tx: { paddingTop: 10, paddingHorizontal: space.sm, paddingBottom: space.sm },
  tileName: { fontSize: 20, lineHeight: 22 },
  tileNote: { fontSize: type.tileNotePhone, lineHeight: type.tileNotePhone * 1.35 },
  step: { paddingHorizontal: space.s, paddingBottom: space.s },
  sbtn: { width: 44, height: 44, borderRadius: radius.sm },
  q: { minWidth: 28 },
  spice: { minHeight: 88, paddingHorizontal: 6 },
  spiceName: { fontSize: type.spiceNamePhone, lineHeight: type.spiceNamePhone * 1.2 },
  sum: { gap: 14 },
  sumLabel: { fontSize: type.totalLabelPhone },
  sumValue: { fontSize: type.totalPhone },
  sumAction: { flexBasis: 220 },
  need: { fontSize: type.needPhone },
  sheet: { paddingTop: space.sm, paddingHorizontal: space.m, paddingBottom: space.m, gap: 14 },
  line: { gap: space.sm, paddingVertical: 10 },
  lineText: { flex: 1 },
  lineName: { fontSize: type.lineNamePhone },
  lineNote: { fontSize: type.lineNotePhone },
  tot: { gap: space.sm },
  totLabel: { fontSize: type.sheetTotalLabelPhone },
});
