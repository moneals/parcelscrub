# parcelscrub ingest — one image, three Azure Container Apps Jobs:
#   ingest-backfill (manual):  args ["backfill", "<datasetId|all|reference>"]
#   ingest-delta    (every 3 h):  args ["delta"]
#   ingest-nightly  (07 UTC):  args ["nightly"]
# Build from the repository root:  docker build -f ingest/Dockerfile -t parcelscrub-ingest .

FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY ingest/package.json ingest/
RUN npm ci --workspace ingest --workspace shared --include-workspace-root=false || npm install --workspace ingest --workspace shared
COPY shared/ shared/
COPY ingest/ ingest/
RUN npm run build -w ingest

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Production-only install inside the service folder (no workspace hoisting).
COPY ingest/package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /repo/ingest/dist ./dist
USER node
ENTRYPOINT ["node", "dist/ingest/src/cli.js"]
CMD ["--help"]
