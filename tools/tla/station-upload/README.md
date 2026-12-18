# Station upload: a TLA+ model of the outbox and the cloud's ingest

`StationUpload.tla` models one kiosk's cloud outbox (fnb-pos `docs/spec/station-stream-epoch.md` 3.3 and 10.6, not built yet) against the cloud's ingest route as built (`packages/cloud/src/http/ingest.ts` `streamIngest`, `packages/cloud/src/store/pg-store.ts` `ingest` and `keepAside`, the organisation decider's `keep stream events aside`).

Each cloud transaction is one atomic step. Setting an append aside takes two (the keep-aside command, then `store.keepAside`, which moves the cursor), so a handler can crash, a second handler can take the same resend, or the database can be restored between them.

## What the model lets go wrong

- the network loses an upload or an answer;
- the station resends at any time, so the same upload can be handled by two cloud handlers at once;
- a cloud handler dies between any two transactions, without an answer;
- the station restarts: it keeps its store and its record of what the cloud acknowledged, and forgets everything else;
- the cloud is restored from a backup taken at any earlier moment (10.4);
- the station resets (a new series) at any moment, with its closed series still draining;
- an append that does not fit its binding, and the safety stop with the owner's resume (10.9).

Faults are bounded per run (`MaxFaults`). Not modelled: a copied store (a clash), the 7-day end of an upload-only login, the test outlet's wipe.

## The promises, in plain English

| Id | Promise | TLA+ |
|---|---|---|
| I0 | With one device per stream, the cloud never answers "sequence held by another event". | `NoClash` |
| I1 | No sale is booked twice. | `NoDoubleBooking` |
| I2 | The cloud books only what the station wrote, at the sequence it wrote it. | `OnlySold` |
| I3 | An append that does not fit is never booked; one that fits is never kept aside. | `MisfitsNeverBooked` |
| I4 | Every sequence up to the cloud's cursor is booked or kept aside, and nothing past it is booked. | `CursorCovers` |
| I5 | Half an append never lands: all of its events are booked or none is. | `WholeAppendsBooked` |
| I6 | An append is kept aside under one id, for its first event, and counts once toward the safety stop. | `WholeAppendsKept` |
| I7 | Until the cloud is restored, the station never believes the cloud holds more than it does. | `AckedBelowCursor` |
| I8 | The station's acknowledged record never moves back. | `AckedNeverBack` |
| L1 | Every sale the station writes ends up booked (or kept aside, if it does not fit), and the station knows it. | `AllLand` |

## Results

| Model | What it checks | Result |
|---|---|---|
| `MCStationUpload.cfg` | I0 to I8; two appends that fit, one that does not, a reset; batches of 2; two handlers | no violation in 39,000 random behaviours (TLC `-simulate`, depth 80); the full state space was too large to finish here |
| `MCLongAppend.cfg` | the same, with an append longer than a batch | **I6 and I5 fail**: finding 1 |
| `MCLive.cfg` | I0 to I8 and L1, every behaviour, one handler | **L1 fails**: finding 2 |
| `MCLiveFixed.cfg` | the same with the proposed fix to finding 2 | no violation: 3,543,575 distinct states, every behaviour, 15 min on 3 cores |

### Finding 1: an append cut by the outbox lands in halves

`streamIngest` withholds the last append of an upload while `unsent > 0`, but only when the upload holds two appends or more. An upload that holds the start of one append alone books that start (I5) or, if it does not fit, keeps it aside under its own id and counts it toward the safety stop, and then does the same to the rest (I6). This needs an append longer than one upload, which nothing in the station stops today: no store or command limit holds an append to `MAX_INGEST_EVENTS`.

Fixed (docs/decisions/platform-and-stations.md, 2026-12-16): an append holds at most `MOST_EVENTS_IN_AN_APPEND` events, one upload's, and every station event store refuses a longer one with `AppendTooLarge`. `MCStationUpload.cfg` is the model under that cap (every append fits a batch); `MCLongAppend.cfg` keeps the counterexample. The store contract's case "takes an append of 200 events ... refuses one of 201" was red before the fix.

### Finding 2: after a restore, the station may never resend a closed series

The trace: the kiosk resets to series 2, drains series 1, and the cloud acknowledges it; the cloud is then restored to a backup from before that upload. Series 2's next answers are never below the kiosk's record (it had sent nothing on series 2 before the restore), so 10.6's "an answer below the record probes every stream" never fires, and the lost tail of series 1 waits for the kiosk's next boot. A second trace does the same with the current series alone: the kiosk sold, the cloud acknowledged, the cloud was restored, and the kiosk sells nothing more that day.

The fix the model checks (`ProbeOnRestore`): every answer and every down-sync pull names the cloud's store restore number, which the restore runbook raises; a kiosk that sees a higher restore number probes every series, and ignores an upload answer of a lower one.

Fixed on the cloud's side (docs/decisions/platform-and-stations.md, 2026-12-16): the ingest and pull answers carry `storeRestoreNumber`, and `POST /api/ops/store-restore-number` (docs/deploy.md, "Restore the database") raises it. The station's half, probing on a higher restore number, belongs to the outbox, which is not built yet. The ingest test "names the store restore number in every upload and pull answer" was red before the fix.

## Running it

TLC 1.8 (`tla2tools.jar` from github.com/tlaplus/tlaplus releases), Java 11 or later:

```
java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -workers auto -deadlock -config MCLive.cfg MCStationUpload
java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -simulate num=200000 -depth 80 -workers auto -deadlock -config MCStationUpload.cfg MCStationUpload
```

`-deadlock` turns off TLC's deadlock check: a kiosk that has sold its whole plan and sent it all has nothing left to do.
