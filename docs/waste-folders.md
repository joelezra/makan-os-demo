# Waste folders

The layout a reader of the media store can rely on for waste: one folder per
waste record, holding its photos on the scale and an `entry.json` that says
what the record now says. It is written for a later reader, such as an agent
that checks waste photos or estimates how ingredients are used, so that
reader needs the folders and nothing else. The event log stays the record;
a folder is a copy of it, written again each time the record changes.

Layout version: 1 (`WASTE_FOLDER_LAYOUT`, features/wms/domain/waste-filing.ts).
A reader refuses a folder whose `entry.json` names a version it does not know.

## Where

```
<groupId>/wms/stock/<stockLocationId>/<day>/waste/<movementId>/
  entry.json
  photo-1.jpg
  photo-2.jpg
  ...
```

- `groupId`, `stockLocationId` and `movementId` are the UUIDs the events use.
- `day` is the calendar date the waste was thrown away (YYYY-MM-DD), the
  record's `day`, not the moment it was written.
- `photo-<n>.<ext>` are the photos of the waste on the scale, numbered from 1
  in the order the stock phone took them, each keeping its own extension
  (`jpg`, `png` or `webp`).

So one stock location's night is one folder per record under
`<stockLocationId>/<day>/waste/`, and a month is 28 to 31 day folders.

The objects live in the media store the cloud already runs (`MEDIA_STORE`:
`gcs` in staging and production, a private bucket; `disk` locally). Nothing
is public: a reader reads with the bucket's own credentials or a signed link.
A photo's first copy stays where the phone sent it,
`<groupId>/wms/<mediaId>`; the folder holds a copy, made inside the store.

## entry.json

UTF-8, two-space indented, ending in a newline. Its schema is `WasteEntryFile`
in features/wms/domain/waste-filing.ts; the fields:

| Field | What it holds |
|---|---|
| `layout` | `1` |
| `groupId` | the group |
| `movementId` | the waste record's id, also the folder's name |
| `stockLocation` | `{ stockLocationId, name }`, the name as it now stands |
| `outletId` | the outlet the stock location belongs to, or null for a warehouse |
| `trading` | `live` or `test` (only live waste is filed today) |
| `day` | the day it was thrown away |
| `stockItem` | `{ stockItemId, code, name }` |
| `reason` | `{ key, name }`, from the group's waste reasons |
| `baseUnit` | `gram`, `millilitre` or `piece` |
| `quantity` | `{ logged, now }` in base units: as the phone logged it, and as it stands after any correction |
| `costSen` | `{ logged, now }` in sen, at the stock location's weighted average cost when it left |
| `recordedBy` | who logged it: a stock phone `{ kind: "device", stationId }`, or staff `{ kind: "staff", staffId, role }` |
| `recordedAt` | when it was logged (ISO 8601 with offset) |
| `photos` | `[{ file, mediaId }]`, each file in this folder and the medium it was copied from |
| `corrections` | `[{ correctionId, baseUnits, reason, by, at }]`, oldest first |
| `signedOff` | `{ by, at }` once a manager signed it off, else null; null again when a correction after the sign-off reopened it |
| `earlierSignOffs` | `[{ by, at, reopenedBy }]`, oldest first: each sign-off a later correction (`reopenedBy`, its id) reopened |
| `eventIds` | every event behind the record, oldest first, to find them in the log |

No person's name, phone number or other personal data is in a folder: people
appear only as ids.

## When it is written

The `file-waste` process writes a folder when the waste is recorded, when it
is corrected and when it is signed off, each time from the `waste-records`
row as it then stands, so a late or repeated run writes the same folder. The
photos are copied first and `entry.json` last: a folder with an `entry.json`
has every photo it names. Each run records `waste filing recorded` with
`filed` (and the number of photos) or `not filed` and the fault:
`photo missing`, `store failed` or `timed out`. The next change to the
record writes the folder again.

## Reading it

To read a night: list `<groupId>/wms/stock/<stockLocationId>/<day>/waste/`,
then read each `entry.json`. To check a photo against its record, read
`quantity.now` and `baseUnit` beside the photo files. To follow a record into
the log, look up its `eventIds`.
