# Deploy: live and staging

Two environments run the same image, built from the repo's `Dockerfile` (the
cloud with the built command center beside it, on a Cloud SQL Postgres 16), in
`asia-southeast1` (Singapore), and one script deploys both:
`tools/deploy/deploy.sh live|staging`.

| | Live | Staging |
| --- | --- | --- |
| Who uses it | Kampong Mala's real members and staff | us, to try main before it goes live |
| GCP project | `makan-os-staging` (named before it went live) | `makan-os-test` |
| Cloud Run service | `makan-staging` | `makan-cloud` |
| Addresses | member.kampongmalamy.com, admin.kampongmalamy.com (load balancer) | km-member.staging.makanos.my, km-admin.staging.makanos.my (domain mappings) |
| Deploys from | the `live` branch, which Joel moves by hand at night | every green push to `main` |
| CI job | `deploy-live` | `deploy-staging` |
| `MAKAN_ENV` | `production` | `staging` |
| Sign-up codes | sent through iSMS | sent nowhere: `123456` works for any phone |
| Data | real | made up only |
| Size | 1 to 4 instances, always on; db-custom-1-3840 with backups | 0 to 1 instance, up only while used; db-f1-micro, no backups |
| Feedback toolkit | only the testers a manager names (Feedback inbox, mode `testers`); nobody by default. At go-live the one tester is Joel (Joel, 24 Nov 2026); a manager adds more from the Feedback inbox | every staff member |

`LIVE_VS_STAGING` in tools/deploy/deploy.test.ts lists every setting in which
deploy.sh's two cases differ, so a difference it does not list fails the test.
The cloud refuses at boot `ONE_TIME_CODE=isms` unless `MAKAN_ENV=production`,
and `ONE_TIME_CODE=staging` when it is (each adapter's `runsIn`,
seams/one-time-code/adapters/index.ts), so a live labelled anything but
production does not start.

Live's project and service keep the names they had when they were meant as a
staging stopgap: renaming a GCP project or a Cloud Run service makes a new one.
ADR 0011 places production in AWS Malaysia (`ap-southeast-5`) for data
residency; live on GCP Singapore holds until that move.

Never point staging at live's data or secrets, nor the other way round. Each
has its own `IDENTITY_KEY_SECRET` and `CARD_CODE_KEY_SECRET`: a record
identity or a card code made in one means nothing in the other.

## Staging

`tools/deploy/setup-staging.sh` creates all of staging from nothing and is
safe to run again: the project, its billing link and a GBP 18 a month budget
(alerts at 50, 90 and 100%), the image repository (newest 10 images kept), the
media bucket, the service account, Postgres 16 on db-f1-micro (10 GB, no
backups), staging's own secrets, a placeholder service, the Workload Identity
pool that admits only `refs/heads/main` of this repo, the deployer and the
domain mappings. It never touches live.

```sh
BILLING_ACCOUNT=<id from gcloud billing accounts list> tools/deploy/setup-staging.sh
tools/deploy/deploy.sh staging   # the first deploy, by hand; after it, every green push to main deploys
```

Sign-up codes: `ONE_TIME_CODE=staging` (seams/one-time-code/adapters/staging.ts)
sends nothing and accepts `123456` for any phone. deploy.sh's smoke fails a
staging revision that sends through anything else, so staging never sends a
real SMS. Use made-up phone numbers only.

Up only while used: `--min-instances 0` with CPU always on while an instance
runs (instance-based billing), so the process dispatcher works and an idle
staging costs only its database. The first request after about 15 idle
minutes waits for a cold start, which includes `migrate`.

Connections: one instance at most, so a rollout runs two revisions, 18
connections (`DB_POOL_MAX` 7 plus `DB_LOCK_CONNECTIONS` 2, each) of
db-f1-micro's 25.

### The staging addresses

Staging lives on our own domain, makanos.my, and splits its hosts the way
live does:

| Host | Serves | Like live's |
| --- | --- | --- |
| km-member.staging.makanos.my | the staging group's customer pages only (join, member page), with no group id in the path | member.kampongmalamy.com |
| km-admin.staging.makanos.my | staff sign-in, the CRM, the API | admin.kampongmalamy.com |

