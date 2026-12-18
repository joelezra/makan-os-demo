import { Children, createContext, isValidElement, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type ScrollViewInstance, type TextProps } from 'react-native';
import { kdsLayout, type KdsLayout } from './kds-layout.ts';
import { Text as KitText } from './text.tsx';
import { Touch } from './touch.tsx';
import { kdsFace, kdsColour, kdsType, type KdsLook } from './tokens.ts';

/**
 * The kitchen display's parts (design 5, "Order columns", as the playable
 * prototype Joel approved on 18 Nov 2026 draws it): a screen composes them and
 * hands them words and numbers, never a colour or a size. Every part reads the
 * look (dark or light) from the KdsScreen around it.
 */
type Palette = (typeof kdsColour)[KdsLook];

const LookContext = createContext<Palette>(kdsColour.dark);

/** An item name as the board draws it: a hyphen never breaks a word across lines ("Stir-Fry" wraps at a space, whole). */
const whole = (name: string) => name.replace(/-/g, '\u2011');
const useLook = () => useContext(LookContext);

/** The KDS's text size: standard, or large for a kitchen read from further away or in glare; large draws every word a quarter bigger. */
export type KdsTextSize = 'standard' | 'large';
/** How the board fits its screen (kds-layout.ts): every size below multiplies by its scale. */
const FitContext = createContext<KdsLayout>(kdsLayout(0, 0, 'standard'));
/** A size in dp at the board's scale, whole: `n` is the size at 1x. */
const useDp = () => {
  const { scale } = useContext(FitContext);
  return (n: number) => Math.round(n * scale);
};
/** An outlined button's frame, never under 48 dp tall at the board's scale. */
const useOutline = () => {
  const dp = useDp();
  return [styles.outline, { minHeight: dp(48) }] as const;
};

/**
 * The board's fit to the screen it is on, measured from the board itself (the
 * demo panel beside it on a laptop takes its own width): the screen reads
 * `layout.across` to know how many orders to show, and hands `fit` to KdsScreen.
 */
export interface KdsFit {
  readonly layout: KdsLayout;
  readonly onLayout: (event: LayoutChangeEvent) => void;
}
export function useKdsFit(textSize: KdsTextSize): KdsFit {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((now) => (now.width === width && now.height === height ? now : { width, height }));
  }, []);
  return { layout: kdsLayout(size.width, size.height, textSize), onLayout };
}

/** The kit's Text at the screen's text size: font size and line height scale together, so lines never collide. */
function Text({ style, ...rest }: TextProps) {
  const { scale } = useContext(FitContext);
  if (scale === 1) return <KitText style={style} {...rest} />;
  const flat = StyleSheet.flatten(style) ?? {};
  return <KitText style={[flat, { ...(flat.fontSize !== undefined && { fontSize: flat.fontSize * scale }), ...(flat.lineHeight !== undefined && { lineHeight: flat.lineHeight * scale }) }]} {...rest} />;
}

/** A ticket's order type: a warm header for dine in, a dark one for takeaway. */
export type KdsDining = 'dine in' | 'takeaway';
/** How late a ticket is, said in words beside its timer: SLOW at the warn minutes, LATE at the overdue minutes. */
export type KdsLateness = 'on time' | 'slow' | 'late';
/** Where an item is: done, one of its team's Cook now items, waiting its turn, or not coming (the cook can't make it). */
export type KdsItemState = 'done' | 'cook now' | 'waiting' | 'not coming';

export function KdsScreen({ look, fit, children }: { readonly look: KdsLook; readonly fit: KdsFit; readonly children: ReactNode }) {
  const c = kdsColour[look];
  return (
    <FitContext.Provider value={fit.layout}>
    <LookContext.Provider value={c}>
      <View style={[styles.screen, { backgroundColor: c.ground }]} testID="kds-screen" onLayout={fit.onLayout}>
        {children}
      </View>
    </LookContext.Provider>
    </FitContext.Provider>
  );
}

/** The top bar: the brand block (left out on a board too narrow for it), the place and the screen's name (the name alone on a narrow board), the waiting count, the estimated wait, the clock and Served today. */
/** `wait`: the estimated wait, or none until there is one to show (the label is hidden, never a dash). */
export function KdsTopBar({ place, title, waiting, wait, clock, history, textSize, soldOut }: { readonly place: string; readonly title: string; readonly waiting: string; readonly wait?: { readonly label: string; readonly value: string }; readonly clock: string; readonly history?: { readonly label: string; readonly onPress: () => void }; readonly textSize?: { readonly label: string; readonly onPress: () => void }; readonly soldOut?: { readonly label: string; readonly onPress: () => void } }) {
  const c = useLook();
  const dp = useDp();
  const fit = useContext(FitContext);
  const bar = dp(fit.compact ? 52 : 60);
  return (
    <View style={[styles.topBar, { backgroundColor: c.bar, height: bar, gap: dp(18), paddingRight: dp(12), paddingLeft: fit.brand ? 0 : dp(16) }]}>
      {fit.brand && (
        <View style={[styles.brand, { backgroundColor: c.brand, height: bar, paddingHorizontal: dp(20) }]}>
          <Text style={[styles.brandText, { color: c.onBrand }]}>KAMPONG MALA</Text>
        </View>
      )}
      <Text numberOfLines={1} style={[styles.barTitle, { color: c.barInk }]} testID="kds-title">{fit.place ? `${place} · ${title}` : title}</Text>
      <View style={styles.grow} />
      <Text numberOfLines={1} style={[styles.bar, styles.keep, { color: c.barInk }]} testID="kds-waiting">{waiting}</Text>
      {wait !== undefined && (
        <Text numberOfLines={1} style={[styles.bar, styles.keep, { color: c.barMuted }]}>
          {wait.label} <Text style={[styles.barMono, { color: c.barInk }]} testID="kds-wait">{wait.value}</Text>
        </Text>
      )}
      <Text numberOfLines={1} style={[styles.clock, styles.keep, { color: c.barInk }]} testID="kds-clock">{clock}</Text>
      {textSize !== undefined && (
        <Touch accessibilityRole="button" onPress={textSize.onPress} testID="kds-text-size" style={[styles.barButton, { borderColor: c.barMuted, height: Math.max(48, dp(44)), paddingHorizontal: dp(14) }]}>
          <Text style={[styles.barButtonText, { color: c.barInk }]}>{textSize.label}</Text>
        </Touch>
      )}
      {soldOut !== undefined && (
        <Touch accessibilityRole="button" onPress={soldOut.onPress} testID="kds-sold-out" style={[styles.barButton, { borderColor: c.barMuted, height: Math.max(48, dp(44)), paddingHorizontal: dp(14) }]}>
          <Text style={[styles.barButtonText, { color: c.barInk }]}>{soldOut.label}</Text>
        </Touch>
      )}
      {history !== undefined && (
        <Touch accessibilityRole="button" onPress={history.onPress} testID="kds-history" style={[styles.barButton, { borderColor: c.barMuted, height: Math.max(48, dp(44)), paddingHorizontal: dp(14) }]}>
          <Text style={[styles.barButtonText, { color: c.barInk }]}>{history.label}</Text>
        </Touch>
      )}
    </View>
  );
}

