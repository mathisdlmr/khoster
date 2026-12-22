# syntax=docker/dockerfile:1
# API, worker, CLI and migrations share this image; only the command differs.
# Build from the repo root: docker build -f apps/api/Dockerfile .
ARG NODE_IMAGE=node:26-trixie-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
# Node 25+ ships without corepack.
RUN npm install --global --no-fund --no-audit "pnpm@12.29.0"
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/emails/package.json packages/emails/
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "api..."
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter "./packages/*" build && pnpm --filter api build
# Prisma fetches its schema engine on first use: fetch it now, the runtime filesystem is read-only.
RUN pnpm --filter api exec prisma version && \
    cp /root/.cache/prisma/master/*/debian-openssl-3.0.x/schema-engine /repo/schema-engine
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm --filter api deploy --prod --legacy /out

FROM ${NODE_IMAGE}
# npm is never run in the image, and its bundled dependencies carry CVEs (Trivy).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
ENV NODE_ENV=production \
    PRISMA_SCHEMA_ENGINE_BINARY=/app/engines/schema-engine
COPY --from=build /out ./
COPY --from=build /repo/schema-engine engines/schema-engine
# uid 1000, matching the chart's runAsUser. Files stay owned by root: the app never writes to them.
USER node
EXPOSE 3001
# Worker: node dist/worker.js. CLI: node dist/cli.js. Migrations: node_modules/.bin/prisma migrate deploy.
CMD ["node", "dist/main.js"]
