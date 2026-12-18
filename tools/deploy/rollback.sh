#!/bin/sh
# Rolls one environment (live or staging) back to <commit> by deploying it
# again: the image of that commit, with this checkout's deploy flags
# (tools/deploy/deploy.sh).
# A rollback is always a redeploy, never a traffic shift ("Manage traffic",
# `gcloud run services update-traffic`): a redeploy is a new revision, the
# newest, so it rebuilds each projection to its own definition at start; an
# old revision given traffic again rebuilds nothing and serves projections
# built by the newer one (/api/health answers degraded).
set -eu

case $# in 2) ;; *) echo "usage: tools/deploy/rollback.sh live|staging <commit>" >&2; exit 2 ;; esac
case $1 in live | staging) ;; *) echo "usage: tools/deploy/rollback.sh live|staging <commit>" >&2; exit 2 ;; esac
environment=$1
commit=$(git rev-parse --verify "$2^{commit}")
stores=packages/cloud/src/store/0010-rebuild-beside-live-rows.sql
git cat-file -e "$commit:$stores" 2>/dev/null || {
  echo "rollback.sh: $commit predates projection stores ($stores): it reads and writes projection rows under each projection's plain name, which the newer revisions retired or swept, so it would serve wrong rows. Roll forward with a fix instead." >&2
  exit 1
}
deploy=$(cd "$(dirname "$0")" && pwd)/deploy.sh
tree=$(mktemp -d)
trap 'git worktree remove --force "$tree"' EXIT
git worktree add --detach "$tree" "$commit"
(cd "$tree" && "$deploy" "$environment")
