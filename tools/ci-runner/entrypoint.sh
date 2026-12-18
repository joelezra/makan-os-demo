#!/bin/bash
# Inside one runner container, as `runner`: read the registration token from
# stdin, register with it, run one job, exit. Only config.sh's environment
# holds the token (the runner reads ACTIONS_RUNNER_INPUT_<flag> itself), so it
# is never on a command line nor in the environment of PID 1 or the job.
# RUNNER_LABELS is for a test runner only (README.md, Test a change): one
# without the label makan never takes a real job.
set -euo pipefail

: "${RUNNER_NAME:?the supervisor passes a runner name}"

token=
IFS= read -r token || true
exec 0</dev/null
[ -n "$token" ] || { echo "entrypoint: no registration token on stdin" >&2; exit 1; }

cd /home/runner/actions-runner
ACTIONS_RUNNER_INPUT_TOKEN=$token ./config.sh --unattended --ephemeral --disableupdate \
  --url "https://github.com/joelezraa" --runnergroup makan \
  --name "$RUNNER_NAME" --labels "${RUNNER_LABELS:-makan}" --work _work
unset token
exec ./run.sh