The admin host is a product host: deploy.sh lists it in `STAFF_HOSTS`. The
member host is data, as on live: the staging group holds it (organisation
`add host`), so deploy.sh never lists it. Once a group holds a host, the links
and card QR codes made for it carry that host.

Each is a Cloud Run domain mapping, free, instead of a second load balancer
(about USD 18 a month). makanos.my is registered at Porkbun, and its DNS
records go there.

1. Domain ownership, once: Google Search Console gives a `TXT` record for
   `makanos.my` (`gcloud domains verify makanos.my`, signed in as the account
   that runs setup). Add it and press Verify.
2. Per host, `CNAME <host> ghs.googlehosted.com.`, then run setup-staging.sh
   again: it creates each missing mapping and prints its record. Google
   issues the certificate within about an hour of the record resolving.
3. The member host, once per staging database, with staging's ops token
   (the token goes through a pipe, never the terminal):

```sh
URL=https://km-admin.staging.makanos.my
GROUP=0192d7a0-5e1a-7000-8000-000000057a6e   # STAFF_DEV_GROUP, in staging's STAFF_TOKEN_ENV in tools/deploy/deploy.sh
gcloud secrets versions access latest --secret makan-cloud-ops-token --project makan-os-test \
  | sed 's/^/Authorization: Ops /' \
  | curl -sS -H @- -H 'content-type: application/json' -d '{"host":"km-member.staging.makanos.my"}' \
      "$URL/api/g/$GROUP/organisation/add-host"; echo
```

Until a host is mapped, staging answers on its run.app address
(`gcloud run services describe makan-cloud --project makan-os-test --region asia-southeast1 --format 'value(status.url)'`).

## Live

### Sign-up codes through iSMS

`ONE_TIME_CODE=isms` sends through iSMS (seams/one-time-code/adapters/isms.ts).
deploy.sh sets it, on Joel's go of 2026-11-08, and its smoke fails a revision
that does not send through iSMS. A revision starts only once both secrets below
exist and the service account can read them. It reads:

- `ISMS_USERNAME` and `ISMS_PASSWORD`: secrets, from Secret Manager
  (`makan-staging-isms-username`, `makan-staging-isms-password`), never plain env.
- `SMS_TEMPLATE`, exactly:
  `Your OTP code is {code}. It expires in 10 minutes. Do not share this code with anyone.`
  No `RM0 KampongMala: ` prefix: iSMS adds the brand from the account itself,
  and the cloud refuses a template starting with `RM0`. "10 minutes" must
  match `codeTtlMinutes` in features/crm/domain/values.ts; change both together
  (and the template at iSMS).

- `REACT_TIMEOUT_MS=16000`: a send may take up to 15 s across iSMS's five
  hosts (6 s each for a hung host), and the dispatcher must not cut it short;
  the cloud refuses `ONE_TIME_CODE=isms` with less than 16000.

iSMS answers only the whitelisted IP: the Cloud NAT egress, 35.247.136.43.

```sh
# Asks for each without echoing it, so neither lands in shell history.
read -rs 'ISMS_USER?iSMS username: ' && printf '%s' "$ISMS_USER" | gcloud secrets create makan-staging-isms-username --data-file=-
read -rs 'ISMS_PW?iSMS password: ' && printf '%s' "$ISMS_PW" | gcloud secrets create makan-staging-isms-password --data-file=-
unset ISMS_USER ISMS_PW
for s in isms-username isms-password; do
  gcloud secrets add-iam-policy-binding makan-staging-$s --member serviceAccount:$SA --role roles/secretmanager.secretAccessor
done
```

tools/deploy/deploy.sh sets `ONE_TIME_CODE=isms`, `REACT_TIMEOUT_MS=16000`
and the `SMS_TEMPLATE` above in `--set-env-vars`, and the two secrets in `--set-secrets`.

