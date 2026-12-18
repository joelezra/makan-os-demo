import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './text.tsx';
import { CloseIcon, TickIcon } from './icons.tsx';
import { CountTile, Photo, PickTile } from './kiosk.tsx';
import { usePhone } from './phone.ts';
import { colour, face, radius, space } from './tokens.ts';
import { Touch } from './touch.tsx';

/**
 * The order page's menu, laid out as the client's reference kiosk (Joel
 * 2026-11-17, board "KM kiosk in the Nak Nak layout"): a welcome line, row
 * tiles with the words on the left and the picture on the right, the bowl's
 * sheet a soup opens, and the offer of a drink after it. On a phone's width
 * the tiles are the kit's picture-on-top ones: a row has no room there.
 */

/** Sizes in px these parts alone use (the kiosk's, then a phone's). */
const size = { welcome: 26, welcomePhone: 19, name: 18, note: 15, picked: 15, step: 26, count: 20, sheetName: 26, sheetNamePhone: 20, sheetNote: 18, sheetNotePhone: 15, offerTitle: 32, offerTitlePhone: 22, offerName: 20, offerNamePhone: 16, offerPrice: 18, offerPricePhone: 15, no: 21, noPhone: 17 } as const;

/** The line over the menu: who welcomes the diner. */
export function MenuHeading({ children }: { readonly children: string }) {
  const phone = usePhone();
  return (
    <Text style={[styles.welcome, phone && phoneStyles.welcome]} accessibilityRole="header">
      {children}
    </Text>
  );
}

/** The words "Sold out" on a dark pill under a greyed item's name: marked in words, never by grey alone. */
function SoldOutPill({ words }: { readonly words: string }) {
  return (
    <View style={styles.soldOut}>
      <Text style={styles.soldOutText}>{words}</Text>
    </View>
  );
}

/** A phone's picture-on-top tile, greyed with the pill over it when sold out. */
function SoldOutDim({ soldOut, children }: { readonly soldOut: string | undefined; readonly children: ReactNode }) {
  if (soldOut === undefined) return children;
  return (
    <View style={styles.cell}>
      <View style={styles.off}>{children}</View>
      <View style={styles.soldOutOver} pointerEvents="none">
        <SoldOutPill words={soldOut} />
      </View>
    </View>
  );
}

/**
 * A choice in a row (a soup, a bowl option): its name and note on the left,
 * its picture on the right when it is given one (an option has none).
 * Picked: a green border and a ticked line saying what goes with it (the
 * spice level), never colour alone.
 */
export function MenuPick({ name, note, picked, pickedNote, soldOut, onPress, image, testID }: { readonly name: string; readonly note?: string; readonly picked: boolean; readonly pickedNote?: string; readonly soldOut?: string; readonly onPress: () => void; readonly image?: string | null; readonly testID?: string }) {
  const phone = usePhone();
  const off = soldOut !== undefined;
  if (phone || image !== undefined) return <SoldOutDim soldOut={soldOut}><PickTile name={name} picked={picked} onPress={off ? () => undefined : onPress} {...(note !== undefined && { note })} {...(image !== undefined && { image })} {...(testID !== undefined && { testID })} /></SoldOutDim>;
  return (
    <Touch testID={testID} onPress={onPress} disabled={off} accessibilityRole="button" accessibilityState={{ selected: picked, disabled: off }} style={({ pressed }) => [styles.cell, styles.tile, styles.row, picked && styles.tileOn, pressed && styles.pressed]}>
      <View style={styles.words}>
        <Text style={[styles.name, off && styles.off]}>{name}</Text>
        {note !== undefined && <Text style={[styles.note, off && styles.off]}>{note}</Text>}
        {off && <SoldOutPill words={soldOut} />}
        {picked && (
          <View style={styles.pickedLine}>
            <View style={styles.tick}>
              <TickIcon size={14} tint={colour.surface} />
            </View>
            {pickedNote !== undefined && <Text style={styles.pickedText}>{pickedNote}</Text>}
          </View>
        )}
      </View>
      {image !== undefined && (
        <View style={off && styles.off}>
          <Photo variant="row" image={image} />
        </View>
      )}
    </Touch>
  );
}

