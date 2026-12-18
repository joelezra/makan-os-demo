/**
 * The station kit's tokens: the kiosk look of the board's "B with pictures"
 * artboard (makan-os-design studio/kiosk-demo/project/B-pictures.dc.html), as
 * values React Native takes. Screens never name a colour or a size; the kit's
 * parts do.
 */
export const colour = {
  ground: '#FFF4E1',
  surface: '#FFFFFF',
  sunk: '#F7E6C8',
  ink: '#29292F',
  ink2: '#3E3A38',
  muted: '#6B6460',
  muted2: '#5E5752',
  line: '#EFDFC2',
  line2: '#C9B89A',
  divider: '#F3E6CE',
  brand: '#D7000F',
  brandDeep: '#A3000B',
  amber: '#F5A800',
  cream: '#FFF4E1',
  onBrand: '#FFFFFF',
  green: '#1C9C33',
  ok: '#1C9C33',
  okSoft: '#E3F4E6',
  warnSoft: '#FFF0D6',
  warnInk: '#5C3D00',
  warnLine: '#E9C98F',
  late: '#CC2F1D',
  lateSoft: '#FBE9E7',
  photo: '#F7E6C8',
  photoStripe: 'rgba(120,100,70,0.07)',
  photoInk: '#5E5446',
  photoDark: '#2C2F33',
  photoDarkStripe: 'rgba(255,255,255,0.05)',
  photoDarkInk: '#B5B0A8',
  bar: '#29292F',
  barMeta: '#D9D5CE',
  barUnit: '#C9C5BE',
  off: '#EFDFC2',
  offInk: '#6B6E72',
  stepOffLine: '#E7E1D6',
  stepOffInk: '#B9B3A8',
  chilli: '#D7000F',
  stem: '#1C9C33',
  noChilli: '#8A8C90',
  dim: 'rgba(41,41,47,0.45)',
  dimDeep: 'rgba(41,41,47,0.62)',
  panel: '#1B1D20',
  panelInk: '#E9E6E0',
  panelHead: '#9A9590',
  panelNote: '#A8A39C',
  panelButton: '#26292D',
  panelButtonLine: '#3A3D42',
  panelButtonInk: '#F2EFEA',
  panelOn: '#F2EFEA',
  panelOnInk: '#1B1D20',
} as const;

export const space = { xxs: 2, xs: 4, s: 8, sm: 12, m: 16, ml: 20, l: 24, xl: 40 } as const;

/** Font sizes in px, as the board sets them. */
export const type = {
  chip: 16,
  amount: 56,
  ghost: 17,
  heading: 40,
  sheetHeading: 34,
  lead: 21,
  button: 24,
  small: 18,
  language: 20,
  scanHead: 28,
  grams: 64,
  gramsUnit: 28,
  barMeta: 18,
  barPrice: 36,
  notice: 19,
  section: 28,
  sectionNote: 17,
  tileName: 21,
  tileNote: 16,
  badge: 20,
  step: 28,
  count: 22,
  spiceName: 18,
  totalLabel: 18,
  total: 36,
  need: 18,
  lineName: 22,
  lineNote: 18,
  lineAmount: 22,
  sheetTotalLabel: 24,
  sheetTotal: 48,
  endTitle: 44,
  photo: 14,
  photoSmall: 11,
  photoBar: 12,
  panel: 15,
  panelHead: 13,
  panelReading: 44,
  panelNote: 14,
  title: 34,
  /** A full-screen notice read from a step back at a 1080x1920 kiosk: at least twice the title. */
  noticeHero: 72,
  noticeLead: 36,
  noticeNote: 30,
  body: 20,
  label: 14,
  reading: 96,
  unit: 36,
  padKey: 40,
  entry: 44,
  entryPlaceholder: 26,
  country: 22,
  countryCalling: 26,
  tagTitle: 26,
  bigNumber: 160,
  methodName: 30,
  countdown: 48,
  // A phone's sizes (usePhone): the kiosk demo on a 390 px screen.
  chipPhone: 14,
  amountPhone: 36,
  ghostPhone: 15,
  headingPhone: 28,
  sheetHeadingPhone: 26,
  endTitlePhone: 30,
  leadPhone: 17,
  smallPhone: 15,
  languagePhone: 17,
  buttonPhone: 19,
  scanHeadPhone: 22,
  gramsPhone: 44,
  gramsUnitPhone: 20,
  barMetaPhone: 15,
  barPricePhone: 28,
  noticePhone: 16,
  sectionPhone: 22,
  sectionNotePhone: 15,
  tileNamePhone: 17,
  tileNotePhone: 15,
  spiceNamePhone: 16,
  totalLabelPhone: 15,
  totalPhone: 28,
  needPhone: 15,
  lineNamePhone: 17,
  lineNotePhone: 14,
  lineAmountPhone: 17,
  sheetTotalLabelPhone: 20,
  sheetTotalPhone: 32,
  noticeHeroPhone: 34,
  noticeLeadPhone: 20,
  noticeNotePhone: 17,
  padKeyPhone: 28,
  entryPhone: 28,
  entryPlaceholderPhone: 18,
  countryPhone: 17,
  countryCallingPhone: 19,
  tagTitlePhone: 20,
  bigNumberPhone: 96,
  methodNamePhone: 22,
  countdownPhone: 26,
} as const;

