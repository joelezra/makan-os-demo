import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Text as SvgText } from 'react-native-svg';
import { usePhone } from './phone.ts';
import { colour, face, radius, space } from './tokens.ts';

/**
 * How to scan, shown as it happens: the kiosk, and the thing to scan (the
 * member QR on a phone, a buzzer, a clip) moving in under the scanner below
 * the screen; the scanner's light flashes, and the little screen answers (a
 * member is welcomed back; a buzzer or a clip gets its tick). It loops every
 * six seconds. Each moving piece is its own layer, so only transforms and
 * opacity move (the native driver on Android). With reduced motion on, it
 * stands still at the end: the thing under the scanner, the answer on screen.
 * `hold` stops it on the thing under the scanner before any answer (the
 * screen still asks): while the step says a scan did not go through, the
 * drawing never shows a welcome beside it.
 */
export type ScanDemoKind = 'member' | 'buzzer' | 'clip';

/** The drawing's own box; every number below is in it. */
const BOX = { width: 420, height: 380 } as const;
/** The box the scanned thing is drawn in, where it rests under the scanner. */
const THING = { x: 130, y: 240, width: 130, height: 104 } as const;
/** Where the thing starts from, beside the screen. */
const FROM = { x: 130, y: -120, turn: '12deg' } as const;
/**
 * How the member's phone is held, as the outlet's own scan video shows it:
 * leaning in toward the kiosk on the way, then tipped back under the scanner
 * so its screen faces up into the light (drawn squashed, seen from the front).
 */
const HELD = { turn: '-8deg', tipped: 0.62 } as const;
const LOOP_MS = 6000;
/** The moment a still drawing shows (reduced motion): the thing in place, the screen's answer up. */
const STILL = 0.8;
/** The moment a held drawing shows: the thing just in place under the scanner, no light yet, the screen still asking. */
const HELD_AT = 0.42;

/** Colours only this drawing uses: the kiosk's body and the thing's shade. */
const drawn = { body: '#3B3A37', quiet: '#B9B2A5', shade: '#8E1C17', cardInk: '#DDF0E3', floor: 'rgba(22,22,22,0.12)' } as const;

