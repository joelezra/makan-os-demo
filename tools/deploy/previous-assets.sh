#!/bin/sh
# Copies the serving image's command-center assets and build lists into
# .previous-build, which the image build keeps (keep-assets.sh), so tabs
# open on the serving build still find their page files after the deploy.
# Never fails the deploy: an image it cannot read (the first deploy, a
# registry blip) leaves .previous-build empty, with a warning.
#
#   previous-assets.sh <project> <region> <service>
set -u

out=.previous-build
dist=/app/packages/command-center/dist
rm -rf "$out"
warn() { echo "previous-assets: WARNING $1; the new image keeps only its own assets" >&2; exit 0; }

image=$(gcloud run services describe "$3" --project "$1" --region "$2" --format 'value(spec.template.spec.containers[0].image)' 2>/dev/null) || warn "could not read the serving image"
[ -n "$image" ] || warn "no serving image"
docker pull --quiet --platform linux/amd64 "$image" >/dev/null || warn "could not pull $image"
container=$(docker create --platform linux/amd64 "$image") || warn "could not open $image"
mkdir -p "$out"
docker cp "$container:$dist/assets" "$out/assets" >/dev/null || echo "previous-assets: WARNING $image has no assets" >&2
docker cp "$container:$dist/builds" "$out/builds" >/dev/null 2>&1 || true
docker rm "$container" >/dev/null
echo "previous-assets: $(ls "$out/assets" 2>/dev/null | wc -l | tr -d ' ') files of $image"
