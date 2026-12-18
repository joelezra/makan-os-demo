# One ephemeral GitHub Actions runner for the `check` job on Joel's Mac
# (linux/arm64 under Docker Desktop). The supervisor (runner.sh supervise)
# starts a fresh container from this image per job: it registers with the
# one-time token it is handed, runs one job (--ephemeral) and exits; nothing
# carries over to the next job. Everything runs as the unprivileged user
# `runner`, and the container gets no Docker socket: test:pg starts its own
# Postgres, so the job needs no service container.
#
# Baked in so a job needs no root and downloads nothing it can avoid: Node 24
# (on PATH, so ci.yml skips setup-node here), and Playwright's chromium (the
# only browser packages/command-center/playwright.config.ts uses) with its
# system libraries, so the gate's browsers step finds chromium already there.
# Keep PLAYWRIGHT_VERSION at the lockfile's playwright by hand (no test holds
# it), or every job downloads chromium again.
#
# Two things outlive a job. The pnpm store: runner.sh mounts the named volume
# makan-pnpm-store at $npm_config_store_dir, so an install links packages it
# already has instead of downloading them. And the gate's cache
# (tools/gate/src/cache.ts: the tsc build state; CI's lint is never cached): runner.sh
# mounts one volume per runner slot, makan-gate-cache-<slot>, at $MAKAN_CACHE,
# so two jobs at once never share one. `docker volume rm` clears it
# (tools/ci-runner/README.md).
FROM ubuntu:24.04

ARG RUNNER_VERSION
ARG NODE_VERSION=24.22.2
ARG PLAYWRIGHT_VERSION=1.64.1
LABEL makan.runner.version=${RUNNER_VERSION}

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git jq unzip xz-utils zstd \
 && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-arm64.tar.xz" \
   | tar -xJ -C /usr/local --strip-components=1

RUN useradd --create-home --shell /bin/bash runner
WORKDIR /home/runner/actions-runner
RUN test -n "${RUNNER_VERSION}" \
 && curl -fsSL "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-arm64-${RUNNER_VERSION}.tar.gz" | tar -xz \
 && ./bin/installdependencies.sh \
 && chown -R runner:runner /home/runner \
 && rm -rf /var/lib/apt/lists/*

RUN npx --yes "playwright@${PLAYWRIGHT_VERSION}" install-deps chromium \
 && rm -rf /var/lib/apt/lists/* /root/.npm

COPY --chmod=755 entrypoint.sh /usr/local/bin/entrypoint.sh
USER runner
RUN npx --yes "playwright@${PLAYWRIGHT_VERSION}" install chromium && rm -rf /home/runner/.npm
# Made here, owned by runner, so a new empty volume mounted on it takes that owner.
ENV npm_config_store_dir=/home/runner/.cache/pnpm-store
ENV MAKAN_CACHE=/home/runner/.cache/makan-gate
RUN mkdir -p "$npm_config_store_dir" "$MAKAN_CACHE"
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
