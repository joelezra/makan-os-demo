# CI runners on Joel's Mac

The gate jobs and `check` (`.github/workflows/ci.yml`) can run on
self-hosted runners on Joel's Mac instead of GitHub's or Ubicloud's, when
CHECK_RUNS_ON is unset. Each gate job takes one runner slot, so on the Mac
they run as slots free up. `deploy-staging` and
`deploy-live` stay on GitHub's runners: they sign in to GCP, and nothing here
holds a GCP credential.

## How it works

- A launchd agent (`com.makan.ci-runner`) runs `runner.sh supervise`. It keeps
  one idle runner container (`MAKAN_RUNNER_SLOTS`, default 1) on Docker Desktop.
- Each container is fresh from the `makan-ci-runner` image (`Dockerfile`):
  linux/arm64, Node 24, and Playwright's chromium with its system libraries.
  It registers with `--ephemeral`, runs one job as the unprivileged user
  `runner`, and exits. The supervisor then starts a new one.
- The one thing every container shares is the pnpm store, the named Docker
  volume `makan-pnpm-store`, so an install downloads only packages no earlier
  job fetched. With Node and chromium in the image, the job skips setup-node
  and GitHub's caches (`ci.yml`). The store only grows; to start it over, stop
  the runners and run `docker volume rm makan-pnpm-store`.
- Each slot also keeps the gate's cache (`tools/gate/src/cache.ts`: the
  `tsc -b` build state; CI's lint always runs in full) in a volume of its own,
  `makan-gate-cache-<slot>`, so two jobs at once never write the same one.
  To clear it, stop the runners and run
  `docker volume ls -q --filter name=makan-gate-cache | xargs docker volume rm`.
- Runners join the org runner group `makan`, which admits only
  `joelezraa/makan-os`. Labels: `self-hosted`, `Linux`, `ARM64`, `makan`.
- The supervisor signs in with a fine-grained PAT owned by the org, whose only
  permission is the organisation's "Self-hosted runners: Read and write". It is
  in the login Keychain (service `makan-ci-runner`, account `joelezraa`). Only
  `runner.sh` reads the PAT (the supervisor, and `setup`/`status` run from
  Joel's own shell), never a container. The supervisor mints one registration
  token per container and hands it over on stdin; it is valid for about an
  hour and never leaves `config.sh`'s environment. From 7 days before the PAT
  expires, the supervisor logs a warning and shows a macOS notification once a
  day.
- Limits per container: 4 CPUs of its own as a cpuset (`MAKAN_RUNNER_CPUS`,
  per slot: slot 1 takes CPUs 0-3, slot 2 4-7), so two jobs never share a CPU,
  Node and Playwright size their workers to 4, and the Docker VM's other CPUs
  stay free for the Mac; and 8 GiB (`MAKAN_RUNNER_MEMORY`). The gate sizes
  ESLint's heap from that limit, less 512 MB (tools/gate/src/lint.ts): a
  big branch's `eslint features` peaked at 6.2 GiB, past the 6 GiB this
  once was. Two slots of 8 GiB fit Docker Desktop's memory (Settings,
  Resources) at 20 GB, with about 3.5 GiB to spare.
- To change `MAKAN_RUNNER_SLOTS`, `MAKAN_RUNNER_CPUS` or `MAKAN_RUNNER_MEMORY`,
  re-run setup with the variable set, for example
  `MAKAN_RUNNER_SLOTS=2 tools/ci-runner/runner.sh setup`. Setup writes the
  ones that are set into the launchd agent; unset ones take the defaults.
- Once a day the supervisor rebuilds the image if a newer runner release is
  out. The runners do not update themselves (`--disableupdate`).

The job has no service container and no Docker socket: `pnpm test:pg` starts
its own throwaway Postgres 17 (`tools/gate/src/postgres.ts`). The browser
tests' hosts `member.km.localhost` and `unmapped.km.localhost` point at the
container itself (`--add-host`).

## Set up (once)

1. In Docker Desktop, turn on Settings > General > "Start Docker Desktop when
   you sign in to your computer".
2. Create the PAT: github.com/settings/personal-access-tokens/new
   - Resource owner: `joelezraa`. Expiration: 30 days.
   - Repository access: none. Organization permissions: Self-hosted runners:
     Read and write. Nothing else.
3. Store it (the value is asked for at a hidden prompt):

   ```sh
   security add-generic-password -U -s makan-ci-runner -a joelezraa -w
   ```

4. Run, from a checkout that has this folder:

   ```sh
   tools/ci-runner/runner.sh setup
   ```

Setup creates or fixes the runner group, copies the scripts to
`~/Library/Application Support/makan-ci-runner`, builds the image, and starts
the launchd agent.

## Renew the PAT

Before it expires (the supervisor warns from 7 days out): create a new PAT as
in step 2, then store it with the same command as step 3. The supervisor reads
the Keychain for every runner it starts, so nothing needs a restart.

## Day to day

The installed copy is at `~/Library/Application Support/makan-ci-runner/runner.sh`.

| Do | Run |
|---|---|
| See the supervisor, containers and registered runners | `runner.sh status` |
| Follow the log | `runner.sh logs` |
| Stop (supervisor and runners) | `runner.sh stop` |
| Start again | `runner.sh start` |

## Rebuild after a change here

The supervisor runs the installed copy, so a merged change to this folder
reaches the runners only after this, from a checkout of main:

```sh
tools/ci-runner/runner.sh stop     # also kills a running job: run it when none is running
tools/ci-runner/runner.sh setup    # copies the files, rebuilds the image, starts the supervisor
tools/ci-runner/runner.sh status
```

Keep `MAKAN_RUNNER_SLOTS=2` (and any other `MAKAN_RUNNER_*` you use) set on
the `setup` line, or the agent falls back to the defaults.

## Test a change

Never on `makan-runner-1`/`2`. Build the image under another tag and start a
container with another name, another volume and `RUNNER_LABELS` set to a label
no real job asks for (`makan-test`), so only a workflow that names that label
reaches it. The token is the one `registration_token` in `runner.sh` mints.

## When the Mac is off

The jobs wait in the queue until a runner comes online. To run them on
GitHub's runners instead (this costs Actions minutes):

```sh
gh variable set CHECK_RUNS_ON --repo joelezraa/makan-os --body '"ubuntu-latest"'
```

Ubicloud's runners take the same variable, as `'"ubicloud-standard-8"'`: any
Ubicloud label runs each gate job on the size its matrix entry names
(`ubicloud-standard-2` to `-8`). To try a runner for one run before pointing
the variable at it:

```sh
gh workflow run ci.yml --repo joelezraa/makan-os --ref <branch> -f runs_on='"ubicloud-standard-8"'
```

Off the Mac, the gate's `tsc -b` cache is an Actions cache that a green run
on main saves and every branch restores. To clear it:
`gh cache delete --all --repo joelezraa/makan-os` (or only the `gate-` keys).

To return the jobs to the Mac:
`gh variable delete CHECK_RUNS_ON --repo joelezraa/makan-os`.

## Trust

A job runs whatever the pushed branch says, as `runner` inside its container.
It has no Docker socket, no shared folder from the Mac and no GCP credential,
and its registration token (valid about an hour) never leaves `config.sh`'s
environment, so a job cannot read it. It can still use the network and the
container's CPU and memory, and write to the shared pnpm store, which later
jobs install from, and to its slot's gate cache, which later jobs on that slot
start from. So only this repo's own branches run here: `ci.yml` sends a
pull request from a fork to `ubuntu-latest`. Keep the repo private, forking
off, and fork pull requests unable to run workflows.