/**
 * A counted choice in a row (a snack, a drink, a bowl's add-on): its name and
 * price on the left, its picture on the right when it is given one, and
 * minus, the count, plus under them. One or more: a green border, and the
 * count on the picture when there is one.
 */
export function MenuCount({ name, note, count, max, soldOut, onAdd, onRemove, addLabel, removeLabel, image, testID }: { readonly name: string; readonly note: string; readonly count: number; readonly max: number; readonly soldOut?: string; readonly onAdd: () => void; readonly onRemove: () => void; readonly addLabel: string; readonly removeLabel: string; readonly image?: string | null; readonly testID?: string }) {
  const phone = usePhone();
  const off = soldOut !== undefined;
  // Sold out: no more can be added, and what the order already holds can still come off.
  const most = off ? count : max;
  if (phone || image !== undefined) return <SoldOutDim soldOut={soldOut}><CountTile name={name} note={note} count={count} max={most} onAdd={onAdd} onRemove={onRemove} addLabel={addLabel} removeLabel={removeLabel} {...(image !== undefined && { image })} {...(testID !== undefined && { testID })} /></SoldOutDim>;
  const some = count > 0;
  const full = count >= most;
  return (
    <View testID={testID} style={[styles.cell, styles.tile, some && styles.tileOn]}>
      <View style={styles.row}>
        <View style={styles.words}>
          <Text style={[styles.name, off && styles.off]}>{name}</Text>
          <Text style={[styles.note, off && styles.off]}>{note}</Text>
          {off && <SoldOutPill words={soldOut} />}
        </View>
        <View>
          {image !== undefined && (
            <View style={off && styles.off}>
              <Photo variant="row" image={image} />
            </View>
          )}
          {some && image !== undefined && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{String(count)}</Text>
            </View>
          )}
        </View>
      </View>
      <View style={styles.step}>
        <Touch onPress={onRemove} disabled={!some} accessibilityRole="button" accessibilityLabel={removeLabel} accessibilityState={{ disabled: !some }} style={[styles.sbtn, !some && styles.sbtnOff]}>
          <Text style={[styles.sbtnText, !some && styles.sbtnTextOff]}>−</Text>
        </Touch>
        <Text style={styles.q}>{String(count)}</Text>
        <Touch onPress={onAdd} disabled={full} accessibilityRole="button" accessibilityLabel={addLabel} accessibilityState={{ disabled: full }} style={[styles.sbtn, styles.sbtnAdd, full && styles.sbtnOff]}>
          <Text style={[styles.sbtnText, styles.sbtnAddText, full && styles.sbtnTextOff]}>+</Text>
        </Touch>
      </View>
    </View>
  );
}

/**
 * The bowl's sheet, over the dimmed page: the soup's picture and name with a
 * way out, the live bowl bar (`bar`) and what the scale needs (`notice`)
 * across its full width, the choices that go with the soup, and its two
 * ways on pinned at the foot.
 */
export function BowlSheet({ name, note, soldOut, image, closeLabel, onClose, bar, notice, children, footer, testID }: { readonly name: string; readonly note?: string; readonly soldOut?: string; readonly image?: string | null; readonly closeLabel: string; readonly onClose: () => void; readonly bar: ReactNode; readonly notice?: ReactNode; readonly children: ReactNode; readonly footer: ReactNode; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <View style={[styles.layer, phone && phoneStyles.layer]} testID={testID}>
      <View style={styles.dim} />
      <View style={styles.sheet} accessibilityRole="alert">
        <View style={[styles.sheetHead, phone && phoneStyles.sheetHead]}>
          <Photo variant="head" image={image} />
          <View style={styles.sheetWords}>
            <Text style={[styles.sheetName, phone && phoneStyles.sheetName]} accessibilityRole="header">
              {name}
            </Text>
            {note !== undefined && <Text style={[styles.sheetNote, phone && phoneStyles.sheetNote]}>{note}</Text>}
            {soldOut !== undefined && <SoldOutPill words={soldOut} />}
          </View>
          <Touch testID="bowl-close" onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <CloseIcon size={24} tint={colour.ink} />
          </Touch>
        </View>
        {bar}
        {notice}
        {/* A soup with nothing to choose (no spice level offered) shows no empty band above the foot. */}
        {children !== undefined && children !== null && children !== false && (
          <ScrollView style={styles.sheetScroll} contentContainerStyle={[styles.sheetBody, phone && phoneStyles.sheetBody]}>
            {children}
          </ScrollView>
        )}
        <View style={[styles.sheetFoot, phone && phoneStyles.sheetFoot]}>{footer}</View>
      </View>
    </View>
  );
}