/** One choice of a filter row: the order-type tabs carry a live count, the view chips none. */
export interface KdsChoice {
  readonly key: string;
  readonly label: string;
  readonly count?: number;
  readonly chosen: boolean;
}

/** The filter row: order-type tabs with live counts on the left, the view (whole order or one team) on the right. */
export function KdsFilters({ tabs, onTab, viewLabel, views, onView }: { readonly tabs: readonly KdsChoice[]; readonly onTab: (key: string) => void; readonly viewLabel: string; readonly views: readonly KdsChoice[]; readonly onView: (key: string) => void }) {
  const c = useLook();
  const dp = useDp();
  return (
    <View style={[styles.filters, { backgroundColor: c.surface, borderBottomColor: c.line, height: Math.max(48, dp(44)) + dp(useContext(FitContext).compact ? 8 : 16), gap: dp(8), paddingHorizontal: dp(12) }]}>
      {tabs.map((tab) => (
        <Chip key={tab.key} choice={tab} testID={`tab-${tab.key}`} onPress={() => { onTab(tab.key); }} />
      ))}
      <View style={styles.grow} />
      <Text style={[styles.filterLabel, { color: c.muted }]}>{viewLabel}</Text>
      {views.map((view) => (
        <Chip key={view.key} choice={view} testID={`view-${view.key}`} onPress={() => { onView(view.key); }} />
      ))}
    </View>
  );
}

function Chip({ choice, onPress, testID }: { readonly choice: KdsChoice; readonly onPress: () => void; readonly testID: string }) {
  const c = useLook();
  const on = choice.chosen;
  const dp = useDp();
  return (
    <Touch accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress} testID={testID} style={[styles.chip, { height: Math.max(48, dp(44)), minWidth: 48, paddingHorizontal: dp(14) }, on ? { backgroundColor: c.ink, borderColor: c.ink, borderWidth: 2 } : { backgroundColor: c.surface, borderColor: c.line, borderWidth: 1 }]}>
      <Text style={[styles.chipText, { color: on ? c.ground : c.ink }]}>{choice.label}</Text>
      {choice.count !== undefined && (
        <View style={[styles.count, { backgroundColor: on ? c.ground : c.sunk }]}>
          <Text style={[styles.countText, { color: c.ink }]}>{String(choice.count)}</Text>
        </View>
      )}
    </Touch>
  );
}

/** A full-width band under the filters: the kitchen under pressure (amber), critical (red), or the kiosks out of reach (ink). */
export function KdsBand({ tone, text }: { readonly tone: 'warn' | 'critical' | 'ink'; readonly text: string }) {
  const c = useLook();
  const look = tone === 'warn' ? { backgroundColor: c.warn, color: c.warnInk } : tone === 'critical' ? { backgroundColor: c.crit, color: c.critInk } : { backgroundColor: c.ink, color: c.ground };
  return (
    <View style={[styles.band, { backgroundColor: look.backgroundColor }]} accessibilityRole="alert" testID={`band-${tone}`}>
      <Text style={[styles.bandText, { color: look.color }]}>{text}</Text>
    </View>
  );
}

/** The order columns: up to five orders left to right in queue order. */
/** `across`: how many columns share the board's width (five at standard text, four at large), each that share wide however many orders there are. */
export function KdsColumns({ across, children }: { readonly across: number; readonly children: ReactNode }) {
  return (
    <AcrossContext.Provider value={across}>
      <View style={styles.columns}>{children}</View>
    </AcrossContext.Provider>
  );
}
const AcrossContext = createContext(5);

