#!/bin/bash
# The `check` job's self-hosted runners on Joel's Mac (README.md beside this).
#
#   runner.sh setup       once, after the PAT is in the Keychain: the org
#                         runner group, the image, the launchd supervisor
#   runner.sh start | stop | status | logs
#   runner.sh supervise   what launchd runs: keep $SLOTS idle ephemeral runners
#
# The PAT never leaves this script's process: it buys one registration token
# per runner, which reaches the container on stdin, never in its environment.
set -euo pipefail

ORG=joelezraa
REPO_ID=1407536362 # joelezraa/makan-os, the only repo the runner group admits
GROUP=makan
LABEL=com.makan.ci-runner
HOME_DIR="$HOME/Library/Application Support/makan-ci-runner"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/makan-ci-runner.log"
SLOTS=${MAKAN_RUNNER_SLOTS:-1}
CPUS=${MAKAN_RUNNER_CPUS:-4} # CPUs per slot, each slot its own (slot_cpus): a cpuset, not a quota, since Node sizes its workers from the CPUs it sees
# Memory per container. A big branch's lint peaked at 6.2 GiB (#231, `eslint features`), past the 6 GiB this once was; the
# gate sizes ESLint's heap from this limit (tools/gate/src/lint.ts). Two slots of 8 GiB fit Docker Desktop's 20 GB with about 3.5 GiB to spare.
MEMORY=${MAKAN_RUNNER_MEMORY:-8g}
STORE=makan-pnpm-store # the named volume every runner shares as its pnpm store (Dockerfile)
CACHE=makan-gate-cache # per slot, the gate's cache (tools/gate/src/cache.ts): makan-gate-cache-1, -2...
API=https://api.github.com
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
say() { printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*"; }
die() { say "error: $*" >&2; exit 1; }

# --- GitHub ---------------------------------------------------------------------

# A fine-grained PAT owned by the org, with only "Self-hosted runners: Read and
# write", that Joel stored himself (README.md). Read here only, never logged or
# passed on; tokens reach curl on stdin, never on a command line.
pat() { security find-generic-password -s makan-ci-runner -a joelezraa -w; }

gh_call() { # method path [json body]; response headers to $HEADERS when set
  local method=$1 path=$2 body=${3:-} token
  token=$(pat) || die "no PAT in the Keychain (makan-ci-runner / joelezraa): README.md, Set up"
  printf 'Authorization: Bearer %s\n' "$token" | curl -fsS -X "$method" -H @- \
    -H 'Accept: application/vnd.github+json' -H 'X-GitHub-Api-Version: 2022-11-28' \
    ${HEADERS:+-D "$HEADERS"} ${body:+--data "$body"} "$API$path"
}

EXPIRY="$HOME_DIR/pat-expiry"

registration_token() { # also records the PAT's expiry, as GitHub reports it ("2026-11-30 00:00:00 UTC")
  local headers token
  headers=$(mktemp)
  token=$(HEADERS=$headers gh_call POST "/orgs/$ORG/actions/runners/registration-token" | jq -er .token) || { rm -f "$headers"; return 1; }
  tr -d '\r' <"$headers" | awk -F': ' 'tolower($1) == "github-authentication-token-expiration" { print $2 }' >"$EXPIRY"
  rm -f "$headers"
  printf '%s' "$token"
}

warned=
warn_expiry() { # from 7 days before the PAT expires: a log line and a notification, once a day
  local day left
  day=$(cut -d' ' -f1 "$EXPIRY" 2>/dev/null) || return 0
  [ -n "$day" ] && [ "$warned" != "$(date +%F)" ] || return 0
  left=$((($(date -j -f %F "$day" +%s) - $(date +%s)) / 86400))
  [ "$left" -le 7 ] || return 0
  say "WARNING: the runner PAT expires on $day ($left days): renew it (tools/ci-runner/README.md, Renew the PAT)"
  osascript -e "display notification \"The CI runner token expires on $day. Renew it: tools/ci-runner/README.md\" with title \"makan CI runner\" sound name \"Basso\"" || true
  warned=$(date +%F)
}

# --- image ----------------------------------------------------------------------

latest_runner() { curl -fsS "$API/repos/actions/runner/releases/latest" | jq -r '.tag_name | ltrimstr("v")'; }
image_runner() { docker image inspect makan-ci-runner:latest --format '{{index .Config.Labels "makan.runner.version"}}' 2>/dev/null; }

build_image() { # the latest runner release; GitHub stops sending jobs to a runner left too far behind
  local version
  version=$(latest_runner) || return 1
  say "building makan-ci-runner with runner $version"
  docker build --quiet --platform linux/arm64 --build-arg "RUNNER_VERSION=$version" \
    -t "makan-ci-runner:$version" -t makan-ci-runner:latest "$HOME_DIR" >/dev/null || return 1
  say "built makan-ci-runner with runner $version"
}

# --- supervisor -------------------------------------------------------------

# Slot N's CPUs: the Nth run of `count` of the Docker VM's `ncpu`, so two
# jobs at once never share a CPU and the CPUs past the slots stay free for the
# Mac. A cpuset naming a CPU the VM lacks stops the container from starting,
# so a slot past the VM's end takes its last `count` CPUs (shared then), and a
# VM with fewer than `count` gives each slot all of them.
slot_cpus() { # slot count ncpu
  local slot=$1 count=$2 ncpu=$3 start
  [ "$count" -lt "$ncpu" ] || { printf '0-%d' $((ncpu - 1)); return; }
  start=$(((slot - 1) * count))
  [ $((start + count)) -le "$ncpu" ] || start=$((ncpu - count))
  printf '%d-%d' "$start" $((start + count - 1))
}

check_cpus() { # MAKAN_RUNNER_CPUS was once a cpuset string such as 0-7
  [[ "$CPUS" =~ ^[1-9][0-9]*$ ]] || die "MAKAN_RUNNER_CPUS is '$CPUS', but it is now the CPUs per slot, a count such as 4: re-run setup with it unset or set to a count"
}

cpuset() { # slot
  slot_cpus "$1" "$CPUS" "$(docker info --format '{{.NCPU}}')"
}

start_slot() {
  local slot=$1 token pid
  token=$(registration_token) || { say "slot $slot: no registration token, retrying in a minute"; sleep 60; return 0; }
  # docker run -d forwards no stdin, so the attached client runs in the background
  printf '%s\n' "$token" | RUNNER_NAME="makan-mac-$slot-$(date +%s)" docker run -i --sig-proxy=false --rm \
    --name "makan-runner-$slot" --label makan.runner=1 --init \
    --cpuset-cpus "$(cpuset "$slot")" --memory "$MEMORY" --shm-size 2g \
    --add-host member.km.localhost:127.0.0.1 --add-host unmapped.km.localhost:127.0.0.1 \
    --mount "type=volume,src=$STORE,dst=/home/runner/.cache/pnpm-store" \
    --mount "type=volume,src=$CACHE-$slot,dst=/home/runner/.cache/makan-gate" \
    -e RUNNER_NAME \
    makan-ci-runner:latest >>"$LOG" 2>&1 &
  pid=$!
  unset token
  sleep 5
  if kill -0 "$pid" 2>/dev/null; then
    say "slot $slot: runner started"
  else
    say "slot $slot: docker run failed, retrying in a minute"
    sleep 60
  fi
}

supervise() {
  local checked=0 slot image
  check_cpus
  image=$(image_runner) || image=
  say "supervisor up: $SLOTS slot(s), $CPUS CPUs of their own and $MEMORY each, image runner ${image:-none}"
  while :; do
    if ! docker info >/dev/null 2>&1; then
      say "docker is not running"; sleep 30; continue
    fi
    if [ $(($(date +%s) - checked)) -gt 86400 ]; then
      [ "$(image_runner)" = "$(latest_runner)" ] || build_image || say "image build failed"
      checked=$(date +%s)
    fi
    for slot in $(seq 1 "$SLOTS"); do
      docker container inspect "makan-runner-$slot" >/dev/null 2>&1 || start_slot "$slot"
    done
    warn_expiry
    sleep 10
  done
}

# --- setup and control ----------------------------------------------------------

ensure_group() {
  local id
  id=$(gh_call GET "/orgs/$ORG/actions/runner-groups?per_page=100" | jq -r --arg g "$GROUP" '.runner_groups[] | select(.name == $g) | .id')
  if [ -z "$id" ]; then
    id=$(gh_call POST "/orgs/$ORG/actions/runner-groups" \
      "{\"name\":\"$GROUP\",\"visibility\":\"selected\",\"selected_repository_ids\":[$REPO_ID],\"allows_public_repositories\":false}" | jq -r .id)
  else
    gh_call PATCH "/orgs/$ORG/actions/runner-groups/$id" '{"visibility":"selected","allows_public_repositories":false}' >/dev/null
    gh_call PUT "/orgs/$ORG/actions/runner-groups/$id/repositories" "{\"selected_repository_ids\":[$REPO_ID]}" >/dev/null
  fi
  say "runner group $GROUP ($id) admits only makan-os"
}

# install sets the mode on every copy: cp onto an earlier copy keeps that file's
# mode, which once left the installed runner.sh at 644, not executable.
install_files() {
  mkdir -p "$HOME_DIR"
  install -m 644 "$here/Dockerfile" "$here/entrypoint.sh" "$HOME_DIR/"
  install -m 755 "$here/runner.sh" "$HOME_DIR/"
}

install_agent() { # the MAKAN_RUNNER_* settings setup runs with become the supervisor's
  local var env=
  for var in MAKAN_RUNNER_SLOTS MAKAN_RUNNER_CPUS MAKAN_RUNNER_MEMORY; do
    [ -z "${!var:-}" ] || env+="<key>$var</key><string>${!var}</string>"
  done
  install_files
  mkdir -p "$(dirname "$PLIST")"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$HOME_DIR/runner.sh</string><string>supervise</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>EnvironmentVariables</key><dict>$env</dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
}

start() { launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl kickstart "gui/$(id -u)/$LABEL"; say "supervisor started"; }

stop() {
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  local ids
  ids=$(docker ps -q --filter label=makan.runner=1)
  [ -z "$ids" ] || docker stop $ids >/dev/null
  say "supervisor and runners stopped"
}

status() {
  launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -E '^[[:space:]]+state =' || echo "supervisor: not loaded"
  docker ps --filter label=makan.runner=1 --format '{{.Names}}  {{.Status}}'
  gh_call GET "/orgs/$ORG/actions/runners?per_page=100" \
    | jq -r '.runners[] | select(.name | startswith("makan-mac-")) | "\(.name)  \(.status)  busy=\(.busy)"'
}

setup() {
  check_cpus
  docker info >/dev/null 2>&1 || die "start Docker Desktop first"
  gh_call GET "/orgs/$ORG/actions/runners" >/dev/null && say "the PAT signs in"
  ensure_group
  install_agent
  build_image
  start
  say "done; check with: \"$HOME_DIR/runner.sh\" status"
}

[ "${BASH_SOURCE[0]}" = "$0" ] || return 0 # sourced by its test: define, run nothing

case ${1:-} in
  setup) setup ;;
  supervise) supervise ;;
  start) start ;;
  stop) stop ;;
  status) status ;;
  logs) tail -n 50 -f "$LOG" ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