/** The offer after the bowl: a title, picture cards two a row, and the way out under them. A tap on the dimmed page is the way out too. */
export function Offer({ title, noLabel, onNo, children, testID }: { readonly title: string; readonly noLabel: string; readonly onNo: () => void; readonly children: ReactNode; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <View style={[styles.layer, styles.layerCentre, phone && phoneStyles.layer]} testID={testID}>
      <Touch style={styles.dim} onPress={onNo} accessibilityRole="button" accessibilityLabel={noLabel} />
      <View style={[styles.offer, phone && phoneStyles.offer]} accessibilityRole="alert">
        <Text style={[styles.offerTitle, phone && phoneStyles.offerTitle]} accessibilityRole="header">
          {title}
        </Text>
        {children}
        <Touch testID="offer-no" onPress={onNo} accessibilityRole="button" style={({ pressed }) => [styles.no, phone && phoneStyles.no, pressed && styles.pressed]}>
          <Text style={[styles.noText, phone && phoneStyles.noText]}>{noLabel}</Text>
        </Touch>
      </View>
    </View>
  );
}

/** One thing offered: its picture over its name and price; a tap takes one. */
export function OfferCard({ name, price, image, onPress, testID }: { readonly name: string; readonly price: string; readonly image?: string | null; readonly onPress: () => void; readonly testID?: string }) {
  const phone = usePhone();
  return (
    <Touch testID={testID} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.cell, styles.card, pressed && styles.pressed]}>
      <Photo variant="card" image={image} />
      <View style={[styles.cardWords, phone && phoneStyles.cardWords]}>
        <Text style={[styles.offerName, phone && phoneStyles.offerName]}>{name}</Text>
        <Text style={[styles.offerPrice, phone && phoneStyles.offerPrice]}>{price}</Text>
      </View>
    </Touch>
  );
}