/** One order's column: its header (buzzer biggest, type, placed time, timer in words), its notes, Start and Mark all done, then its items. */
export function KdsOrderColumn(props: {
  readonly testID: string;
  readonly buzzerLabel: string;
  readonly buzzer: string;
  readonly dining: KdsDining;
  readonly diningLabel: string;
  readonly placed: string;
  readonly timer: { readonly text: string; readonly lateness: KdsLateness };
  readonly priority?: string;
  readonly notes: readonly string[];
  readonly start?: { readonly label: string; readonly onPress: () => void };
  /** Mark all done, or Serve on the pass once every item is done (`serve`: drawn green, the one thing left to do). */
  readonly allDone: { readonly label: string; readonly onPress: () => void; readonly serve?: boolean };
  /** Can't make it, at the column's foot: rare, so below the items, away from Done. */
  readonly cantMake?: { readonly label: string; readonly onPress: () => void };
  /** The cue at the column's foot while items sit below its fold ("More below"). */
  readonly moreBelow: string;
  readonly children: ReactNode;
}) {
  const c = useLook();
  const go = props.dining === 'takeaway';
  const across = useContext(AcrossContext);
  // The items clip at a whole item: past the fold, the list ends at the last item that fits above the More below strip, never through one.
  const [area, setArea] = useState(0);
  const [bottoms, setBottoms] = useState<readonly number[]>([]);
  const [at, setAt] = useState(0);
  const items = Children.toArray(props.children);
  const dp = useDp();
  const outline = useOutline();
  const compact = useContext(FitContext).compact;
  const fold = foldAt(area, bottoms.slice(0, items.length), dp(FOLD));
  const fit = fold?.height;
  const hidden = fold !== undefined && at + fold.height < fold.total - 4;
  return (
    <View style={[styles.column, { width: `${String(100 / across)}%`, backgroundColor: go ? c.colGo : c.col, borderRightColor: c.line }]} testID={props.testID}>
      <TicketHead testID={props.testID} buzzerLabel={props.buzzerLabel} buzzer={props.buzzer} dining={props.dining} diningLabel={props.diningLabel} lines={compact ? [] : [{ text: props.placed }]}>
        <Timer {...props.timer} testID={`${props.testID}-timer`} />
      </TicketHead>
      {props.priority !== undefined && (
        <View style={[styles.note, { backgroundColor: c.prio, borderColor: c.prio }]}>
          <Text style={[styles.noteText, { color: c.prioInk }]}>{props.priority}</Text>
        </View>
      )}
      {props.notes.map((note) => (
        <View key={note} style={[styles.note, { borderColor: c.ink }]}>
          <Text style={[styles.noteText, { color: c.ink }]}>{note}</Text>
        </View>
      ))}
      <View style={styles.actions}>
        {props.start !== undefined && <OutlineButton label={props.start.label} onPress={props.start.onPress} testID={`${props.testID}-start`} />}
        {props.allDone.serve === true ? (
          <Touch accessibilityRole="button" onPress={props.allDone.onPress} testID={`${props.testID}-all`} style={[...outline, styles.grow, { borderColor: c.green, backgroundColor: c.green }]}>
            <Text style={[styles.outlineText, { color: c.greenInk }]}>{props.allDone.label}</Text>
          </Touch>
        ) : (
          <OutlineButton label={props.allDone.label} onPress={props.allDone.onPress} testID={`${props.testID}-all`} grow filled />
        )}
      </View>
      <View style={styles.items} onLayout={(event) => { setArea(event.nativeEvent.layout.height); }}>
        <ScrollView
          style={fit === undefined ? styles.items : { height: fit, flexGrow: 0 }}
          contentContainerStyle={styles.itemsInner}
          scrollEventThrottle={50}
          onScroll={(event) => { setAt(event.nativeEvent.contentOffset.y); }}
        >
          {items.map((item, index) => (
            <View
              key={isValidElement(item) && item.key !== null ? item.key : index}
              onLayout={(event) => {
                const { y, height } = event.nativeEvent.layout;
                setBottoms((now) => {
                  const next = [...now];
                  next[index] = y + height;
                  return next;
                });
              }}
            >
              {item}
            </View>
          ))}
        </ScrollView>
        {hidden && (
          <View style={[styles.fold, { backgroundColor: c.ink, height: dp(32) }]} pointerEvents="none" testID={`${props.testID}-more`}>
            <Text style={[styles.foldText, { color: c.ground }]}>{props.moreBelow}</Text>
          </View>
        )}
      </View>
      {props.cantMake !== undefined && <QuietButton label={props.cantMake.label} onPress={props.cantMake.onPress} testID={`${props.testID}-cant`} />}
    </View>
  );
}

/** A live action second to Done: outlined in ink, transparent, a size down from the Done and Mark all done buttons. */
function QuietButton({ label, onPress, testID }: { readonly label: string; readonly onPress: () => void; readonly testID: string }) {
  const c = useLook();
  const dp = useDp();
  return (
    <Touch accessibilityRole="button" onPress={onPress} testID={testID} style={[styles.quiet, { borderColor: c.ink, height: Math.max(48, dp(44)) }]}>
      <Text style={[styles.quietText, { color: c.ink }]}>{label}</Text>
    </Touch>
  );
}

/** The More below strip's height with the gap above it: the items stop this far above the area's foot. */
const FOLD = 40;

/**
 * Where an order column's item list stops: undefined while every item fits
 * the area whole (no strip); otherwise the list ends at the bottom of the
 * last item that fits whole above the More below strip, never through one.
 * `bottoms`: each item's bottom edge from the top of the list.
 */
export function foldAt(area: number, bottoms: readonly number[], fold = FOLD): { readonly height: number; readonly total: number } | undefined {
  const total = Math.max(0, ...bottoms);
  if (area <= 0 || total <= area + 1) return undefined;
  const whole = Math.max(0, ...bottoms.filter((bottom) => bottom <= area - fold));
  return { height: whole > 0 ? whole : area - fold, total };
}

function Timer({ text, lateness, testID }: { readonly text: string; readonly lateness: KdsLateness; readonly testID: string }) {
  const c = useLook();
  const fill = lateness === 'late' ? { backgroundColor: c.ink, color: c.ground } : lateness === 'slow' ? { backgroundColor: c.warn, color: c.warnInk } : { backgroundColor: c.surface, color: c.ink };
  return (
    <View style={[styles.timer, { backgroundColor: fill.backgroundColor }]}>
      <Text style={[styles.timerText, { color: fill.color }]} testID={testID}>{text}</Text>
    </View>
  );
}

