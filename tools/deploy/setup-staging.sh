#!/bin/sh
# Creates the staging environment (docs/deploy.md "Staging"): the GCP project
# makan-os-test and everything `deploy.sh staging` needs in it. Safe to run
# again: each step skips what already exists, and no secret is ever replaced.
# It never touches live (project makan-os-staging).
#
#   BILLING_ACCOUNT=<id> tools/deploy/setup-staging.sh
#
# Run it from Joel's shell with gcloud signed in as an owner of the billing
# account; `gcloud billing accounts list` shows the id.
set -eu

PROJECT=makan-os-test
SERVICE=makan-cloud
REGION=asia-southeast1
BUCKET=$PROJECT-media
# The member host is held by the group (docs/deploy.md "The staging addresses"), the others are product hosts (deploy.sh).
DOMAINS='km-member.staging.makanos.my km-admin.staging.makanos.my'
BUDGET=18GBP # Joel's ceiling for staging: about RM100 a month
: "${BILLING_ACCOUNT:?set BILLING_ACCOUNT, from gcloud billing accounts list}"

# Every gcloud call names the project, so the shell's default project (live) is never used.
g() { gcloud --project "$PROJECT" --quiet "$@"; }
step() { echo "setup-staging: $1"; }

if ! gcloud projects describe "$PROJECT" >/dev/null 2>&1; then
  step "creating project $PROJECT"
  gcloud projects create "$PROJECT" --name "makan-os staging"
fi
# Linking again counts against the account's project quota and fails once it is full, so link only once.
[ "$(gcloud billing projects describe "$PROJECT" --format 'value(billingEnabled)')" = True ] ||
  gcloud billing projects link "$PROJECT" --billing-account "$BILLING_ACCOUNT" >/dev/null
g services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com billingbudgets.googleapis.com

if ! gcloud billing budgets list --billing-account "$BILLING_ACCOUNT" --billing-project "$PROJECT" --format 'value(displayName)' | grep -qx "$PROJECT"; then
  step "budget $BUDGET a month, alerts at 50, 90 and 100%"
  gcloud billing budgets create --billing-account "$BILLING_ACCOUNT" --billing-project "$PROJECT" --display-name "$PROJECT" \
    --filter-projects "projects/$PROJECT" --budget-amount "$BUDGET" \
    --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0
fi

# Images: deploy.sh pushes one per main commit, so keep only the newest 10.
if ! g artifacts repositories describe makan --location "$REGION" >/dev/null 2>&1; then
  step "image repository"
  g artifacts repositories create makan --repository-format docker --location "$REGION"
fi
policy=$(mktemp)
trap 'rm -f "$policy"' EXIT
printf '%s' '[{"name":"keep-newest-10","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":10}},{"name":"delete-rest","action":{"type":"Delete"},"condition":{"tagState":"any"}}]' >"$policy"
g artifacts repositories set-cleanup-policies makan --location "$REGION" --policy "$policy" --no-dry-run >/dev/null

if ! g storage buckets describe "gs://$BUCKET" >/dev/null 2>&1; then
  step "media bucket"
  g storage buckets create "gs://$BUCKET" --location "$REGION" --uniform-bucket-level-access --public-access-prevention
fi

# The service's own identity.
SA=$SERVICE@$PROJECT.iam.gserviceaccount.com
if ! g iam service-accounts describe "$SA" >/dev/null 2>&1; then
  g iam service-accounts create "$SERVICE" --display-name "makan staging service"
  sleep 30 # a new account takes a few seconds to be grantable
fi
g projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$SA" --role roles/cloudsql.client --condition None >/dev/null
g storage buckets add-iam-policy-binding "gs://$BUCKET" --member "serviceAccount:$SA" --role roles/storage.objectAdmin >/dev/null
# Signed URLs for media: no key file on Cloud Run, so the account signs through IAM.
g iam service-accounts add-iam-policy-binding "$SA" --member "serviceAccount:$SA" --role roles/iam.serviceAccountTokenCreator >/dev/null

# Postgres 16 on the smallest tier (shared core, 0.6 GB, max_connections 25), 10 GB that never grows,
# no backups: staging holds made-up data only, and a lost database is rebuilt by setup and the next deploy.
if ! g sql instances describe "$SERVICE" >/dev/null 2>&1; then
  step "Postgres (takes about 10 minutes)"
  g sql instances create "$SERVICE" --database-version POSTGRES_16 --edition ENTERPRISE --tier db-f1-micro \
    --region "$REGION" --availability-type zonal --storage-type SSD --storage-size 10 --no-storage-auto-increase --no-backup
fi
g sql databases describe makan --instance "$SERVICE" >/dev/null 2>&1 || g sql databases create makan --instance "$SERVICE"

