# The cloud (packages/cloud) with the built command center beside it: one
# container, one origin. Node runs the TypeScript from source, as in dev.
# docs/deploy.md has the deploy commands and the settings it reads.

FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
# --ignore-scripts: the root `prepare` sets git hooks, and there is no git here.
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm --filter @makan/command-center build
# The serving build's assets stay servable to tabs still open on it (deploy.sh fills .previous-build).
RUN sh tools/deploy/keep-assets.sh .previous-build packages/command-center/dist

FROM node:24-slim
RUN corepack enable
WORKDIR /app
COPY . .
# Only what the cloud loads at run time: @makan/cloud and its workspace dependencies,
# plus @makan/features and @makan/seams, the resolution roots of the feature and seam
# folders the cloud reaches by relative import (domain's features.gen.ts, cloud's seams.gen.ts).
RUN pnpm install --frozen-lockfile --ignore-scripts --prod \
    --filter @makan/cloud... --filter @makan/features --filter @makan/seams \
  && rm -rf /root/.cache /root/.local/share/pnpm
COPY --from=build /app/packages/command-center/dist packages/command-center/dist
# The source maps, never in dist/: the cloud reads them to map a page error's stack, no browser gets them.
COPY --from=build /app/packages/command-center/sourcemaps packages/command-center/sourcemaps
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["node", "packages/cloud/src/main.ts"]