Rollback to `ONE_TIME_CODE=staging` (sends nothing, accepts `123456`): live
runs as `MAKAN_ENV=production`, which refuses that adapter at boot, so the
rollback also sets `MAKAN_ENV=staging`, and while it holds live runs as
staging: every staff member sees the feedback toolkit and the session tells
pages `staging`. On a branch off `live`, write one commit that sets
`ONE_TIME_CODE=staging` and `MAKAN_ENV=staging` in the `live` case of
tools/deploy/deploy.sh (tools/staging/deploy.sh on a `live` from before the
staging environment) and changes those isms test cases and `LIVE_VS_STAGING`
in deploy.test.ts beside it, then push only that commit to live
(`git push origin <commit>:refs/heads/live`, Deploy, below), so no other main
commit ships; land the same change on main. That push deploys only if live
already runs the live-branch `.github/workflows/ci.yml`; if not, carry the
whole 20 Nov change with it, not ci.yml alone (Deploy, below), or ship the
commit by hand (Deploy, "By hand"). Do not `git revert ebaaf7c4`: later
commits (the iSMS timeouts, the card code key) touch the same lines, so it
conflicts in deploy.sh, deploy.test.ts and this file. To stop sends at once,
roll the running service only, both variables in one update (either alone
fails at boot); this holds until live next moves, whose deploy sets `isms` and
`production` again unless it carries the commit above:

```sh
gcloud run services update makan-staging --project makan-os-staging --region asia-southeast1 --update-env-vars MAKAN_ENV=staging,ONE_TIME_CODE=staging
```

### Online payments through Curlec

The ordering site takes payments through the adapter `ONLINE_PAYMENT` names.
A staging or production cloud refuses the payment emulator at boot, so
deploy.sh sets it in each environment's case, and its smoke fails a revision
that runs another. Both start at `off`: the site takes no payment and says
online payment isn't open yet, and no Curlec secret is read.

To switch an environment on, create its three secrets below, then set
`ONLINE_PAYMENT=curlec` in that environment's case of tools/deploy/deploy.sh;
deploy.sh then mounts the secrets (seams/online-payment/adapters/curlec.ts).
A revision on curlec starts only once the three secrets exist and the service
account can read them:

- `CURLEC_KEY_ID`: the Curlec key id. Live takes only a live key
  (`rzp_live_...`); staging takes a test or a live key.
- `CURLEC_KEY_SECRET`: the secret of that key.
- `CURLEC_WEBHOOK_SECRET`: the secret set on the Curlec dashboard's webhook,
  which posts to `https://<product host>/webhooks/online-payment/curlec`.

Each service reads its own, named `$SERVICE-curlec-...` (the live service
is called `makan-staging`; that is its name, not a mix-up):

| Environment | Project | Service | Key id secret | Key secret secret | Webhook secret |
|---|---|---|---|---|---|
| live | `makan-os-staging` | `makan-staging` | `makan-staging-curlec-key-id` | `makan-staging-curlec-key-secret` | `makan-staging-curlec-webhook-secret` |
| staging | `makan-os-test` | `makan-cloud` | `makan-cloud-curlec-key-id` | `makan-cloud-curlec-key-secret` | `makan-cloud-curlec-webhook-secret` |

The default `REACT_TIMEOUT_MS` (5000)
is enough; the cloud refuses Curlec with less.

```sh
# Live; for staging, SERVICE=makan-cloud and its project. Asks for each without echoing it.
SERVICE=makan-staging
read -rs 'CURLEC_ID?Curlec key id: ' && printf '%s' "$CURLEC_ID" | gcloud secrets create $SERVICE-curlec-key-id --data-file=-
read -rs 'CURLEC_SECRET?Curlec key secret: ' && printf '%s' "$CURLEC_SECRET" | gcloud secrets create $SERVICE-curlec-key-secret --data-file=-
read -rs 'CURLEC_HOOK?Curlec webhook secret: ' && printf '%s' "$CURLEC_HOOK" | gcloud secrets create $SERVICE-curlec-webhook-secret --data-file=-
unset CURLEC_ID CURLEC_SECRET CURLEC_HOOK
for s in curlec-key-id curlec-key-secret curlec-webhook-secret; do
  gcloud secrets add-iam-policy-binding $SERVICE-$s --member serviceAccount:$SA --role roles/secretmanager.secretAccessor
done
```

### Live: once per project

Staging is created by `tools/deploy/setup-staging.sh` instead (Staging, above).

