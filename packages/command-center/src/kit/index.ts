/**
 * `@makan/command-center/kit`: the UI primitives every feature page uses, in
 * one home. A feature's ui surface (features/<f>/ui) imports this entry and
 * nothing else of the command center. kit/api.ts is the one file that calls
 * the network.
 */
export { STILL_TRYING_AFTER_MS, Unanswered, addStaffAccount, canIssue, canList, command, currentStaff, mediaSlots, mediaUrl, newCommandId, newSecret, publicMediaUrl, readStaffSession, reader, rowsOf, runsFeature, SignedOut, signIn, signOut, staffAccounts, takeDownload, uploadMedia, useStaffSession, type AddedAccount, type AsCrew, type AsMember, type AsSupplier, type AtStation, type CallerAs, type ListedAccount, type NewStaffAccount, type MediaSlotView, type MediaUpload, type NoAnswer, type ProjectionName, type Reader, type Shown, type ShownRow, type ShowQuery, type SignInAnswer, type SignedIn, type StaffSession, type TakenDownload, type WireOutcome } from './api.ts';
export { Layers } from './layers.tsx';
export { Confirm, type ConfirmAct, type Confirmed, type Said } from './confirm.tsx';
export { freshSend, useFreshSend, type FreshAnswer, type FreshSend, type FromFresh } from './fresh.ts';
export { LayerBoundary, PageBoundary } from './boundary.tsx';
export { Slot, SlotsProvider, useSlotLines, type AttentionLine, type SectionLines, type StaffPlaceLine, type ComposedSection, type ComposedSlots, type SectionDecl, type SectionDecls, type SlipLine, type SlotLine, type SlotName, type SlotProps, type Slots, type StaffLink } from './slots.tsx';
export { catchPageErrors, type RouteOfPath } from './client-errors.ts';
export { noteFailure, sayFailure } from './failure.ts';
export { capturePage, canvasToPng, type Region } from './capture.ts';
export { Countdown, DockAction, DockBar, DockEntries, DockEntry, DockSheet, FloatingDock, GlassLayer, GlassNotice, RecordingCapsule, RegionPicker, type DockGlyph } from './glass.tsx';
export { GlassSheet, MarkupCanvas, MediaPreview, type Markup, type MarkupLabels } from './glass-sheet.tsx';
export { useDesk, usePhone } from './device.ts';
export { ExternalLink, FileLines, Lines, Mono, OneLine, Prose, Unbroken } from './entries.tsx';
export { APP_VERSION } from './version.ts';
export { BrandBar, FaceMark, ProductName, StaffBar, type Face } from './brand.tsx';
export { Button, ButtonLink, CardChoice, Checkbox, ChoiceField, CodeBoxes, FieldGrid, FieldGroup, FilePick, Form, LinesField, Notice, PictureField, Select, SelectField, TextAreaField, TextField, fieldProblem, type Choice, type FieldWidth, type Problem } from './controls.tsx';
export { MoneyField, NumberField, PhotoField, ProblemSummary, SettingsSection, cropToSize, type CropView, type Cropped } from './settings.tsx';
export { Answer, Done, Row, Screen, Stage, Section, Sentence, Stack, Stat, Text, Toast, type Gap, type ScreenKind, type Tone, type Words } from './screen.tsx';
export { NavProvider, StaffFrame, Wordmark, type StaffContext } from './frame.tsx';
export { GroupFaceProvider } from './group-face.tsx';
export { StaffLayout } from './staff-layout.tsx';
export { ActionList, ActionRow, Bars, Chip, Columns, Disclosure, Facts, LabelSheet, Loading, Preview, Reconnecting, Spinner, StatusChip, TabStrip, Table, TicketCard, type Cell, type Label, type Status } from './blocks.tsx';
export { ActionDialog, DetailFacts, DetailSection, DetailSheet, DetailSoon, FilterSelect, FilterSheet, SoonFilter, Kpi, KpiRow, MaskedValue, Noted, Person, RecordTable, SearchField, SheetBody, Soon, Toolbar, type Column } from './records.tsx';
export type { ActionIcon, SectionIcon } from './icons.tsx';
export type { BadgeTone } from './ui/badge.tsx';
export { Camera } from './camera.tsx';
export { HeatMap, LevelStrip, RateBar, SplitBars, Swatch, type HeatCell, type HeatRow, type HeatTone, type LevelPart, type LevelTick, type LevelTone, type SplitBar } from './charts.tsx';
export { InlineAction, InviteCard, ListCard, ListRow, MemberHero, MemberStanding, NumberedList, RichText, TicketRow, type CashbackSheet, type CashbackTermsView, type CashbackView, type RichLine, type MemberQrView, type RowIcon, type TicketTone, type TierDetailsView, type TierView } from './guest.tsx';
export { PhoneField, countryName, flagOf, type DialCountry } from './phone.tsx';
export { QrCode, ShareLink, Url, saveFile, saveQr, saveQrZip, saveXlsx, useCopy, type SheetCell } from './codes.tsx';
export type { QrFile } from './qr-files.ts';
export { DEFAULT_STICKER_SIDE, STICKER_SIDES_MM, sheetLayout, stickerPdf, stickerZip, type SheetWords, type Sticker, type StickerSide } from './stickers.ts';
export { marketFormat, type MarketFormat } from './market.ts';
export { afterSignIn, askBeforeLeaving, navigate, toSignIn, useMoving, usePlace, type Place } from './router.ts';
export { PlaceProvider } from './place.tsx';
export { hostGroup, loadHost, publicLink, publicPath } from './host.ts';
export { bindPages, composeRoutes, type BindOptions, type ComposedLayer, type ComposedRoutes, type FeatureUi, type LayerDecl, type LayerProps, type NavDecl, type NavEntry, type NavIcon, type OldLink, type Page, type PageLoaders, type PageProps, type RouteMatch } from './routes.tsx';
export { byLocale, htmlLang, locale, sayNoAnswer, sayRefusal, strings, waitOf, type KitStrings, type Locale } from './strings.ts';
export { Token, WithToken } from './token.tsx';
export { issuer, type Issued, type Issuer, type IssueOptions, type IssueRefusal } from './issuer.ts';
export { useShown, type ShownRead, type ShownState, type ShownOptions } from './shown.ts';
export { useAfter, useExternal, useMountEffect, useNow } from './hooks.ts';
export { ToSignIn } from './router.ts';