export function ScanDemo({ kind, width, label, words, hold = false }: { readonly kind: ScanDemoKind; readonly width: number; readonly label: string; readonly words?: { readonly ask: string; readonly skip: string; readonly welcome: string; readonly go: string }; readonly hold?: boolean }) {
  const time = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (live) setStill(reduced);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (hold) {
      time.setValue(HELD_AT);
      return;
    }
    if (still) {
      time.setValue(STILL);
      return;
    }
    time.setValue(0);
    const loop = Animated.loop(Animated.timing(time, { toValue: 1, duration: LOOP_MS, easing: (at) => Easing.linear(at), useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => {
      loop.stop();
    };
  }, [hold, still, time, kind]);

  const scale = width / BOX.width;
  const height = BOX.height * scale;
  const glide = Easing.inOut((at) => Easing.cubic(at));
  const phone = kind === 'member';
  const turn = phone ? HELD.turn : FROM.turn;
  const thing = {
    opacity: time.interpolate({ inputRange: [0, 0.08, 0.9, 1], outputRange: [0, 1, 1, 0] }),
    transform: [
      { translateX: time.interpolate({ inputRange: [0, 0.2, 0.42, 1], outputRange: [FROM.x * scale, FROM.x * scale, 0, 0], easing: glide }) },
      { translateY: time.interpolate({ inputRange: [0, 0.2, 0.42, 1], outputRange: [FROM.y * scale, FROM.y * scale, 0, 0], easing: glide }) },
      { rotate: time.interpolate({ inputRange: [0, 0.2, 0.36, 0.42, 1], outputRange: [turn, turn, turn, '0deg', '0deg'], easing: glide }) },
      { scaleY: time.interpolate({ inputRange: [0, 0.34, 0.44, 1], outputRange: [1, 1, phone ? HELD.tipped : 1, phone ? HELD.tipped : 1], easing: glide }) },
    ],
  };
  const beam = { opacity: time.interpolate({ inputRange: [0, 0.42, 0.48, 0.54, 0.6, 0.66, 1], outputRange: [0, 0, 0.45, 0.15, 0.45, 0, 0] }) };
  const asking = { opacity: time.interpolate({ inputRange: [0, 0.6, 0.66, 0.95, 1], outputRange: [1, 1, 0, 0, 1] }) };
  const answered = {
    opacity: time.interpolate({ inputRange: [0, 0.62, 0.7, 0.93, 1], outputRange: [0, 0, 1, 1, 0] }),
    transform: [{ translateY: time.interpolate({ inputRange: [0, 0.62, 0.7, 1], outputRange: [8 * scale, 8 * scale, 0, 0] }) }],
  };
  const whole = { width, height } as const;
  const view = `0 0 ${String(BOX.width)} ${String(BOX.height)}`;
  return (
    <View style={whole} accessible accessibilityRole="image" accessibilityLabel={label} testID={hold ? `scan-demo-${kind}-held` : `scan-demo-${kind}`}>
      <Svg width={width} height={height} viewBox={view} fill="none">
        <Ellipse cx={195} cy={352} rx={120} ry={10} fill={drawn.floor} />
        <Path d={box(110, 340, 170, 10, 5)} fill={colour.ink} />
        <Path d={box(166, 236, 58, 106)} fill={drawn.body} />
        <Path d={box(156, 212, 78, 28, 5)} fill={colour.ink} />
        <Path d={box(172, 234, 46, 4, 2)} fill={colour.brand} />
        <Path d={box(116, 8, 158, 208, 12)} fill={colour.ink} />
        <Path d={box(124, 16, 142, 192, 5)} fill={colour.ground} />
        <Path d={box(138, 28, 30, 7, 2)} fill={colour.green} />
      </Svg>
      <Animated.View style={[styles.layer, asking]}>
        <Svg width={width} height={height} viewBox={view} fill="none">
          {words === undefined ? (
            <>
              <Path d={box(150, 54, 90, 9, 3)} fill={colour.ink} />
              <Path d={box(165, 70, 60, 5, 2.5)} fill={drawn.quiet} />
            </>
          ) : (
            <>
              <SvgText dx={195} dy={62} textAnchor="middle" fontFamily={face.textBold} fontSize={12.5} fill={colour.ink}>
                {words.ask}
              </SvgText>
              <Path d={box(160, 70, 70, 5, 2.5)} fill={drawn.quiet} />
            </>
          )}
          <Path d="M169 106V94h12M209 94h12v12M221 134v12h-12M181 146h-12v-12" stroke={colour.ink} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
          <G fill={drawn.quiet}>
            <Path d={box(183, 108, 9, 9)} />
            <Path d={box(198, 108, 9, 9)} />
            <Path d={box(183, 123, 9, 9)} />
            <Path d={box(198, 123, 4, 4)} />
          </G>
          <Path d={box(138.5, 170.5, 113, 21, 6)} fill={colour.surface} stroke={drawn.quiet} />
          {words !== undefined && (
            <SvgText dx={195} dy={185} textAnchor="middle" fontFamily={face.textSemi} fontSize={9.5} fill={colour.muted}>
              {words.skip}
            </SvgText>
          )}
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.layer, answered]}>
        <Svg width={width} height={height} viewBox={view} fill="none">
          {kind === 'member' && words !== undefined ? (
            <>
              <Circle cx={148} cy={58} r={9} fill={colour.green} />
              <Path d="M143.5 58l3.2 3.2 5.8-6.6" stroke={colour.surface} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
              <SvgText dx={162} dy={62.5} fontFamily={face.textBold} fontSize={13} fill={colour.ink}>
                {words.welcome}
              </SvgText>
              <Path d={box(138, 76, 64, 5, 2.5)} fill={drawn.quiet} />
              <Path d={box(138, 92, 114, 64, 9)} fill={colour.green} />
              <Path d={box(148, 106, 46, 5, 2.5)} fill={drawn.cardInk} />
              <Path d={box(148, 124, 74, 12, 4)} fill={colour.surface} />
              <Path d={box(138, 170, 114, 22, 6)} fill={colour.brand} />
              <SvgText dx={195} dy={185} textAnchor="middle" fontFamily={face.textBold} fontSize={9.5} fill={colour.onBrand}>
                {words.go}
              </SvgText>
            </>
          ) : (
            <>
              <Circle cx={195} cy={118} r={34} fill={colour.green} />
              <Path d="M180 118l11 11 20-23" stroke={colour.surface} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.layer, { left: THING.x * scale, top: THING.y * scale, width: THING.width * scale, height: THING.height * scale }, thing]}>
        <Svg width={THING.width * scale} height={THING.height * scale} viewBox={`${String(THING.x)} ${String(THING.y)} ${String(THING.width)} ${String(THING.height)}`} fill="none">
          <Thing kind={kind} />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.layer, beam]}>
        <Svg width={width} height={height} viewBox={view} fill="none">
          <Path d="M172 240h46l14 62h-74z" fill={colour.brand} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** A box as a path: its top-left corner, its size, and its corners' radius (react-native-svg's own x and y props are on their way out). */