```sh
PROJECT=makan-os-staging
REGION=asia-southeast1
BUCKET=makan-os-staging-media
gcloud config set project $PROJECT
gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com iamcredentials.googleapis.com
gcloud artifacts repositories create makan --repository-format docker --location $REGION
gcloud auth configure-docker $REGION-docker.pkg.dev
gcloud storage buckets create gs://$BUCKET --location $REGION --uniform-bucket-level-access --public-access-prevention

# The service's own identity.
gcloud iam service-accounts create makan-staging
SA=makan-staging@$PROJECT.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT --member serviceAccount:$SA --role roles/cloudsql.client
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member serviceAccount:$SA --role roles/storage.objectAdmin
# Signed URLs for media: no key file on Cloud Run, so the account signs through IAM.
gcloud iam service-accounts add-iam-policy-binding $SA --member serviceAccount:$SA --role roles/iam.serviceAccountTokenCreator

# Postgres.
gcloud sql instances create makan-staging --database-version POSTGRES_16 --edition ENTERPRISE --tier db-custom-1-3840 --region $REGION
gcloud sql databases create makan --instance makan-staging
DB_PASSWORD=$(openssl rand -hex 24)
gcloud sql users create makan --instance makan-staging --password "$DB_PASSWORD"

# Secrets. The socket form of the URL: postgresSql reads ?host= as a Unix socket.
printf '%s' "postgres://makan:$DB_PASSWORD@localhost/makan?host=/cloudsql/$PROJECT:$REGION:makan-staging" \
  | gcloud secrets create makan-staging-database-url --data-file=-
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create makan-staging-identity-key --data-file=-
openssl rand -base64 48 | tr -d '\n' | gcloud secrets create makan-staging-card-code-key --replication-policy automatic --data-file=-
for s in database-url identity-key card-code-key; do
  gcloud secrets add-iam-policy-binding makan-staging-$s --member serviceAccount:$SA --role roles/secretmanager.secretAccessor
done

# CI's deploy identity. GitHub signs in through Workload Identity Federation:
# the pool admits only tokens from this repo (by id, so a renamed or recreated
# repo of the same name gets nothing) on its deploy branch: refs/heads/main when
# this ran, refs/heads/live since 20 Nov 2026 (Deploy, below). No key exists.
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format 'value(projectNumber)')
REPO_ID=$(gh api repos/joelezraa/makan-os --jq .id)
gcloud iam workload-identity-pools create github --location global --display-name GitHub
gcloud iam workload-identity-pools providers create-oidc makan-os --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref \
  --attribute-condition "assertion.repository_id=='$REPO_ID' && assertion.ref=='refs/heads/live'"
gcloud iam service-accounts create makan-deployer --display-name "GitHub deploy of live to makan-staging"
DEPLOYER=makan-deployer@$PROJECT.iam.gserviceaccount.com
gcloud iam service-accounts add-iam-policy-binding $DEPLOYER --role roles/iam.workloadIdentityUser \
  --member principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID
# Only what the deploy touches: the image repo, the one service, and acting as its runtime account.
gcloud artifacts repositories add-iam-policy-binding makan --location $REGION --member serviceAccount:$DEPLOYER --role roles/artifactregistry.writer
gcloud run services add-iam-policy-binding makan-staging --region $REGION --member serviceAccount:$DEPLOYER --role roles/run.admin
gcloud iam service-accounts add-iam-policy-binding $SA --member serviceAccount:$DEPLOYER --role roles/iam.serviceAccountUser
```

