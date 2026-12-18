#!/bin/sh
# Keeps the hashed /assets of the last KEEP builds in this build's dist, so a
# tab still running an older build finds its page files after a deploy
# (the cloud serves dist/assets: packages/cloud/src/http/statics.ts). The
# Dockerfile runs it after the command center's build; deploy.sh puts the
# serving image's assets in .previous-build first (previous-assets.sh).
#
#   keep-assets.sh <previous build dir> <dist>
#
# <dist>/builds/<UTC time>.txt lists the files of one build; this build's
# list is added, the newest KEEP lists stay, and every file they name that
# this build lacks is copied from the previous build. A previous build with
# no lists (the first deploy after this script) counts as one build. No
# previous build: a warning, and only this build's assets.
set -eu

KEEP=5
previous=$1
dist=$2

mkdir -p "$dist/builds"
(cd "$dist/assets" && ls) > "$dist/builds/$(date -u +%Y%m%dT%H%M%SZ).txt"

if [ ! -d "$previous/assets" ]; then
  echo "keep-assets: WARNING no previous build in $previous: tabs open on the serving build will reload on their next page" >&2
  exit 0
fi
if [ -d "$previous/builds" ] && [ -n "$(ls "$previous/builds")" ]; then
  cp -n "$previous/builds/"*.txt "$dist/builds/"
else
  (cd "$previous/assets" && ls) > "$dist/builds/00000000T000000Z.txt"
fi

drop=$(($(ls "$dist/builds" | wc -l) - KEEP))
if [ "$drop" -gt 0 ]; then ls "$dist/builds" | sort | head -n "$drop" | while read -r old; do rm "$dist/builds/$old"; done; fi
cat "$dist/builds/"*.txt | sort -u | while read -r file; do
  if [ ! -e "$dist/assets/$file" ] && [ -e "$previous/assets/$file" ]; then cp "$previous/assets/$file" "$dist/assets/$file"; fi
done
echo "keep-assets: kept $(ls "$dist/builds" | wc -l | tr -d ' ') builds, $(ls "$dist/assets" | wc -l | tr -d ' ') files"
