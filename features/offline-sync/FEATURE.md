# offline-sync

A station keeps selling on what it holds without internet, and its sales reach the office exactly once when it is back (fnb-pos docs/spec/mvp.md, the offline guarantee; the station sync journeys `offline-sync.*`).

- The upload itself is kind-neutral: the station runtime's outbox, the cloud-link seam and the cloud's ingest route. This feature holds the journeys and the recipes that prove them.
- `offline-sync.kiosk-sells-offline`: a kiosk with its cloud link offline still shows the menu it holds and starts an order; once the link is back, its next sync brings the cloud's changes.
- The Stations page's upload facts and the unsynced warning are being shaped in PR 690.