function OutlineButton({ label, accessibilityLabel, onPress, testID, grow, filled }: { readonly label: string; readonly accessibilityLabel?: string; readonly onPress: () => void; readonly testID: string; readonly grow?: boolean; readonly filled?: boolean }) {
  const c = useLook();
  const dp = useDp();
  const outline = useOutline();
  return (
    <Touch accessibilityRole="button" {...(accessibilityLabel !== undefined && { accessibilityLabel })} onPress={onPress} testID={testID} style={[...outline, { borderColor: c.ink, backgroundColor: filled === true ? c.surface : 'transparent', paddingHorizontal: dp(12) }, grow === true && styles.grow]}>
      <Text style={[styles.outlineText, { color: c.ink }]}>{label}</Text>
    </Touch>
  );
}

/** How thick an item's border is while it asks for its second tap. */
const ASKING_BORDER = 4;

/** One bowl or drink on an order column: its state word, its weight, its clip (or count), its name and what goes in it. The whole card is its Done. `asking`: its first tap is in, so the card is outlined in ink and its word inverted until the second tap or the reset. */
export function KdsItem({ testID, state, word, tag, name, weight, mods, onPress, accessibilityLabel, asking }: { readonly testID: string; readonly state: KdsItemState; readonly word: string; readonly tag: string; readonly name: string; readonly weight: string; readonly mods: string; readonly onPress?: () => void; readonly accessibilityLabel: string; readonly asking?: boolean }) {
  const c = useLook();
  const look = state === 'done' || state === 'not coming' ? { backgroundColor: 'transparent', borderColor: c.line, borderWidth: 2, borderStyle: 'dashed' as const, opacity: 0.55 } : state === 'cook now' ? { backgroundColor: c.surface, borderColor: c.green, borderWidth: 3 } : { backgroundColor: c.surface, borderColor: c.line, borderWidth: 1 };
  // Asking draws a thicker border in ink; the padding gives back the difference, so nothing on the card moves.
  const card = asking === true ? { ...look, backgroundColor: c.surface, borderColor: c.ink, borderStyle: 'solid' as const, opacity: 1, borderWidth: ASKING_BORDER, paddingHorizontal: 10 - (ASKING_BORDER - look.borderWidth), paddingVertical: 8 - (ASKING_BORDER - look.borderWidth) } : look;
  return (
    <Touch accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: onPress === undefined }} {...(onPress !== undefined && { onPress })} testID={testID} style={[styles.item, card]}>
      <View style={styles.itemTop}>
        <Word state={state} word={word} asking={asking === true} />
        <Text style={[styles.weight, { color: c.muted }]}>{weight}</Text>
      </View>
      <View style={styles.itemMain}>
        <Text style={[styles.tag, { color: c.ink }]}>{tag}</Text>
        <Text style={[styles.itemName, { color: c.ink }, state === 'not coming' && styles.struck]}>{whole(name)}</Text>
      </View>
      {mods !== '' && <Text style={[styles.mods, { color: c.muted }]}>{mods}</Text>}
    </Touch>
  );
}

function Word({ state, word, asking = false }: { readonly state: KdsItemState; readonly word: string; readonly asking?: boolean }) {
  const c = useLook();
  const look = asking ? { borderColor: c.ink, borderWidth: 0, color: c.ground, backgroundColor: c.ink } : state === 'done' ? { borderColor: c.muted, borderWidth: 2, color: c.muted, backgroundColor: 'transparent' } : state === 'not coming' ? { borderColor: c.crit, borderWidth: 0, color: c.critInk, backgroundColor: c.crit } : state === 'cook now' ? { borderColor: c.green, borderWidth: 0, color: c.greenInk, backgroundColor: c.green } : { borderColor: c.ink, borderWidth: 2, color: c.ink, backgroundColor: 'transparent' };
  return (
    <View style={[styles.word, { borderColor: look.borderColor, borderWidth: look.borderWidth, backgroundColor: look.backgroundColor }]}>
      <Text style={[styles.wordText, { color: look.color }]}>{word}</Text>
    </View>
  );
}

/** Nothing on the board: one plain line and what happens next. */
export function KdsEmpty({ title, note }: { readonly title: string; readonly note: string }) {
  const c = useLook();
  return (
    <View style={styles.empty} testID="kds-empty">
      <Text style={[styles.emptyTitle, { color: c.ink }]}>{title}</Text>
      <Text style={[styles.emptyNote, { color: c.muted }]}>{note}</Text>
    </View>
  );
}

/**
 * A team's screen: its items as cards in its own queue order, beside the
 * all-day count. The cards run to the foot of their area, the next row showing
 * in part, and scroll; while more wait out of sight, a tappable More below
 * (`moreBelow`) sits over the foot.
 */
export function KdsTeamView({ children, allDay, moreBelow }: { readonly children: ReactNode; readonly allDay: ReactNode; readonly moreBelow: string }) {
  const c = useLook();
  const { team } = useContext(FitContext);
  const dp = useDp();
  // The cards run to the foot of their area, the next row showing in part (what is coming), and scroll; while more wait below,
  // More below sits over the foot, and a tap on it scrolls down most of a screen. It takes the tap, so a half-shown card's Done
  // under it is never pressed by mistake.
  const list = useRef<ScrollViewInstance>(null);
  const [area, setArea] = useState(0);
  const [content, setContent] = useState(0);
  const [at, setAt] = useState(0);
  const hidden = area > 0 && at + area < content - 4;
  return (
    <View style={styles.team}>
      <View style={styles.grow} testID="kds-team-area" onLayout={(event) => { setArea(event.nativeEvent.layout.height); }}>
        <ScrollView
          ref={list}
          testID="kds-team"
          style={styles.grow}
          contentContainerStyle={[styles.cards, { padding: team.pad, gap: team.gap, paddingBottom: team.pad + dp(FOLD) }]}
          scrollEventThrottle={50}
          onScroll={(event) => { setAt(event.nativeEvent.contentOffset.y); }}
          onContentSizeChange={(_, height) => { setContent(height); }}
        >
          {Children.toArray(children).map((card, index) => (
            <View key={isValidElement(card) && card.key !== null ? card.key : index} style={styles.cardSlot}>
              {card}
            </View>
          ))}
        </ScrollView>
        {hidden && (
          <Touch accessibilityRole="button" onPress={() => { list.current?.scrollTo({ y: at + area * 0.8, animated: true }); }} testID="kds-team-more" style={[styles.teamMore, { backgroundColor: c.ink, height: Math.max(48, dp(40)), left: team.pad, right: team.pad, bottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }]}>
            <Text style={[styles.foldText, { color: c.ground }]}>{moreBelow}</Text>
          </Touch>
        )}
      </View>
      <View style={[styles.allDay, { backgroundColor: c.surface, borderLeftColor: c.line, width: team.allDay }]}>{allDay}</View>
    </View>
  );
}

