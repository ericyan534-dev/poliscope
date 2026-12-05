# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS toolchain
# better-sqlite3 compiles from source when no prebuilt binary matches this Node release.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

FROM toolchain AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# The bill index: GovInfo bulk BILLSTATUS for the 117th-119th Congress, members, FEC summaries, embeddings.
# Only the files the ingest reads are copied, so ordinary code changes reuse this layer.
FROM deps AS corpus
COPY tsconfig.json ./
COPY shared shared
COPY server/lib/bills.ts server/lib/bills.ts
COPY server/sources/billstatus.ts server/sources/billstatus.ts
COPY server/corpus/db.ts server/corpus/embed.ts server/corpus/ingest.ts server/corpus/
COPY scripts/ingest.ts scripts/ingest.ts
ARG INGEST_REVISION=1
RUN npx tsx scripts/ingest.ts --out data/corpus.sqlite --bulk /tmp/bulk --models data/models && rm -rf /tmp/bulk

FROM deps AS build
COPY . .
RUN npm run build
COPY --from=corpus /app/data data
RUN npx tsx scripts/warm.mts

FROM toolchain AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=4510 DATA_DIR=/app/data WEB_DIR=/app/dist/web
WORKDIR /app
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY --from=build /app/data data
COPY package.json ./
RUN chown -R node:node /app/data
USER node
EXPOSE 4510
CMD ["node", "dist/server/main.mjs"]
