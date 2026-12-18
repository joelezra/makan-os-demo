# The station app on Android

The station (packages/station, Expo) builds into an Android APK for a kiosk
such as the iMin Crane 1. The build runs on a Mac with the Android SDK that
`pnpm station up` uses (tools/station/src/android.ts `missingTools` names the
Homebrew installs) and a JDK (`brew install openjdk@21`).

## Build

```sh
pnpm station apk
```

It runs `expo prebuild` (writes packages/station/android, ignored by git) and
Gradle `assembleRelease`, then copies the APK to
`.data/station/apk/station-<first 8 of commit>[-dirty].apk` with a `.sha256` beside it. The JS
bundle carries the commit as its build id (`EXPO_PUBLIC_STATION_BUILD`); a tree
with uncommitted changes builds as `<commit>-dirty`.

- ABIs: arm64-v8a and armeabi-v7a only (`RELEASE_ABIS` in tools/station/src/apk.ts). Kiosks and the Apple Silicon emulator are ARM; an x86 device cannot install it.
- Orientation: follows the device (`"orientation": "default"`). A portrait lock drew the app upside down on the iMin Crane 1.
- Package id: `com.kampongmalamy.kiosk` (Joel, 8 Nov 2026), the reversed
  kampongmalamy.com domain. Android treats the package id as the app's
  identity: never change it once a kiosk runs live.
- Signing: Expo's debug key. A release key is Joel's decision and is never
  committed. Each Mac has its own debug key, so two Macs build APKs that cannot
  replace each other on a device (see Install).

## Real scanner, scale and printer

A kiosk build names its real adapters at bundle time, until the station's
binding comes down from the cloud and names them. The scale, scanner and printer
values take effect only on a build that runs a shop: a cloud station build (with its
six values, see "What the installed app runs") or a demo build
(`EXPO_PUBLIC_STATION_LAN_RELAY`). A normal build without the six values shows
the set-up screen whatever these say. On a demo build, a device left unset is
its emulator (the demo controls bar shows):

```sh
EXPO_PUBLIC_STATION_LAN_RELAY=ws://<laptop>:8787 EXPO_PUBLIC_STATION_SCALE=aclas-os2 EXPO_PUBLIC_STATION_SCANNER=key-wedge EXPO_PUBLIC_STATION_PRINTER=escpos-usb pnpm station apk
```

- `aclas-os2` (seams/scale/device): the Aclas OS2 on its USB serial cable (WCH
  CH340, 1a86:7523), read through `MakanUsbSerial` in packages/hardware-android.
  No frame for about a second, or an unplugged cable, shows "The scale is not
  connected" and no price, never the last weight.
- `key-wedge` (seams/scanner/device): the iMin's built-in reader, which types
  each code as key events and Enter. `MakanKeyWedge` (packages/hardware-android)
  takes those keys before any view or keyboard sees them; the app has no text
  field on Android. It also blocks the input focus for every view, so a scan
  never highlights a button. The app never logs a scanned code.
- `escpos-usb` (seams/printer/device): the "Printer-80" receipt printer
  (0483:5743, USB printer class, 80 mm roll, 48 characters a line) through
  `MakanUsbSerial`'s plain bulk line: ESC/POS out on bulk OUT, its real-time
  status (DLE EOT 1, 2 and 4) back on bulk IN before each document. It prints
  only on the reply the printer sent while ready; anything else reads as
  offline: a cover left open, a pulled cable, no answer, and paper out or
  low, whose replies were not captured yet (board task 79); the adapter's
  `answers` says so (printed and offline only). Only a build with this flag
  lists the printer (0483:5743) in the station's USB device filter, so on a
  replug Android offers to open the station for it; every other build leaves
  the printer to whatever app the kiosk already uses. The first print asks
  whether the station may use the printer: tap OK only. On a kiosk whose own
  app drives the printer, never tick "Always open": that hands the printer to
  the station on every replug.
- An adapter name the build does not carry, or one that cannot start, fails the
  adapter check: the station opens no sales.

To test the printer on a test kiosk, make a demo build with only the printer
real (`EXPO_PUBLIC_STATION_LAN_RELAY=ws://<laptop>:8787
EXPO_PUBLIC_STATION_PRINTER=escpos-usb pnpm station apk`): the demo panel
shows only while the scale and the scanner run on their emulators, and its
"Reprint last receipt" sends the last paid bill's receipt, marked COPY, to the
Printer-80; the panel names the printer adapter the build bound and shows what
the printer answered (printed, offline, refused), so the emulator, which
answers printed with no paper, never passes for the real printer. A build with
the real scale and scanner too has no demo panel, so
nothing on it prints until the diner's receipt is wired.

## What the installed app runs

The app's entry is picked when the bundle is built (packages/station/package.json
`imports`, `#entry`, and metro.config.cjs):