/** The logo's heights in px (the header, and on a phone) and its width over its height (kit/kampong-mala.png, 1200 x 590). */
export const logo = { header: 72, headerPhone: 44, aspect: 1200 / 590 } as const;

export const radius = { s: 10, sm: 14, button: 999, tile: 26, spice: 20, step: 999, bar: 20, ghost: 999, card: 28, sheet: 32, pill: 999 } as const;

/** The kiosk's faces (the on-brand look, Joel 2026-12-18): Poppins for words, Anton for display headings; loaded by the frame, kit/fonts.ts. */
export const face = {
  text: 'Poppins_400Regular',
  textMedium: 'Poppins_500Medium',
  textSemi: 'Poppins_600SemiBold',
  textBold: 'Poppins_700Bold',
  textHeavy: 'Poppins_800ExtraBold',
  /** Big headings, prices and counts: Anton, set in capitals. */
  display: 'Anton_400Regular',
  /** Counted things on the kitchen display (buzzer, clip, timers, clock): IBM Plex Mono, tabular figures. */
  monoMedium: 'IBMPlexMono_500Medium',
  monoSemi: 'IBMPlexMono_600SemiBold',
  monoBold: 'IBMPlexMono_700Bold',
} as const;

/** The kitchen display keeps IBM Plex: dense lines read from a step back. */
export const kdsFace = {
  text: 'IBMPlexSans_400Regular',
  textMedium: 'IBMPlexSans_500Medium',
  textSemi: 'IBMPlexSans_600SemiBold',
  textBold: 'IBMPlexSans_700Bold',
  monoMedium: 'IBMPlexMono_500Medium',
  monoSemi: 'IBMPlexMono_600SemiBold',
  monoBold: 'IBMPlexMono_700Bold',
} as const;

/**
 * The kitchen display's two looks (design 5, "Order columns", and the
 * playable prototype Joel approved 18 Nov 2026: makan-os-design
 * studio/kds-prototype/project/Main.dc.html): dark by default for kitchen
 * glare, light as the outlet's setting. Brand red only in the header block;
 * SLOW is an amber fill, LATE an ink fill, each a word too.
 */
export const kdsColour = {
  light: {
    ground: '#FFF4E1', surface: '#FFFFFF', sunk: '#F7E6C8', ink: '#161616', muted: '#6B6460', line: '#D9D2C5',
    warn: '#FFD27A', warnInk: '#3A2600', green: '#1F7A36', greenInk: '#FFFFFF', bar: '#29292F', barInk: '#FFFFFF', barMuted: '#D9D5CE',
    brand: '#C8201A', onBrand: '#FFFFFF', dine: '#FFE9C2', dineInk: '#3A2600', go: '#161616', goInk: '#FFFFFF', col: '#FFF6E4', colGo: '#ECE8E1',
    prio: '#2F5BD3', prioInk: '#FFFFFF', crit: '#A3241B', critInk: '#FFFFFF',
  },
  dark: {
    ground: '#12110F', surface: '#1E1C19', sunk: '#0B0A09', ink: '#F4EFE6', muted: '#A8A39A', line: '#3A352E',
    warn: '#F0B43A', warnInk: '#1A1400', green: '#5CBF8B', greenInk: '#0B1A12', bar: '#000000', barInk: '#F4EFE6', barMuted: '#A8A39A',
    brand: '#C8201A', onBrand: '#FFFFFF', dine: '#4A3A1C', dineInk: '#FFE9C2', go: '#F4EFE6', goInk: '#12110F', col: '#1B1814', colGo: '#262320',
    prio: '#8FB0FF', prioInk: '#0B1530', crit: '#FF7A6B', critInk: '#1F0603',
  },
} as const;

export type KdsLook = keyof typeof kdsColour;

/** The kitchen display's sizes in px (design 5 at 1280 x 800). */
export const kdsType = { brand: 18, title: 18, bar: 18, clock: 20, chip: 16, small: 13, buzzerLabel: 13, buzzer: 52, type: 17, placed: 15, timer: 15, tag: 30, item: 18, mods: 15, word: 13, button: 16, ready: 28, strip: 16, deptBuzzer: 40, empty: 28, emptyNote: 18, allDay: 22 } as const;
