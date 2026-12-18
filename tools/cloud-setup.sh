#!/bin/sh
# Readies a cloud sandbox (Claude Code on the web, a project thread) for this
# repository: Node 24 first on PATH, pnpm at package.json's packageManager
# through corepack, the workspace installed from the lockfile (which also points
# core.hooksPath at .githooks, so the pre-push hook runs), and Playwright's
# chromium where the sandbox lets it download. Safe to run again.
# Run it from anywhere: `sh tools/cloud-setup.sh`, or as an environment's
# setup script: `[ -d makan-os ] && sh makan-os/tools/cloud-setup.sh`.
# The sandbox images ship Node 22 first on PATH and Node 24 in /opt/node24;
# ~/.local/bin comes before both, so links there make Node 24 the node of every
# later shell, git hook and pnpm script without a per-command PATH.
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd)
bin="$HOME/.local/bin"

node24=
for dir in "${MAKAN_NODE24:-}" /opt/node24/bin /opt/homebrew/opt/node@24/bin /usr/local/opt/node@24/bin; do
  if [ -n "$dir" ] && [ -x "$dir/node" ] && "$dir/node" -e 'process.exit(Number(process.versions.node.split(".")[0]) === 24 ? 0 : 1)'; then
    node24=$dir
    break
  fi
done
if [ -z "$node24" ]; then
  echo "cloud-setup: no Node 24 found (looked in /opt/node24/bin and Homebrew's node@24); set MAKAN_NODE24 to its bin folder" >&2
  exit 1
fi

mkdir -p "$bin"
for tool in node npm npx corepack; do ln -sf "$node24/$tool" "$bin/$tool"; done
export PATH="$bin:$PATH"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
corepack enable --install-directory "$bin" pnpm
corepack prepare "$(node -p "require('$repo/package.json').packageManager")" --activate
hash -r 2>/dev/null || true

cd "$repo"
echo "cloud-setup: node $(node -v), pnpm $(pnpm -v)"
pnpm install --frozen-lockfile

if pnpm e2e:browsers >/dev/null 2>&1; then
  echo "cloud-setup: Playwright chromium installed"
else
  echo "cloud-setup: Playwright chromium could not be downloaded here (the sandbox blocks it); browser tests and screenshots run in CI"
fi

case ":$(sh -lc 'echo $PATH' 2>/dev/null || echo "$PATH"):" in
  *":$bin:"*) ;;
  *) echo "cloud-setup: $bin is not on new shells' PATH; run: export PATH=\"$bin:\$PATH\"" ;;
esac
echo "cloud-setup: ready"
