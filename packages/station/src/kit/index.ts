/**
 * @makan/station/kit: the only code that imports react-native UI primitives
 * (R26). A feature's station screens and the shell's own screens compose these
 * parts; the root frame frames every screen.
 */
export { StationFrame, StationRoot } from './frame.tsx';
export { LanguageProvider, STATION_LANGUAGES, useCopy, useLanguage, useShellWords } from './language.tsx';
export { defineCopy, fill, type CopyTable } from './copy.ts';
export { formatMoney } from './money.ts';
export { Body, Choices, Fact, Panel, Problems, Reading, Stack, Title, type ReadingTone } from './parts.tsx';
export {
  BillLine,
  BillStatus,
  BillLines,
  BillTotal,
  BowlBar,
  NOTHING,
  Buttons,
  CountTile,
  Grid,
  Heading,
  Hero,
  KioskBody,
  TapAnywhere,
  KioskButton,
  KioskHeader,
  type MemberChip,
  KioskScreen,
  LanguagePills,
  Lead,
  Notice,
  PickTile,
  QuietButton,
  Scroll,
  Section,
  Sheet,
  Small,
  SpiceTile,
  TotalBar,
  Wordmark,
} from './kiosk.tsx';
export { AdBanner, Attract, ChoiceCards, OutlinePill, Popup, type Choice } from './attract.tsx';
export { ScanDemo, ScanStage, type ScanDemoKind } from './scan-demo.tsx';
export { RailHead, RailPage, type RailCategory } from './rail.tsx';
export { BowlSheet, MenuCount, MenuHeading, MenuPick, Offer, OfferCard } from './menu.tsx';
export { DemoButtons, DemoGroup, DemoPanel, DemoLine, DemoReading } from './demo.tsx';
export { KioskCard } from './kiosk-card.tsx';
export { NumberEntry, NumberPad } from './number-pad.tsx';
export { BigNumber, TagStep, TagSteps, TagsFoot, TagsPage } from './tags.tsx';
export { MethodCard, MethodCards, PayAmount, PayProblem, PayWait, TerminalBelow, WaitRing, type PayTag } from './pay.tsx';
export { KdsAllDay, KdsBand, KdsCantMake, KdsColumns, KdsEmpty, KdsFilters, KdsFooter, KdsHistory, KdsItem, KdsOrderColumn, KdsScreen, KdsServedTicket, KdsSoldOut, KdsTeamCard, KdsTeamView, KdsTopBar, useKdsFit, type KdsChoice, type KdsFit, type KdsDining, type KdsItemState, type KdsLateness, type KdsTextSize } from './kds.tsx';
export { kdsLayout, type KdsLayout } from './kds-layout.ts';
export type { KdsLook } from './tokens.ts';
export { KioskLayout } from './layout.tsx';
export { Toast } from './toast.tsx';
export { BillDiscount, TicketIcon, VoucherCard, VoucherCards, VoucherChip, VoucherHint, VoucherMeter } from './voucher.tsx';
export { heldEvents, type HeldEventSpec } from './replica.ts';
export { StationProvider, useBinding, useBusinessDay, useCardTerminalOut, useCardWait, useClearSession, useCloudCommand, useCloudShow, useDemoAtTerminal, useDemoPeer, useDemoReprint, useDemoScanner, useDemoTerminalArm, useEffectStatus, useNewCommandId, useRereadEvery, useHold, useMarket, useMedia, useSiteOrigin, useOneTimeValue, useReadRows, useRows, useRun, useScale, useScannerConnected, useScans, useSeamBusy, useSeamCalling, useSeamHeld, useSeamReached, useSecondsSince, useSession, useShownAt, type DemoHeld, type ScaleNow, type StationHost, type TerminalHappening } from './station.tsx';
export { bindScreens, type BundledImage, type DemoCloudAnswer, type DemoCloudPlace, type DemoCloudRequest, type FeatureStation, type IdleTimes, type OrderEnd, type ResetHost, type ScreenProps } from './screens.ts';
export { Fill, NoticeHero, StaffNote } from './parts.tsx';
export { SHELL_WORDS, type ShellWord } from './words.ts';
export { installedApp } from './platform.ts';
export { QrCard } from './qr.tsx';