`tools/deploy/deploy.sh` reads the service's own run.app hosts for
`PRODUCT_HOSTS`, then adds its `STAFF_HOSTS` (admin.kampongmalamy.com, the
staff's host on the load balancer), so on a new project the service must exist
first: one bootstrap `gcloud run deploy makan-staging` (any image) before the
first `deploy.sh`. The service binding needs it too: run it after that bootstrap.
`.github/workflows/ci.yml` (`deploy-live`) names the provider and
`$DEPLOYER`; change both together.

`IDENTITY_KEY_SECRET` keys every record identity: never rotate it on a
database that holds records.

`CARD_CODE_KEY_SECRET` (at least 32 characters) keys printed card codes:
never replace it in place. A new key goes in as a new secret with
`CARD_CODE_KEY_ID` set to the next id, and the old one stays as
`CARD_CODE_KEY_SECRET_OLD_<id>` until its cards' last day, or printed cards
stop working.

## Deploy

Every green push to `main` deploys staging: CI's `deploy-staging` job runs
`tools/deploy/deploy.sh staging`. Merging to `main` never deploys live.

Live runs what the `live` branch holds (Joel, 20 Nov 2026: live stays on
`892dc3dc` until he moves it). Every push to `live` that passes the gate
deploys itself: CI's `deploy-live` job runs `tools/deploy/deploy.sh live`. In
each environment one deploy runs at a time, the newest push winning. Moving
live is Joel's call, one line: `git push origin <commit>:refs/heads/live`.

GitHub runs the workflow of the pushed commit, so a push to `live` deploys only
when that commit's `.github/workflows/ci.yml` has the `deploy-live` job.
`892dc3dc` predates it: its ci.yml runs only on `main`, and
tools/gate/src/gate.test.ts there expects that, so a commit built on it
deploys nothing unless it carries this whole change, not ci.yml alone. Until
`live` holds such a commit, ship by hand ("By hand", below).

Before the first deploy from `live`, live's deploy identity pool must admit
that branch: its provider was created for `refs/heads/main`, so a deploy from
`live` fails at sign-in until the provider's condition names
`refs/heads/live` instead. A push to `main` cannot reach live either way:
`deploy-live` never runs on main, and staging's pool is in its own project.

```sh
REPO_ID=$(gh api repos/joelezraa/makan-os --jq .id)
gcloud iam workload-identity-pools providers update-oidc makan-os --project makan-os-staging --location global --workload-identity-pool github \
  --attribute-condition "assertion.repository_id=='$REPO_ID' && assertion.ref=='refs/heads/live'"
```

The script builds the image of HEAD (linux/amd64), pushes
it to `$REGION-docker.pkg.dev/$PROJECT/makan/cloud:<short sha>`, rolls
the environment's service onto it with the service's flags, env and secrets, then fails
unless the newest revision is ready, takes all traffic, runs that image as
the environment's `MAKAN_ENV` (live `production`, staging `staging`) with
`PRODUCT_HOSTS` set (and `TRUSTED_PROXY_ADDRESSES` on live,
behind its load balancer), sends sign-up codes where that environment does
(live through iSMS, staging nowhere), and `/sign-in`
and `/api/health` answer 200 (the health route answers 200 only while the
database answers: `healthProbe` in packages/cloud/src/main.ts).

Each image also holds the command center's `/assets` of the last 5 builds, so
a tab still open on an older build finds its page files after a deploy:
`tools/deploy/previous-assets.sh` copies the serving image's assets before
the build, and `tools/deploy/keep-assets.sh` keeps them in the new one. If
the serving image cannot be read, the deploy goes on with a warning and only
its own assets; such a tab then loads the page once more and gets the new build
(`reloadOnFailure` in packages/command-center/src/kit/boundary.tsx).

By hand, from a clean checkout of the commit to ship, with Docker running and
gcloud signed in to an account that may deploy:

```sh
tools/deploy/deploy.sh staging   # or live
```

The image is built where the script runs and pushed, so Cloud Build needs no role.

Live runs one to four instances (`--min-instances 1 --max-instances 4`), always on
with CPU: the process dispatcher polls every 3 s. Nothing lives in one
instance's memory that another needs: the per-IP limits count in Postgres, a
group's dispatcher run holds a Postgres advisory lock, and a command retried
under its id is answered from its receipt in Postgres, so instances share the load
and one that dies leaves nothing behind.

Connections: each instance opens at most `DB_POOL_MAX` (7) work connections
and `DB_LOCK_CONNECTIONS` (2) lock connections, 9 in all. Cloud Run's
max-instances counts per revision, so a rollout can briefly run 4 old and 4 new
instances: 72 connections. The database tier (db-custom-1-3840,
max_connections 100, about 95 usable) keeps about 23 free for migrations, a
restore or an admin session. Raise either cap, or max-instances, only with
that sum in view.

Time limits: Postgres stops a work connection's statement after
`DB_STATEMENT_TIMEOUT_MS` (15 s), its wait for a lock after
`DB_LOCK_TIMEOUT_MS` (10 s), and a transaction left open and idle after
`DB_IDLE_IN_TRANSACTION_TIMEOUT_MS` (30 s), so one stuck save cannot hold
every later save of its group. The caller gets the error and retries under
the same command id. Migrations, projection rebuilds, index builds and the
lock connections run without them (`TimeLimits` in
packages/cloud/src/store/pg-store.ts). To turn one off, set it to 0 in
tools/deploy/deploy.sh and deploy; no code changes.

The cloud migrates the database itself at start.

## Rollback

Roll back by deploying the older commit again, from a clean checkout with the
same access as a deploy:

```sh
tools/deploy/rollback.sh live <commit>   # or staging
```

It checks the commit out in a temporary worktree and runs this checkout's
`tools/deploy/deploy.sh` there, so the image is that commit and the flags are
today's. Never roll back by moving traffic to an existing revision ("Manage
traffic" in the console, `gcloud run services update-traffic`): the cloud
orders revisions by when each first started, and an older one given traffic
again rebuilds no projection, so it serves rows the newer revision built and
leaves its own writes queued. `/api/health` then answers
`revision: 'older', status: 'degraded'`, and the instance logs
`older revision serving` once a minute. A redeploy is a new revision, the
newest, and rebuilds each projection to its definition at start.

`rollback.sh` refuses a commit without
`packages/cloud/src/store/0010-rebuild-beside-live-rows.sql`: such a revision
predates projection stores and would read and write rows under each
projection's plain name, which newer revisions retired or swept. Roll forward
with a fix instead.

## Restore the database

A restore from a Cloud SQL backup brings back every group's events as they
stood when the backup was taken. Sales that reached the cloud after it are
gone from the cloud but still on the kiosks, which never delete an event
(V11). A kiosk sends a stream again only from where the cloud answers it
holds that stream, so the cloud has to tell every kiosk it was restored. The
store restore number does that (tools/tla/station-upload, finding 2): every
upload and pull answer names it, and a kiosk that sees a higher one than
before checks every one of its streams against the cloud again.

1. Restore the backup and let the cloud serve again (it migrates at start).
2. Before anything else, raise the store restore number, once:

   ```sh
   curl -sS -X POST -H "Authorization: Ops $OPS_TOKEN" https://admin.kampongmalamy.com/api/ops/store-restore-number
   ```

   It answers `{ "storeRestoreNumber": <n> }`. A raise sets the later of one
   past the held value and the time in milliseconds, so it is never one a
   copy since restored away has already named. Running it twice only raises
   it again, which costs every kiosk one more check of its streams.
3. Raise every restored station's epoch counter by 10 before any station is
   bound again (fnb-pos `station-stream-epoch.md` 10.4).

Within a pull (30 s) of the raise, each kiosk that is online sends what the
restore lost. A kiosk that is offline does it when it next reaches the cloud.

## First staff account

A group's first account is its owner (staff roles R13), added once with the
ops token; every later account is added by an owner (no staff page yet).
Live mounts no staff dev token: the cloud refuses to
start with one there (packages/cloud/src/main.ts `devTokenRefusal`).

On live, for a group with no owner yet (Kampong Mala's managers became its
owners with migration 16, so only a new group needs this). The token and the
password go through pipes, never the terminal or shell history:

```sh
URL=https://admin.kampongmalamy.com
GROUP=<group id>
read -rs PASSWORD   # the owner's password, 12 characters or more
printf '%s' "$PASSWORD" | jq -Rs --arg email '<email>' '{email: $email, password: .}' \
  | curl -sS -H @<(gcloud secrets versions access latest --secret makan-staging-ops-token --project makan-os-staging | sed 's/^/Authorization: Ops /') \
      -H 'content-type: application/json' --data-binary @- "$URL/api/g/$GROUP/staff-accounts/first-owner"; echo
```

It answers 201 with the account, or 409 `group has an owner`. Then sign in at
https://admin.kampongmalamy.com/sign-in.

On live an owner adds the others with their sign-in session cookie (the
cloud reads a Bearer token only as the dev token, so `pos staff add` cannot
take a live session). Both passwords go through pipes; the cookie stays in a
private temporary file:

```sh
URL=https://admin.kampongmalamy.com
GROUP=<group id>
JAR=$(mktemp -d)/cookies
read -rs PASSWORD   # the owner's own password
printf '%s' "$PASSWORD" | jq -Rs --arg email '<owner email>' '{email: $email, password: .}' \
  | curl -sS -c "$JAR" -o /dev/null -w '%{http_code}\n' -H 'content-type: application/json' --data-binary @- "$URL/api/auth/sign-in"
read -rs PASSWORD   # the new account's password, 12 characters or more
printf '%s' "$PASSWORD" | jq -Rs --arg email '<email>' '{email: $email, password: ., role: "owner"}' \
  | curl -sS -b "$JAR" -H 'content-type: application/json' --data-binary @- "$URL/api/g/$GROUP/staff-accounts"; echo
rm -r "$(dirname "$JAR")"; unset PASSWORD
```

Sign-in answers 200; the add answers 201 with the account, or 409 `email
taken`. For an outlet manager the body is
`{email, password, role: "outlet-manager", outletIds: ["<id>", ...]}`;
`$URL/api/g/$GROUP/staff-accounts/password` with `{email, password}` resets a
forgotten password and ends that account's sessions.

On staging the dev token (an owner of staging's group, `STAFF_DEV_GROUP` in
staging's line of tools/deploy/deploy.sh) drives the CLI:

```sh
URL=https://km-admin.staging.makanos.my
POS_SESSION=$(gcloud secrets versions access latest --secret makan-cloud-staff-token --project makan-os-test) \
POS_GROUP=0192d7a0-5e1a-7000-8000-000000057a6e \
POS_STAFF_PASSWORD=<password> pnpm pos --cloud $URL staff add --email <email> --role owner
```

`--role outlet-manager --outlet-ids <id>,...` adds an outlet manager instead.
Without `POS_STAFF_PASSWORD`, `staff add` asks for the password twice at a
terminal, echoing nothing; `staff set-password --email <email>` (an owner's
session) resets a forgotten one and ends that account's sessions.

## Raising the password cost

A sign-in with the right password whose stored hash is below the cost the
cloud hashes at (`PASSWORD_COST`, packages/cloud/src/auth/staff-accounts.ts)
stores the password hashed again at that cost. Its sessions stay open and no
reset is logged. So raising `PASSWORD_COST` locks no one out: each account
moves to the new cost at its next sign-in.

The refusal floor (`PASSWORD_FLOOR`, the least cost a staging or production
cloud signs in at) is another matter. An account that never signs in is never
re-hashed, and once the floor rises above its hash it can never sign in again.
Before the floor moves, count on staging and on live the accounts still below
the new floor, with its N, r and p set on the three `\set` lines. Only Joel
runs it (live is Joel's call; agents have no access to it). The query only
reads, and gives two numbers: live accounts, and ended ones. An ended account
cannot sign in, but the store sets `ended_at` to whatever the staff list holds
(`keepStaffAccounts`, packages/cloud/src/store/pg-store.ts), so an account the
staff list holds again comes back with its old hash, locked out once the floor
is above it.

```sql
\set N 131072
\set r 8
\set p 1
begin transaction read only;
select count(*) filter (where ended_at is null) as live_below_the_floor,
       count(*) filter (where ended_at is not null) as ended_below_the_floor
  from staff_accounts
 where case when password_hash ~ '^scrypt\$[1-9][0-9]{0,9}\$[1-9][0-9]{0,9}\$[1-9][0-9]{0,9}\$'
            then split_part(password_hash, '$', 2)::bigint < :N
              or split_part(password_hash, '$', 3)::bigint < :r
              or split_part(password_hash, '$', 4)::bigint < :p
            else true end;
rollback;
```

Each live account it counts needs a password reset (`staff set-password`,
above) before the floor moves. An ended one cannot be reset while it is ended:
note them, and reset each one the staff list holds again. Raise the floor only
when the live count is 0 on staging and on live.

## Startup

The cloud opens its port only after `migrate` has rebuilt every changed
projection and swapped it in (packages/cloud/src/main.ts: `buildCloud` awaits
`store.migrate()`, then `serveCloud` listens), so Cloud Run sends a revision
traffic only after its swap. deploy.sh sets a TCP startup probe on 8080 of
10 s x 360 tries: an hour. Measured on a local copy, a start rebuilding three
projections over 402k events (100k members) took about 63 s, about 6.5k events
a second; taking Cloud Run with db-custom-1-3840 as 3x slower, an hour holds 3x
the rebuild of about 2.5M events, about 600k members. Raise failureThreshold
before the group nears that. Never point a probe at /api/health.