/** One item on a team's screen: Cook now or its place, the buzzer and clip, its name, its time against the estimate, and Done. */
export function KdsTeamCard(props: {
  readonly testID: string;
  readonly cookNow: boolean;
  readonly word: string;
  readonly dining: KdsDining;
  readonly diningLabel: string;
  readonly buzzer: string;
  readonly clip: string;
  readonly weight: string;
  readonly name: string;
  readonly mods: string;
  readonly priority?: string;
  /** How far through its estimate, 0 to 1; over 1 once it runs past it. */
  readonly progress: number;
  readonly time: string;
  readonly done: { readonly label: string; readonly onPress: () => void };
  readonly cantMake?: { readonly label: string; readonly onPress: () => void };
}) {
  const c = useLook();
  const { team, compact } = useContext(FitContext);
  const dp = useDp();
  const over = props.progress > 1;
  const go = props.dining === 'takeaway';
  return (
    <View style={[styles.card, props.cookNow ? { borderColor: c.green, borderWidth: 3 } : { borderColor: c.line, borderWidth: 1 }, { backgroundColor: c.surface, width: Math.floor(team.cardWidth) }, compact && styles.cardCompact]} testID={props.testID}>
      <View style={styles.itemTop}>
        <Word state={props.cookNow ? 'cook now' : 'waiting'} word={props.word} />
        <View style={[styles.cardType, { backgroundColor: go ? c.go : c.dine }]}>
          <Text style={[styles.cardTypeText, { color: go ? c.goInk : c.dineInk }]}>{props.diningLabel}</Text>
        </View>
      </View>
      <View style={styles.cardNumbers}>
        <Text style={[styles.cardBuzzer, { color: c.ink }]}>{props.buzzer}</Text>
        <Text style={[styles.cardClip, { color: c.muted }]}>{props.clip}</Text>
        <View style={styles.grow} />
        <Text style={[styles.weight, { color: c.muted }]}>{props.weight}</Text>
      </View>
      {props.priority !== undefined && (
        <View style={[styles.cardPrio, { backgroundColor: c.prio }]}>
          <Text style={[styles.wordText, { color: c.prioInk }]}>{props.priority}</Text>
        </View>
      )}
      <Text style={[styles.itemName, { color: c.ink }]}>{whole(props.name)}</Text>
      <Text style={[styles.mods, styles.cardMods, { color: c.muted }]}>{props.mods}</Text>
      <View style={styles.progressRow}>
        <View style={[styles.track, { backgroundColor: c.sunk }]}>
          <View style={[styles.fill, { width: `${String(Math.round(Math.min(1, props.progress) * 100))}%`, backgroundColor: over ? c.ink : c.green }]} />
        </View>
        <View style={[styles.cardTime, over && { backgroundColor: c.ink }]}>
          <Text style={[styles.cardTimeText, { color: over ? c.ground : c.ink }]}>{props.time}</Text>
        </View>
      </View>
      <Touch accessibilityRole="button" onPress={props.done.onPress} testID={`${props.testID}-done`} style={[styles.done, { height: Math.max(48, dp(compact ? 48 : 52)) }, props.cookNow ? { backgroundColor: c.green } : { borderColor: c.ink, borderWidth: 2 }]}>
        <Text style={[styles.doneText, { color: props.cookNow ? c.greenInk : c.ink }]}>{props.done.label}</Text>
      </Touch>
      {props.cantMake !== undefined && <QuietButton label={props.cantMake.label} onPress={props.cantMake.onPress} testID={`${props.testID}-cant`} />}
    </View>
  );
}

