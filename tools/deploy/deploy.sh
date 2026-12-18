#!/bin/sh
# Builds the image of HEAD, pushes it and rolls one environment's service onto
# it, then checks the service answers on the new image (docs/deploy.md).
#
#   deploy.sh live      makan-staging in project makan-os-staging: real members, iSMS, MAKAN_ENV=production.
#                       CI's deploy-live job, on every green push to the live branch.
#   deploy.sh staging   makan-cloud in project makan-os-test: made-up data, code 123456, MAKAN_ENV=staging.
#                       CI's deploy-staging job, on every green push to main.
#
# Both run this one script, so every main commit proves the deploy that live
# runs later. A person runs it from a clean checkout with Docker and gcloud
# signed in (docs/deploy.md "Deploy").
set -eu

REGION=asia-southeast1
case ${1-} in
  live)
    PROJECT=makan-os-staging
    SERVICE=makan-staging
    MAKAN_ENV=production
    # No staff dev token: staff sign in with their own accounts, and the cloud refuses to start with one here
    # (packages/cloud/src/main.ts devTokenRefusal). The group's first owner is added once with OPS_TOKEN (docs/deploy.md).
    STAFF_TOKEN_ENV=
    STAFF_TOKEN_SECRET=
    # The product's hosts on the load balancer (staff sign-in, the CRM, the API). A group's own host
    # (member.kampongmalamy.com) is never listed: it is held, not the product (packages/cloud/src/http/hosts.ts).
    STAFF_HOSTS=admin.kampongmalamy.com
    LB_IP=35.244.149.130 # makan-public-ip, the load balancer of the groups' own hosts: it appends itself to X-Forwarded-For
    PROXY_ENV="@TRUSTED_PROXY_ADDRESSES=$LB_IP"
    # Always on, CPU too: the process dispatcher polls every 3 s. iSMS answers only the Cloud NAT egress behind makan-vpc.
    SCALE='--min-instances 1 --max-instances 4 --no-cpu-throttling'
    NETWORK='--network makan-vpc --subnet makan-egress --vpc-egress all-traffic'
    ONE_TIME_CODE=isms
    OTC_ENV='@REACT_TIMEOUT_MS=16000@SMS_TEMPLATE=Your OTP code is {code}. It expires in 10 minutes. Do not share this code with anyone.'
    OTC_SECRETS=",ISMS_USERNAME=$SERVICE-isms-username:latest,ISMS_PASSWORD=$SERVICE-isms-password:latest"
    # The ordering site's payments: off takes none and needs no secret; curlec once its three secrets exist
    # (docs/deploy.md "Online payments through Curlec"). Live takes only a live Curlec key.
    ONLINE_PAYMENT=off
    ;;
  staging)
    PROJECT=makan-os-test
    SERVICE=makan-cloud
    MAKAN_ENV=staging
    # The staff dev token, an owner of this one group, for the CLI against made-up data; keep the group fixed.
    STAFF_TOKEN_ENV=@STAFF_DEV_GROUP=0192d7a0-5e1a-7000-8000-000000057a6e@STAFF_DEV_ID=0192d7a0-5e1a-7000-8000-000000057a6f
    STAFF_TOKEN_SECRET=",STAFF_DEV_TOKEN=$SERVICE-staff-token:latest"
    # Our own domain, Cloud Run domain mappings, no load balancer. As on live, km-admin is the staff's host and
    # km-member.staging.makanos.my is held by the group (organisation add-host), so it is never listed.
    STAFF_HOSTS=km-admin.staging.makanos.my
    PROXY_ENV=
    # Up only while used: an instance runs, dispatcher included, until about 15 minutes after its last request.
    # One instance, so a rollout's two revisions open at most 18 of the database's 25 connections.
    SCALE='--min-instances 0 --max-instances 1 --no-cpu-throttling'
    NETWORK=
    # Sends nothing and accepts 123456 for any phone (seams/one-time-code/adapters/staging.ts). Never iSMS.
    ONE_TIME_CODE=staging
    OTC_ENV=
    OTC_SECRETS=
    # The ordering site's payments: off takes none and needs no secret; curlec once its three secrets exist
    # (docs/deploy.md "Online payments through Curlec"). Staging takes a test or a live Curlec key.
    ONLINE_PAYMENT=off
    ;;
  *)
    echo "usage: tools/deploy/deploy.sh live|staging" >&2
    exit 2
    ;;
esac
case $ONLINE_PAYMENT in
  off) PAY_SECRETS= ;;
  curlec) PAY_SECRETS=",CURLEC_KEY_ID=$SERVICE-curlec-key-id:latest,CURLEC_KEY_SECRET=$SERVICE-curlec-key-secret:latest,CURLEC_WEBHOOK_SECRET=$SERVICE-curlec-webhook-secret:latest" ;;
  *) echo "deploy: ONLINE_PAYMENT is off or curlec, not '$ONLINE_PAYMENT'" >&2; exit 2 ;;
esac
BUCKET=$PROJECT-media
SA=$SERVICE@$PROJECT.iam.gserviceaccount.com
IMAGE=$REGION-docker.pkg.dev/$PROJECT/makan/cloud:$(git rev-parse --short HEAD)