function box(x: number, y: number, width: number, height: number, r = 0): string {
  const n = (value: number) => String(Math.round(value * 100) / 100);
  if (r === 0) return `M${n(x)} ${n(y)}h${n(width)}v${n(height)}h${n(-width)}z`;
  const arc = (dx: number, dy: number) => `a${n(r)} ${n(r)} 0 0 1 ${n(dx)} ${n(dy)}`;
  return `M${n(x + r)} ${n(y)}h${n(width - 2 * r)}${arc(r, r)}v${n(height - 2 * r)}${arc(-r, r)}h${n(2 * r - width)}${arc(-r, -r)}v${n(2 * r - height)}${arc(r, -r)}z`;
}

/** A QR's look, four squares, its top-left corner at (x, y) and `cell` units a square. */
function Code({ x, y, cell }: { readonly x: number; readonly y: number; readonly cell: number }) {
  const gap = cell * 1.5;
  const dot = cell * 0.45;
  return (
    <G fill={colour.ink}>
      <Path d={box(x, y, cell, cell)} />
      <Path d={box(x + gap, y, cell, cell)} />
      <Path d={box(x, y + gap, cell, cell)} />
      <Path d={box(x + gap, y + gap, dot, dot)} />
      <Path d={box(x + gap + dot + 1, y + gap + dot + 1, dot, dot)} />
    </G>
  );
}

/** The thing to scan, where it rests under the scanner: a phone showing the member QR, a round buzzer or a bowl clip, each with its QR. */
function Thing({ kind }: { readonly kind: ScanDemoKind }) {
  switch (kind) {
    case 'member':
      return (
        <>
          <Path d={box(165, 250, 60, 78, 9)} fill={colour.ink} />
          <Path d={box(170, 255, 50, 68, 5)} fill={colour.surface} />
          <Path d={box(170, 255, 50, 12, 5)} fill={colour.green} />
          <Code x={180} y={274} cell={12} />
        </>
      );
    case 'buzzer':
      return (
        <>
          <Ellipse cx={195} cy={296} rx={52} ry={38} fill={drawn.shade} />
          <Ellipse cx={195} cy={289} rx={52} ry={38} fill={colour.brand} />
          <Ellipse cx={195} cy={288} rx={31} ry={24} fill={colour.surface} />
          <Code x={183} y={276} cell={9} />
        </>
      );
    case 'clip':
      return (
        <>
          <Path d={box(182, 246, 26, 90, 9)} fill={colour.brand} />
          <Path d={box(189, 322, 12, 18, 4)} fill={drawn.shade} />
          <Path d={box(168, 258, 54, 50, 7)} fill={colour.surface} stroke={colour.ink} strokeWidth={3} />
          <Code x={180} y={268} cell={11} />
        </>
      );
  }
}

/**
 * The scan demo on its quiet ground: a rounded panel inside a card, or
 * `wide`, a band across the top of a page (the buzzer and clip step); `small`
 * draws it smaller (the buzzer and clip step on a short screen); `hold` stops the demo before its answer (ScanDemo).
 */
export function ScanStage({ wide = false, small = false, ...demo }: { readonly kind: ScanDemoKind; readonly label: string; readonly words?: { readonly ask: string; readonly skip: string; readonly welcome: string; readonly go: string }; readonly wide?: boolean; readonly small?: boolean; readonly hold?: boolean }) {
  const phone = usePhone();
  return (
    <View style={[styles.stage, wide && styles.stageWide, phone && phoneStyles.stage]} testID={small ? 'scan-stage-small' : 'scan-stage'}>
      <ScanDemo {...demo} width={phone ? 210 : small ? 220 : wide ? 398 : 360} />
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  stage: { alignItems: 'center', justifyContent: 'center', backgroundColor: colour.sunk, borderRadius: radius.tile, paddingTop: space.sm, paddingBottom: space.xs },
  stageWide: { borderRadius: 0, paddingTop: space.m, paddingBottom: space.s, flexShrink: 0 },
});

const phoneStyles = StyleSheet.create({
  stage: { paddingTop: space.s, paddingBottom: 0 },
});
