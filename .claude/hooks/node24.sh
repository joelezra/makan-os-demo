#!/bin/sh
# Claude Code SessionStart hook: put Node 24 first on PATH for every Bash
# command of the session. The repository refuses older Node (package.json
# engines: node >=24.2), but on Joel's Mac the login shell puts node@22 first,
# and the no-mistakes daemon hands that PATH to its review, test and fix
# agents, so they could not install or run a test; the cloud sandbox images
# likewise put Node 22 first and keep Node 24 in /opt/node24. Claude Code
# sources $CLAUDE_ENV_FILE before each Bash command. Where neither is installed
# this does nothing and the shell's own node is used. tools/cloud-setup.sh
# readies a cloud sandbox fully (pnpm, packages, browsers).
for node24 in /opt/homebrew/opt/node@24/bin /opt/node24/bin; do
  if [ -d "$node24" ] && [ -n "${CLAUDE_ENV_FILE:-}" ]; then
    printf 'export PATH="%s:$PATH"\n' "$node24" >> "$CLAUDE_ENV_FILE"
    break
  fi
done
exit 0