- A normal build runs `src/station-entry.tsx`: the cloud station its six values
  name (below), or, with none set, the set-up screen ("This station is not set
  up to sell yet. Contact support."), which sells nothing. It never runs the
  demo shop: rule R28 keeps that entry from reaching the demo shop, its sample
  data, LAN and cloud, the fault switches and the test driver.
- A demo build (`EXPO_PUBLIC_STATION_LAN_RELAY` set: the laptop's relay) runs
  `src/demo-entry.tsx`, the demo shop's u1 on its sample menu, as the laptop
  browser (`pnpm station:web`) does.

## A station bound in a cloud

A build for a station already bound in a cloud (`bind station` with a token) names it with
six values, all or none. Some but not all, an origin that is not https, a
login shorter than 32 characters, or receipt letters that are not one to three
capital letters, and the app refuses to boot:

```sh
EXPO_PUBLIC_STATION_CLOUD_ORIGIN='https://<cloud host>' \
EXPO_PUBLIC_STATION_GROUP='<group id>' EXPO_PUBLIC_STATION_OUTLET='<outlet id>' \
EXPO_PUBLIC_STATION_ID='<station id>' EXPO_PUBLIC_STATION_LOGIN="$(cat '<token file>')" \
EXPO_PUBLIC_STATION_CODE='<receipt letters>' \
pnpm station apk
```

- `EXPO_PUBLIC_STATION_CODE` is the station's receipt letters, different for
  each kiosk of an outlet: kiosk `k1` with `EXPO_PUBLIC_STATION_CODE=A`, kiosk
  `k2` with `EXPO_PUBLIC_STATION_CODE=B` (letters only: `K1` is not valid).
  Its receipts are `A-20261119-0001`, `B-20261119-0001`. Unit 5's pairing will
  hand the letters from the claim instead.

- The app takes its ids from them and nothing from the demo shop: until the
  claim hands a kiosk its binding (unit 5), its outlet and station are named by
  their ids on the staff screens, and it runs as an unattended kiosk of a test
  outlet in Malaysia, its card terminal, printer and shop LAN emulated.
- The app syncs menu, settings and photos, and
  looks members up by QR, over the HTTPS cloud link (seams/cloud-link/device).
  It holds no sample data, offers no demo vouchers and no phone entry (no
  cloud command looks a phone up yet). Sales stay on the station: there is no
  upload yet.
- The token is baked into the APK. Read it from a file, never type it on the
  command line, never commit it, and build only for a test cloud.

## Check that it boots

```sh
pnpm station apk-check emulator-5554
```

It installs the newest APK on that device (an emulator or a kiosk on USB),
starts it, waits 20 s, and fails if the app stopped or logged a fatal error
(a crash, `ReferenceError`, an unhandled JS exception, or a refused boot,
which the app logs as an error). A screenshot lands
beside the APK. With one device attached, the serial may be left out.

CI does not run this: CI has no Android emulator. Run it before handing an APK
to anyone.

## Install on a kiosk

If an older "Makan station" build is on the device, uninstall it first:

```sh
adb uninstall com.kampongmalamy.kiosk
```

Builds before 8 Nov 2026 used the package id `com.makanos.station`. Android
sees that as a different app, so it stays installed beside the new one;
uninstall it too (test data only):

```sh
adb uninstall com.makanos.station
```

An APK signed with a different key on the same package is refused with
"App not installed" (adb says `INSTALL_FAILED_UPDATE_INCOMPATIBLE`), and so is
every build from another Mac. Uninstalling drops the app's data, which on a
test outlet is test data only.

With USB debugging on (Settings > About device > tap Build number 7 times,
then System > Developer options > USB debugging) and the kiosk on USB:

```sh
adb devices
adb install -r .data/station/apk/station-<first 8 of commit>[-dirty].apk
adb shell monkey -p com.kampongmalamy.kiosk -c android.intent.category.LAUNCHER 1
```

Without a laptop: copy the APK to the kiosk (USB stick or file transfer), open
it from Files, allow "Install unknown apps" for that app when asked, and tap
Install. That dialog hides the reason for a refusal; adb prints it.

## Kiosk set-up checklist

- Settings > Accessibility > High contrast text: OFF. The iMin Crane 1 at the
  outlet came with it on, and Android then redraws the app's text in its own
  outlined style instead of the kiosk's design.
- Remove the old `com.makanos.station` test app if it is installed (see
  Install on a kiosk).
- Scale cable, once per kiosk: with the app open, unplug and replug the
  scale's USB cable. Android asks whether Makan station may use the USB
  device: tick "Use by default for this USB device" and tap OK. Every later
  replug is then granted with no dialog, so no diner is ever asked.
- Scale, next bowl (hand check at each visit): add a bowl to an order, leave
  it on the plate, put a second soup in the sheet and tap Add to order: the
  kiosk refuses it until the plate reads 0 g. Lift the bowl (the scale shows
  0 or dashes), put the next bowl on: Add to order accepts it.
- USB debugging and wireless debugging: OFF before real customers use the
  kiosk. The iMin's own scanner service (`com.imin.peripherservice`) writes
  every scanned code in full to the system log (`Scan` lines starting
  `Recv::`), and a member's code is their sign-in. We cannot stop that log, so
  nobody may be able to read it. Any log saved from a kiosk goes through
  `grep -v 'Recv::'` first.

## What it needs at run time

The station mints its ids (UUIDv7) from a secure random source. Android's JS
engine (Hermes) has none of its own, so the app hands it Expo's native one
(`expo-crypto`, packages/station/src/cloud-station.tsx and demo-entry.tsx). With no secure source the
station refuses to boot and shows "This station cannot open sales" with the
reason; it never falls back to `Math.random`.
