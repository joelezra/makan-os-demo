# feedback

Staff and testers send feedback while they use makan-os: a bug, an idea or a
blocker, from whatever screen is in front of them. A manager reads it in the
Feedback inbox, answers, moves it along, and sends it to GitHub as an issue.

## Who sees the toolkit

The toolkit is a floating pill over every page: staff pages, and the
customer pages (join, member, voucher station) when the browser also holds a
staff session. A browser with no staff session never loads its code: the
command center's layer gate (`ui/index.ts`, `layer`) asks for the session
first and imports the toolkit only when `toolkitShows` (domain/values.ts)
says yes. The kit's `Layers` asks only when staff signed in on this browser
(`staffSignedInHere`, kit/api.ts), so a customer's phone never asks.

`set feedback toolkit` sets the group's mode; the session tells the page
where the cloud runs (MAKAN_ENV):

| mode | local, staging | test, production |
|---|---|---|
| `environment` (the default) | every staff member | nobody |
| `testers` | every staff member | the staff named with `add feedback tester` |
| `off` | nobody | nobody |

Before the pilot, a manager sets `off` (or leaves production on
`environment`); the code stays. The decider refuses `give feedback` only when
the mode is `off`: it cannot tell the environment, so the page applies the
rest.

## What an item carries

- The tester's words (required) and the kind: bug, idea, blocker.
- Up to three media: a marked-up screenshot (PNG, up to 5 MB), a screen
  recording with the microphone (WebM or MP4, up to 3 minutes and 100 MB),
  or, where a browser cannot record its screen (phones, tablets), a
  screenshot and a voice note (up to 2 minutes).
- Context the toolkit reads without asking: the path (query reduced to
  `SAFE_QUERY_KEYS`), who sent it (from the actor, never the body), the
  browser and viewport, app version, language, market, the browser's clock;
  the last 30 steps (navigations, clicks on buttons and links by their
  accessible name, commands sent by name); console errors, uncaught errors and
  failed requests (status 400 or more, or no answer) of the last five minutes.
  It never reads a field's value; every recorded text goes through `scrub`
  (emails and runs of six or more digits taken out).

## Media

The bytes never enter the log. The manifest declares `media` (contracts
kit/media.ts) and the cloud mounts, for every feature that does:

- `POST /api/g/:group/feedback/media/:slot`: the browser streams the raw
  bytes through the cloud, which checks the declared type against the slot,
  the first bytes against the type, and stops past the slot's size. Streaming
  through the cloud, rather than a signed upload URL, keeps one place that
  enforces type and size whatever the browser claims.
- `GET /api/g/:group/feedback/media/:mediaId`: managers only. The disk and
  emulator stores answer the bytes; Google Cloud Storage answers a V4 signed
  URL valid five minutes (`MEDIA_LINK_SECONDS`), and the cloud redirects.

The store is the `media store` seam, picked with `MEDIA_STORE`:

| adapter | settings | where |
|---|---|---|
| `emulator` | none | local and test (default there); memory, gone on restart |
| `disk` | `MEDIA_DIR` (default `.data/media`) | default in staging and production until a bucket exists |
| `gcs` | `MEDIA_BUCKET`, `GCS_PROJECT` (optional) | staging and production once GCP is set up |

### Setting up the bucket (GCP)

1. A private bucket per environment, for example `makan-feedback-staging`,
   in the cloud's region, uniform bucket-level access on, public access
   prevention enforced.
2. A lifecycle rule: delete objects whose age is 90 days
   (`{"rule":[{"action":{"type":"Delete"},"condition":{"age":90}}]}`, applied
   with `gcloud storage buckets update gs://<bucket> --lifecycle-file=<file>`).
3. The cloud's service account gets `roles/storage.objectAdmin` on the bucket,
   and `roles/iam.serviceAccountTokenCreator` on itself: on Cloud Run there
   is no key file, so signing a URL goes through the IAM signBlob API.
4. The cloud's environment: `MEDIA_STORE=gcs`, `MEDIA_BUCKET=<bucket>`.

## GitHub

`send feedback to github` asks for an issue; the `open-github-issue`
process writes it (`issueFor`: words, kind, path, app version, browser,
the last steps and the problems, a link back to the inbox item; no media and
nothing about the sender but their role) and the `issue tracker` seam opens
it, picked with `ISSUE_TRACKER`:

| adapter | settings |
|---|---|
| `emulator` | local and test (default there) |
| `off` | none; default in staging and production: every request is `not configured` |
| `github` | `GITHUB_TOKEN`, `APP_URL` (the app's address, for the link back), `GITHUB_REPOSITORY` (default `joelezra/makan-os`) |

The token is a fine-grained personal access token with access to the one
repository and the permission Issues: read and write.

## Words

An *item* is one piece of feedback. Its *status* is new, seen, in progress,
sent to GitHub (set only when the issue opened), fixed or won't do. A
*tester* is a staff member a manager named, who sees the toolkit in
production when the mode is `testers`.