const styles = StyleSheet.create({
  welcome: { fontFamily: face.textBold, fontSize: size.welcome, lineHeight: size.welcome * 1.2, color: colour.ink, letterSpacing: -0.2 },
  cell: { flex: 1, minWidth: 0 },
  tile: { borderRadius: radius.tile, borderWidth: 2, borderColor: colour.line, backgroundColor: colour.surface, overflow: 'hidden' },
  tileOn: { borderColor: colour.ok, boxShadow: `0 0 0 1px ${colour.ok}` },
  pressed: { backgroundColor: colour.ground },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 128, paddingVertical: space.sm, paddingLeft: 14, paddingRight: 10 },
  words: { flex: 1, minWidth: 0, gap: 6 },
  name: { fontFamily: face.textSemi, fontSize: size.name, lineHeight: size.name * 1.2, color: colour.ink },
  note: { fontFamily: face.text, fontSize: size.note, lineHeight: size.note * 1.3, color: colour.muted },
  pickedLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.xxs },
  tick: { width: 22, height: 22, borderRadius: 11, backgroundColor: colour.ok, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.45 },
  soldOut: { alignSelf: 'flex-start', marginTop: space.xxs, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: colour.ink },
  soldOutText: { fontFamily: face.textBold, fontSize: size.picked, lineHeight: size.picked * 1.2, color: colour.surface },
  soldOutOver: { position: 'absolute', top: 10, left: 10 },
  pickedText: { flexShrink: 1, fontFamily: face.textSemi, fontSize: size.picked, lineHeight: size.picked * 1.2, color: colour.ok },
  badge: { position: 'absolute', top: -8, right: -6, minWidth: 34, height: 34, borderRadius: 17, backgroundColor: colour.ok, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderWidth: 2, borderColor: colour.surface },
  badgeText: { fontFamily: face.textBold, fontSize: 17, color: colour.surface },
  step: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingBottom: 10 },
  sbtn: { width: 60, height: 60, borderRadius: radius.step, borderWidth: 2, borderColor: colour.ink, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center' },
  sbtnAdd: { backgroundColor: colour.brand, borderColor: colour.brand },
  sbtnOff: { borderColor: colour.stepOffLine, backgroundColor: colour.surface },
  sbtnText: { fontFamily: face.textMedium, fontSize: size.step, lineHeight: size.step, color: colour.ink },
  sbtnAddText: { color: colour.onBrand },
  sbtnTextOff: { color: colour.stepOffInk },
  q: { minWidth: 40, textAlign: 'center', fontFamily: face.textSemi, fontSize: size.count, color: colour.ink, fontVariant: ['tabular-nums'] },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, padding: 28, justifyContent: 'center' },
  layerCentre: { alignItems: 'center' },
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colour.dimDeep },
  sheet: { maxHeight: '100%', backgroundColor: colour.surface, borderRadius: radius.card, overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.35)' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: 22, paddingHorizontal: space.l },
  sheetWords: { flex: 1, minWidth: 0, gap: space.xs },
  sheetName: { fontFamily: face.textBold, fontSize: size.sheetName, lineHeight: size.sheetName * 1.2, color: colour.ink },
  sheetNote: { fontFamily: face.text, fontSize: size.sheetNote, lineHeight: size.sheetNote * 1.3, color: colour.muted },
  close: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, borderColor: colour.line2, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  sheetScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  sheetBody: { paddingTop: 22, paddingHorizontal: space.l, paddingBottom: space.l, gap: 14 },
  sheetFoot: { paddingTop: 18, paddingHorizontal: space.l, paddingBottom: space.l, borderTopWidth: 1, borderTopColor: colour.line },
  offer: { alignSelf: 'stretch', maxHeight: '100%', backgroundColor: colour.surface, borderRadius: radius.card, padding: 30, gap: space.ml, boxShadow: '0 20px 60px rgba(0,0,0,0.35)' },
  offerTitle: { fontFamily: face.textBold, fontSize: size.offerTitle, lineHeight: size.offerTitle * 1.2, color: colour.ink, textAlign: 'center' },
  card: { borderRadius: radius.tile, borderWidth: 1, borderColor: colour.line2, backgroundColor: colour.surface, overflow: 'hidden' },
  cardWords: { gap: 6, paddingTop: 10, paddingHorizontal: space.m, paddingBottom: space.m },
  offerName: { fontFamily: face.textSemi, fontSize: size.offerName, lineHeight: size.offerName * 1.2, color: colour.ink },
  offerPrice: { fontFamily: face.text, fontSize: size.offerPrice, color: colour.muted },
  no: { minHeight: 88, borderRadius: radius.button, borderWidth: 1, borderColor: colour.line2, backgroundColor: colour.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  noText: { fontFamily: face.textSemi, fontSize: size.no, color: colour.ink, textAlign: 'center' },
});

const phoneStyles = StyleSheet.create({
  welcome: { fontSize: size.welcomePhone, lineHeight: size.welcomePhone * 1.2 },
  layer: { padding: space.sm },
  sheetHead: { gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.m },
  sheetName: { fontSize: size.sheetNamePhone, lineHeight: size.sheetNamePhone * 1.2 },
  sheetNote: { fontSize: size.sheetNotePhone, lineHeight: size.sheetNotePhone * 1.3 },
  sheetBody: { paddingTop: space.sm, paddingHorizontal: space.m, paddingBottom: space.m, gap: space.sm },
  sheetFoot: { paddingTop: space.sm, paddingHorizontal: space.m, paddingBottom: space.m },
  offer: { padding: space.m, gap: space.sm },
  offerTitle: { fontSize: size.offerTitlePhone, lineHeight: size.offerTitlePhone * 1.2 },
  cardWords: { gap: space.xxs, paddingTop: space.s, paddingHorizontal: space.s, paddingBottom: space.s },
  offerName: { fontSize: size.offerNamePhone, lineHeight: size.offerNamePhone * 1.2 },
  offerPrice: { fontSize: size.offerPricePhone },
  no: { minHeight: 56 },
  noText: { fontSize: size.noPhone },
});
