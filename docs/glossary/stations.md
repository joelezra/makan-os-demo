# Stations

The station platform: pairing a device, its binding, its outbox and sync. Station kinds and bindings are named in organisation.md today; lane 10 adds its names here.

## Terms

| Term | Meaning |
|---|---|
| pairing | Setting up a new device as a station: a manager scans its pairing QR onto a station, then the device takes its series |
| pairing QR | The QR a device with no binding shows, made from a secret it keeps (CONTEXT). Never set-up code or bind code |
| claim | The device's call that takes its binding with its pairing secret (`POST /api/station/claim`, `ClaimRequest`, `ClaimAnswer`, `ClaimedBinding`, and `claimHash` on `station bound`). Station sense only: a member collects a reward, and a token is reserved |
| outbox | A station's events waiting to reach the cloud |
| series | See shared.md |
| claim | Only this device step: a device that shows a pairing QR asks the cloud for its binding with its secret (`POST /api/station/claim`), and takes the series a manager's scan started (`take series`) |
| pairing QR | The QR a device with no binding shows: only the hash of its secret, never a group, station or address |

## Claim answers

What `POST /api/station/claim` answers (`ClaimAnswer`). These are answers on the wire, not refusals: the route records no refusal.

| Answer | When |
|---|---|
| `waiting` | No scan holds the pairing QR yet, the same as for a secret nobody made |
| `bound` | A scan in the last 15 minutes bound it: the binding, a kiosk's or KDS's at its outlet, a stock phone's at its stock location (`stockLocationId`, `stockLocationName`, no reporting hour) |
| `pairing QR not valid` | The QR was claimed by another login, or scanned more than 15 minutes ago: the device shows a new one |
| `too many tries` | Past 1,200 claims from one address in 10 minutes, with when to ask again |

No feature yet. Its first shape PR adds a `## Feature` section here.

## Claim route answers

The route's answers to a device, on the wire as `ClaimAnswer.claim`; not refusal events.

| Answer | Meaning |
|---|---|
| `waiting` | No scan holds the device's hash yet (the same answer for a hash nobody made) |
| `bound` | A scan in the last 15 minutes bound it: the answer carries the binding, and the secret is spent |
| `pairing QR not valid` | The hash was taken already or bound too long ago: the device shows a new pairing QR |
| `too many tries` | Past the address's limit, with when to ask again |

`ClaimedBinding` is split by station kind: an unattended station or KDS display carries `outletId`, `outletName` and `reportingHour`; a stock station carries `stockLocationId` and `stockLocationName` instead, since a warehouse day is a calendar date with no reporting hour.