secret() { g secrets describe "$SERVICE-$1" >/dev/null 2>&1; }
create_secret() { g secrets create "$SERVICE-$1" --replication-policy automatic --data-file=- >/dev/null; }
if ! secret database-url; then
  step "database user and its URL"
  DB_PASSWORD=$(openssl rand -hex 24)
  if g sql users list --instance "$SERVICE" --format 'value(name)' | grep -qx makan; then
    g sql users set-password makan --instance "$SERVICE" --password "$DB_PASSWORD"
  else
    g sql users create makan --instance "$SERVICE" --password "$DB_PASSWORD"
  fi
  # The socket form of the URL: postgresSql reads ?host= as a Unix socket.
  printf '%s' "postgres://makan:$DB_PASSWORD@localhost/makan?host=/cloudsql/$PROJECT:$REGION:$SERVICE" | create_secret database-url
fi
# Staging's own keys, never live's: a record identity or card code made here means nothing there.
secret identity-key || openssl rand -hex 32 | tr -d '\n' | create_secret identity-key
secret staff-token || openssl rand -hex 24 | tr -d '\n' | create_secret staff-token
secret ops-token || openssl rand -hex 32 | tr -d '\n' | create_secret ops-token
secret card-code-key || openssl rand -base64 48 | tr -d '\n' | create_secret card-code-key
for s in database-url identity-key staff-token ops-token card-code-key; do
  g secrets add-iam-policy-binding "$SERVICE-$s" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor >/dev/null
done

# deploy.sh reads the service's run.app hosts, so the service must exist before the first deploy: a placeholder image.
if ! g run services describe "$SERVICE" --region "$REGION" >/dev/null 2>&1; then
  step "placeholder service"
  g run deploy "$SERVICE" --region "$REGION" --image us-docker.pkg.dev/cloudrun/container/hello \
    --service-account "$SA" --min-instances 0 --max-instances 1 --no-invoker-iam-check
fi

# CI's deploy identity. GitHub signs in through Workload Identity Federation: the pool admits only
# tokens from this repo (by id, so a renamed or recreated repo of the same name gets nothing) on main. No key exists.
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT" --format 'value(projectNumber)')
REPO_ID=$(gh api repos/joelezraa/makan-os --jq .id)
if ! g iam workload-identity-pools describe github --location global >/dev/null 2>&1; then
  step "Workload Identity pool"
  g iam workload-identity-pools create github --location global --display-name GitHub
fi
if ! g iam workload-identity-pools providers describe makan-os --location global --workload-identity-pool github >/dev/null 2>&1; then
  g iam workload-identity-pools providers create-oidc makan-os --location global --workload-identity-pool github \
    --issuer-uri https://token.actions.githubusercontent.com \
    --attribute-mapping google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref \
    --attribute-condition "assertion.repository_id=='$REPO_ID' && assertion.ref=='refs/heads/main'"
fi
DEPLOYER=makan-deployer@$PROJECT.iam.gserviceaccount.com
if ! g iam service-accounts describe "$DEPLOYER" >/dev/null 2>&1; then
  g iam service-accounts create makan-deployer --display-name "GitHub deploy of main to staging"
  sleep 30
fi
g iam service-accounts add-iam-policy-binding "$DEPLOYER" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID" >/dev/null
# Only what the deploy touches: the image repo, the one service, and acting as its runtime account.
g artifacts repositories add-iam-policy-binding makan --location "$REGION" --member "serviceAccount:$DEPLOYER" --role roles/artifactregistry.writer >/dev/null
g run services add-iam-policy-binding "$SERVICE" --region "$REGION" --member "serviceAccount:$DEPLOYER" --role roles/run.admin >/dev/null
g iam service-accounts add-iam-policy-binding "$SA" --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser >/dev/null

# The addresses. Cloud Run maps one only once the signed-in account has verified makanos.my
# (docs/deploy.md "The staging addresses"); the DNS record it prints goes in makanos.my's DNS at Porkbun.
for DOMAIN in $DOMAINS; do
  if ! g beta run domain-mappings describe --domain "$DOMAIN" --region "$REGION" >/dev/null 2>&1; then
    step "mapping $DOMAIN"
    g beta run domain-mappings create --service "$SERVICE" --domain "$DOMAIN" --region "$REGION" ||
      echo "setup-staging: WARNING $DOMAIN is not mapped yet; verify the domain, then run this again" >&2
  fi
  g beta run domain-mappings describe --domain "$DOMAIN" --region "$REGION" --format 'value(status.resourceRecords)' 2>/dev/null || true
done

echo "setup-staging: done. Provider: projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/makan-os"