[ -z "$(git status --porcelain)" ] || { echo "deploy: working tree not clean; $IMAGE would not be HEAD" >&2; exit 1; }
# Beside this script, not in the checkout: rollback.sh runs it in an older commit's tree.
"$(dirname "$0")/previous-assets.sh" $PROJECT $REGION $SERVICE
# The product's own hosts, for PRODUCT_HOSTS: every hostname Cloud Run serves the
# service on (two run.app addresses), read from the service so staff on either
# one are not refused, then STAFF_HOSTS.
run_hosts=$(gcloud run services describe $SERVICE --project $PROJECT --region $REGION \
  --format 'value(metadata.annotations."run.googleapis.com/urls")' | tr -d '[]" ' | sed 's|https://||g')
case $run_hosts in *.run.app,*.run.app) ;; *) echo "deploy: expected the service's run.app hosts, got '$run_hosts'" >&2; exit 1 ;; esac
product_hosts=$run_hosts,$STAFF_HOSTS
docker build --platform linux/amd64 -t "$IMAGE" .
docker push "$IMAGE"
# Startup probe: TCP on 8080, every 10 s, up to 360 failures, so an instance has an hour to start. The cloud listens only
# after `migrate` has rebuilt every changed projection and swapped it in, so a revision takes traffic only after the swap;
# Cloud Run's default (one 240 s try) would kill a long rebuild. An hour holds 3x the rebuild projected for about 600k
# members (docs/deploy.md "Startup"). Probes never point at /api/health: it answers 503 while the database restarts and
# "degraded" on a superseded revision on purpose, and a probe failing there would restart healthy instances in a loop.
# $NETWORK and $SCALE are lists of flags, split on purpose.
gcloud run deploy $SERVICE --project $PROJECT --region $REGION --image "$IMAGE" --quiet \
  $NETWORK \
  --service-account $SA --add-cloudsql-instances $PROJECT:$REGION:$SERVICE \
  $SCALE --cpu 1 --memory 1Gi --concurrency 80 --no-invoker-iam-check \
  --startup-probe tcpSocket.port=8080,periodSeconds=10,timeoutSeconds=5,failureThreshold=360 \
  --set-env-vars "^@^MAKAN_ENV=$MAKAN_ENV@DB_POOL_MAX=7@DB_LOCK_CONNECTIONS=2@DB_STATEMENT_TIMEOUT_MS=15000@DB_LOCK_TIMEOUT_MS=10000@DB_IDLE_IN_TRANSACTION_TIMEOUT_MS=30000@ONE_TIME_CODE=$ONE_TIME_CODE$OTC_ENV@ONLINE_PAYMENT=$ONLINE_PAYMENT@MEDIA_STORE=gcs@MEDIA_BUCKET=$BUCKET@TRUST_PROXY_HOPS=1$PROXY_ENV$STAFF_TOKEN_ENV@PRODUCT_HOSTS=$product_hosts" \
  --set-secrets "DATABASE_URL=$SERVICE-database-url:latest,IDENTITY_KEY_SECRET=$SERVICE-identity-key:latest$STAFF_TOKEN_SECRET,OPS_TOKEN=$SERVICE-ops-token:latest$OTC_SECRETS,CARD_CODE_KEY_SECRET=$SERVICE-card-code-key:latest$PAY_SECRETS"

# Smoke: all traffic on the newest ready revision, that revision on $IMAGE running as $MAKAN_ENV with PRODUCT_HOSTS set
# (and TRUSTED_PROXY_ADDRESSES behind a load balancer), sign-up codes going where this environment sends them
# (live through iSMS; staging nowhere, accepting 123456), online payments through the adapter set above, and the sign-in page and the health route answer 200.
describe() { gcloud run services describe $SERVICE --project $PROJECT --region $REGION --format "value($1)"; }
created=$(describe status.latestCreatedRevisionName)
ready=$(describe status.latestReadyRevisionName)
serving=$(describe 'status.traffic[0].revisionName,status.traffic[0].percent')
image=$(describe 'spec.template.spec.containers[0].image')
env=$(describe 'spec.template.spec.containers[0].env[].name')
url=$(describe status.url)
service_json=$(gcloud run services describe $SERVICE --project $PROJECT --region $REGION --format json)
env_value() { printf '%s\n' "$service_json" | jq -r --arg name "$1" '.spec.template.spec.containers[0].env[] | select(.name == $name) | .value'; }
one_time_code=$(env_value ONE_TIME_CODE)
online_payment=$(env_value ONLINE_PAYMENT)
makan_env=$(env_value MAKAN_ENV)
fail() { echo "smoke: $1" >&2; exit 1; }
[ "$created" = "$ready" ] || fail "newest revision $created is not ready (ready: $ready)"
[ "$image" = "$IMAGE" ] || fail "service runs $image, not $IMAGE"
case $serving in "$ready"*100) ;; *) fail "traffic is '$serving', not 100 on $ready" ;; esac
[ "$makan_env" = "$MAKAN_ENV" ] || fail "revision $ready runs as MAKAN_ENV '$makan_env', not $MAKAN_ENV"
for name in PRODUCT_HOSTS ${PROXY_ENV:+TRUSTED_PROXY_ADDRESSES}; do
  case ";$env;" in *";$name;"*) ;; *) fail "revision $ready has no $name (env: $env)" ;; esac
done
[ "$one_time_code" = "$ONE_TIME_CODE" ] || fail "revision $ready sends sign-up codes through '$one_time_code', not $ONE_TIME_CODE"
[ "$online_payment" = "$ONLINE_PAYMENT" ] || fail "revision $ready takes online payments through '$online_payment', not $ONLINE_PAYMENT"
for path in /sign-in /api/health; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --retry 5 --retry-all-errors "$url$path")
  [ "$code" = 200 ] || fail "$url$path answered $code"
done
echo "smoke: $ready serves $IMAGE at $url"