/** The all-day count beside a team's cards: what is left to make across open orders, for batching. */
export function KdsAllDay({ title, note, rows }: { readonly title: string; readonly note: string; readonly rows: readonly { readonly key: string; readonly count: number; readonly name: string; readonly role: string }[] }) {
  const c = useLook();
  return (
    <ScrollView contentContainerStyle={styles.allDayInner} testID="all-day">
      <Text style={[styles.allDayTitle, { color: c.ink }]}>{title}</Text>
      <Text style={[styles.allDayNote, { color: c.muted }]}>{note}</Text>
      {rows.map((row) => (
        <View key={row.key} style={[styles.allDayRow, { borderBottomColor: c.line }]} testID={`all-day-${row.key}`}>
          <Text style={[styles.allDayCount, { color: c.ink }]}>{String(row.count)}</Text>
          <View style={styles.grow}>
            <Text style={[styles.allDayName, { color: c.ink }]}>{whole(row.name)}</Text>
            <Text style={[styles.allDayRole, { color: c.muted }]}>{row.role}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

/** The bottom strip: Ready numbers to buzz (a tap recalls), orders waiting behind the columns shown (kdsLayout's `across`), and the one problem strip or its all-clear. */
export function KdsFooter({ readyLabel, readyNone, ready, more, problems, clear }: { readonly readyLabel: string; readonly readyNone: string; readonly ready: readonly { readonly key: string; readonly label: string; readonly accessibilityLabel: string; readonly onPress: () => void }[]; readonly more?: string; readonly problems: readonly string[]; readonly clear: string }) {
  const c = useLook();
  const dp = useDp();
  return (
    <View style={[styles.footer, { backgroundColor: c.surface, borderTopColor: c.line, height: dp(useContext(FitContext).compact ? 64 : 76), gap: dp(10), paddingHorizontal: dp(16) }]}>
      {ready.length === 0 ? <Text style={[styles.clear, { color: c.muted }]} testID="ready-none">{readyNone}</Text> : <Text style={[styles.readyLabel, { color: c.ink }]}>{readyLabel}</Text>}
      {ready.map((number) => (
        <Touch key={number.key} accessibilityRole="button" accessibilityLabel={number.accessibilityLabel} onPress={number.onPress} testID={`ready-${number.label}`} style={[styles.ready, { borderColor: c.green, height: dp(52), minWidth: dp(64) }]}>
          <Text style={[styles.readyText, { color: c.ink }]}>{number.label}</Text>
        </Touch>
      ))}
      <View style={styles.grow} />
      {more !== undefined && (
        <View style={[styles.pill, { borderColor: c.ink, borderWidth: 2, height: dp(44) }]} testID="more">
          <Text style={[styles.pillText, { color: c.ink }]}>{more}</Text>
        </View>
      )}
      {problems.map((problem) => (
        <View key={problem} style={[styles.pill, { backgroundColor: c.warn, height: dp(44) }]} testID="problem">
          <Text style={[styles.pillText, { color: c.warnInk }]}>{problem}</Text>
        </View>
      ))}
      {problems.length === 0 && <Text style={[styles.clear, { color: c.muted }]} testID="no-problems">{clear}</Text>}
    </View>
  );
}

/** Served today: a panel over the whole board, each served order as its ticket, greyed, with Recall; as many across as the board shows, the rest a swipe away. */
export function KdsHistory({ title, closeLabel, onClose, empty, children }: { readonly title: string; readonly closeLabel: string; readonly onClose: () => void; readonly empty: string; readonly children: ReactNode }) {
  const c = useLook();
  const across = useContext(FitContext).across;
  const [width, setWidth] = useState(0);
  const tickets = Children.toArray(children);
  return (
    <View style={[styles.scrim, styles.history, { backgroundColor: c.ground }]} testID="history">
      <View style={[styles.sheetHead, styles.historyHead]}>
        <Text style={[styles.sheetTitle, { color: c.ink }]}>{title}</Text>
        <OutlineButton label={closeLabel} onPress={onClose} testID="history-close" />
      </View>
      <View style={styles.grow} onLayout={(event) => { setWidth(event.nativeEvent.layout.width); }}>
        {tickets.length === 0 ? (
          <Text style={[styles.emptyNote, styles.historyEmpty, { color: c.muted }]}>{empty}</Text>
        ) : (
          <ScrollView horizontal contentContainerStyle={styles.historyRow}>
            <ServedWidth.Provider value={width / across}>{tickets}</ServedWidth.Provider>
          </ScrollView>
        )}
      </View>
    </View>
  );
}
const ServedWidth = createContext(0);

/** A ticket's header, on the board and in Served today: the buzzer biggest, the order type, then `lines` and `children` (the board's timer) under it; `faded` for a served order. */
function TicketHead(props: { readonly testID: string; readonly buzzerLabel: string; readonly buzzer: string; readonly dining: KdsDining; readonly diningLabel: string; readonly lines: readonly { readonly text: string; readonly testID?: string }[]; readonly faded?: boolean; readonly children?: ReactNode }) {
  const c = useLook();
  const dp = useDp();
  const compact = useContext(FitContext).compact;
  const go = props.dining === 'takeaway';
  const ink = go ? c.goInk : c.dineInk;
  return (
    <View style={[styles.head, { backgroundColor: go ? c.go : c.dine, minHeight: dp(compact ? 60 : 88) }, compact && { paddingVertical: dp(4) }, props.faded === true && styles.servedHead]}>
      <View>
        <Text style={[styles.buzzerLabel, { color: ink }]}>{props.buzzerLabel}</Text>
        <Text style={[styles.buzzer, compact && styles.buzzerCompact, { color: ink }]} testID={`${props.testID}-buzzer`}>{props.buzzer}</Text>
      </View>
      <View style={styles.grow} />
      <View style={styles.headRight}>
        <Text style={[styles.type, { color: ink }]}>{props.diningLabel}</Text>
        {props.lines.map((line) => (
          <Text key={line.text} style={[styles.placed, { color: ink }]} {...(line.testID !== undefined && { testID: line.testID })}>{line.text}</Text>
        ))}
        {props.children}
      </View>
    </View>
  );
}

/** One served order in Served today: its ticket as the board drew it, greyed (buzzer, type, order number, served time, every item done), and Recall at its foot. */
export function KdsServedTicket(props: {
  readonly testID: string;
  readonly buzzerLabel: string;
  readonly buzzer: string;
  readonly dining: KdsDining;
  readonly diningLabel: string;
  readonly order: string;
  readonly served: string;
  readonly recall: { readonly label: string; readonly accessibilityLabel: string; readonly onPress: () => void };
  readonly children: ReactNode;
}) {
  const c = useLook();
  const go = props.dining === 'takeaway';
  const width = useContext(ServedWidth);
  return (
    <View style={[styles.column, { width, backgroundColor: go ? c.colGo : c.col, borderRightColor: c.line }]} testID={props.testID}>
      <TicketHead testID={props.testID} buzzerLabel={props.buzzerLabel} buzzer={props.buzzer} dining={props.dining} diningLabel={props.diningLabel} lines={[{ text: props.order }, { text: props.served, testID: `${props.testID}-served` }]} faded />
      <ScrollView style={styles.items} contentContainerStyle={styles.itemsInner}>
        {props.children}
      </ScrollView>
      <OutlineButton label={props.recall.label} accessibilityLabel={props.recall.accessibilityLabel} onPress={props.recall.onPress} testID={`${props.testID}-recall`} filled />
    </View>
  );
}

/**
 * Can't make it: a side sheet over the board. The cook picks the item (none to
 * pick when it opened from one item) and then the reason; a tap on a reason
 * is the answer. Reasons stay off until an item is picked.
 */
export function KdsCantMake({ title, note, items, onItem, reasons, onReason, closeLabel, onClose }: { readonly title: string; readonly note: string; readonly items: readonly KdsChoice[]; readonly onItem: (key: string) => void; readonly reasons: readonly { readonly key: string; readonly label: string }[]; readonly onReason: (key: string) => void; readonly closeLabel: string; readonly onClose: () => void }) {
  const c = useLook();
  const ready = items.some((item) => item.chosen);
  const sheet = useSheetWidth();
  const dp = useDp();
  const outline = useOutline();
  return (
    <View style={styles.scrim} testID="cant-make">
      <View style={[styles.sheet, { backgroundColor: c.surface, width: sheet }]}>
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: c.ink }]}>{title}</Text>
          <OutlineButton label={closeLabel} onPress={onClose} testID="cant-make-close" />
        </View>
        <ScrollView contentContainerStyle={styles.sheetRows}>
          {items.length > 1 && items.map((item) => (
            <Touch key={item.key} accessibilityRole="radio" accessibilityState={{ selected: item.chosen }} onPress={() => { onItem(item.key); }} testID={`cant-item-${item.key}`} style={[styles.pick, { minHeight: dp(52) }, item.chosen ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line }]}>
              <Text style={[styles.allDayName, { color: item.chosen ? c.ground : c.ink }]}>{whole(item.label)}</Text>
            </Touch>
          ))}
          {items.length === 1 && <Text style={[styles.sheetItem, { color: c.ink }]}>{whole(items[0]?.label ?? '')}</Text>}
          <Text style={[styles.sheetNote, { color: c.muted }]}>{note}</Text>
          {reasons.map((reason) => (
            <Touch key={reason.key} accessibilityRole="button" accessibilityState={{ disabled: !ready }} {...(ready && { onPress: () => { onReason(reason.key); } })} testID={`cant-reason-${reason.key.replace(/ /g, '-')}`} style={[...outline, { borderColor: c.crit, opacity: ready ? 1 : 0.4 }]}>
              <Text style={[styles.outlineText, { color: c.ink }]}>{reason.label}</Text>
            </Touch>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

/**
 * Sold out: a side sheet over the board listing the outlet's items. A tap
 * marks one sold out, or available again; `chosen` is sold out now, and a
 * busy item waits on its answer. `failure` says why the last tap did nothing.
 */
export function KdsSoldOut({ title, note, items, onItem, failure, closeLabel, onClose }: { readonly title: string; readonly note: string; readonly items: readonly (KdsChoice & { readonly state: string; readonly busy: boolean })[]; readonly onItem: (key: string) => void; readonly failure?: string | undefined; readonly closeLabel: string; readonly onClose: () => void }) {
  const c = useLook();
  const sheet = useSheetWidth();
  const dp = useDp();
  return (
    <View style={styles.scrim} testID="sold-out">
      <View style={[styles.sheet, { backgroundColor: c.surface, width: sheet }]}>
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: c.ink }]}>{title}</Text>
          <OutlineButton label={closeLabel} onPress={onClose} testID="sold-out-close" />
        </View>
        <ScrollView contentContainerStyle={styles.sheetRows}>
          <Text style={[styles.sheetNote, { color: c.muted }]}>{note}</Text>
          {failure !== undefined && <Text style={[styles.sheetNote, { color: c.crit }]} testID="sold-out-failure">{failure}</Text>}
          {items.map((item) => (
            <Touch key={item.key} accessibilityRole="switch" accessibilityLabel={`${item.label}: ${item.state}`} accessibilityState={{ checked: item.chosen, busy: item.busy }} {...(!item.busy && { onPress: () => { onItem(item.key); } })} testID={`sold-out-item-${item.key}`} style={[styles.pick, styles.soldOutRow, { minHeight: dp(52), opacity: item.busy ? 0.5 : 1 }, item.chosen ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line }]}>
              <Text style={[styles.allDayName, styles.grow, { color: item.chosen ? c.ground : c.ink }]}>{whole(item.label)}</Text>
              <Text style={[styles.sheetNote, { color: item.chosen ? c.ground : c.muted }]}>{item.state}</Text>
            </Touch>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

/** A side sheet's width: 440 at 1x, never more than 90% of the board. */
function useSheetWidth() {
  const dp = useDp();
  const { team } = useContext(FitContext);
  return Math.min(dp(440), Math.round((team.cardRow + team.allDay + 2 * team.pad) * 0.9));
}

const mono = { fontFamily: kdsFace.monoBold, fontVariant: ['tabular-nums' as const] };

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, overflow: 'hidden' },
  grow: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  topBar: { flexShrink: 0, flexDirection: 'row', alignItems: 'center' },
  brand: { justifyContent: 'center' },
  brandText: { fontFamily: kdsFace.textBold, fontSize: kdsType.brand, letterSpacing: 0.7 },
  barTitle: { fontFamily: kdsFace.textSemi, fontSize: kdsType.title, flexShrink: 1, minWidth: 0 },
  keep: { flexShrink: 0 },
  bar: { fontFamily: kdsFace.text, fontSize: kdsType.bar },
  barMono: { ...mono, fontSize: kdsType.bar },
  clock: { fontFamily: kdsFace.monoSemi, fontVariant: ['tabular-nums'], fontSize: kdsType.clock },
  barButton: { minWidth: 48, borderRadius: 8, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  barButtonText: { fontFamily: kdsFace.textSemi, fontSize: 15 },
  filters: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  filterLabel: { fontFamily: kdsFace.textSemi, fontSize: 14 },
  chip: { borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  chipText: { fontFamily: kdsFace.textBold, fontSize: kdsType.chip },
  count: { paddingHorizontal: 8, paddingVertical: 1, borderRadius: 999 },
  countText: { ...mono, fontSize: 15 },
  band: { minHeight: 40, flexShrink: 0, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  bandText: { fontFamily: kdsFace.textBold, fontSize: kdsType.strip },
  columns: { flex: 1, minHeight: 0, flexDirection: 'row' },
  column: { minHeight: 0, gap: 8, paddingHorizontal: 8, paddingBottom: 8, borderRightWidth: 1 },
  head: { marginHorizontal: -8, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  headRight: { alignItems: 'flex-end', gap: 4 },
  buzzerLabel: { fontFamily: kdsFace.textBold, fontSize: kdsType.buzzerLabel },
  buzzer: { ...mono, fontSize: kdsType.buzzer, lineHeight: 50, letterSpacing: -2 },
  // A short screen: the buzzer a little smaller and the placed time left off; the timer still says how long it has waited.
  buzzerCompact: { fontSize: 44, lineHeight: 42 },
  type: { fontFamily: kdsFace.textBold, fontSize: kdsType.type },
  placed: { ...mono, fontSize: kdsType.placed },
  timer: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  timerText: { ...mono, fontSize: kdsType.timer },
  note: { borderWidth: 2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  noteText: { fontFamily: kdsFace.textBold, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 6 },
  outline: { minWidth: 48, paddingVertical: 4, borderWidth: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  outlineText: { fontFamily: kdsFace.textBold, fontSize: kdsType.button, textAlign: 'center' },
  items: { flex: 1, minHeight: 0 },
  itemsInner: { gap: 8 },
  item: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  itemTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  word: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  wordText: { fontFamily: kdsFace.textBold, fontSize: kdsType.word },
  weight: { fontFamily: kdsFace.monoSemi, fontVariant: ['tabular-nums'], fontSize: 15 },
  itemMain: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  tag: { ...mono, fontSize: kdsType.tag, lineHeight: 36 },
  itemName: { flexShrink: 1, fontFamily: kdsFace.textBold, fontSize: kdsType.item, lineHeight: 22 },
  mods: { fontFamily: kdsFace.text, fontSize: kdsType.mods, lineHeight: 19 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyTitle: { fontFamily: kdsFace.textBold, fontSize: kdsType.empty },
  emptyNote: { fontFamily: kdsFace.text, fontSize: kdsType.emptyNote },
  team: { flex: 1, minHeight: 0, flexDirection: 'row' },
  cards: { flexDirection: 'row', flexWrap: 'wrap' },
  cardSlot: { flexDirection: 'row' },
  teamMore: { position: 'absolute', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  /** On a short screen a card draws tighter, so more of the queue shows above the foot. */
  cardCompact: { paddingVertical: 6, gap: 4 },
  cardType: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  cardTypeText: { fontFamily: kdsFace.textBold, fontSize: 14 },
  cardNumbers: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  cardBuzzer: { ...mono, fontSize: kdsType.deptBuzzer, lineHeight: 42, letterSpacing: -1 },
  cardClip: { fontFamily: kdsFace.monoBold, fontSize: 16 },
  cardPrio: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  cardMods: { minHeight: 19 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8 },
  cardTime: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  cardTimeText: { ...mono, fontSize: 15 },
  done: { borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  doneText: { fontFamily: kdsFace.textBold, fontSize: kdsType.item },
  allDay: { flexShrink: 0, borderLeftWidth: 1 },
  allDayInner: { padding: 12, gap: 6 },
  allDayTitle: { fontFamily: kdsFace.textBold, fontSize: 17 },
  allDayNote: { fontFamily: kdsFace.text, fontSize: 13, marginBottom: 4 },
  allDayRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: 1 },
  allDayCount: { ...mono, fontSize: kdsType.allDay, minWidth: 36 },
  allDayName: { fontFamily: kdsFace.textBold, fontSize: 15, lineHeight: 18 },
  allDayRole: { fontFamily: kdsFace.text, fontSize: 12 },
  footer: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', borderTopWidth: 1 },
  readyLabel: { fontFamily: kdsFace.textBold, fontSize: 17 },
  ready: { paddingHorizontal: 12, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  readyText: { ...mono, fontSize: kdsType.ready },
  pill: { paddingHorizontal: 12, borderRadius: 8, justifyContent: 'center' },
  pillText: { fontFamily: kdsFace.textBold, fontSize: kdsType.strip },
  clear: { fontFamily: kdsFace.text, fontSize: 15 },
  fold: { marginTop: 'auto', flexShrink: 0, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  foldText: { fontFamily: kdsFace.textBold, fontSize: 14 },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.55)', flexDirection: 'row', justifyContent: 'flex-end' },
  sheet: { height: '100%', padding: 20, gap: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontFamily: kdsFace.textBold, fontSize: 22 },
  sheetRows: { gap: 4 },
  history: { flexDirection: 'column', justifyContent: 'flex-start' },
  historyHead: { paddingHorizontal: 16, paddingVertical: 10 },
  historyEmpty: { padding: 16 },
  historyRow: { flexGrow: 1 },
  servedHead: { opacity: 0.6 },
  struck: { textDecorationLine: 'line-through' },
  quiet: { minWidth: 48, flexShrink: 0, borderWidth: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  quietText: { fontFamily: kdsFace.textBold, fontSize: 15 },
  pick: { borderWidth: 2, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center' },
  soldOutRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sheetItem: { fontFamily: kdsFace.textBold, fontSize: kdsType.item },
  sheetNote: { fontFamily: kdsFace.text, fontSize: 15, lineHeight: 21, marginVertical: 4 },
});
