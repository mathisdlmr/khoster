# syntax=docker/dockerfile:1
# Dashboard, Next.js standalone server. Build from the repo root: docker build -f apps/web/Dockerfile .
# No API_URL at build time: the /api rewrite is frozen into the build, and in production the Ingress routes /api.
ARG NODE_IMAGE=node:26-trixie-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
# Node 25+ ships without corepack.
RUN npm install --global --no-fund --no-audit "pnpm@12.29.0"
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/emails/package.json packages/emails/
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "web..."
COPY packages/contracts packages/contracts
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @khoster/contracts build && pnpm --filter web build && \
    cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/ && \
    rm -f apps/web/.next/standalone/apps/web/.env*

FROM ${NODE_IMAGE}
# npm is never run in the image, and its bundled dependencies carry CVEs (Trivy).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build /repo/apps/web/.next/standalone ./
# uid 1000, matching the chart's runAsUser. Writable at runtime: /tmp and apps/web/.next/cache (emptyDir).
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
