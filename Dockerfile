# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS toolchain
# better-sqlite3 compiles from source when no prebuilt binary matches this Node release.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

FROM toolchain AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# data/corpus.sqlite and data/models come from `npm run ingest` (about 15 minutes on a laptop; the embedding
# step is too slow for a remote builder) and travel in the build context.
FROM deps AS build
COPY . .
RUN test -f data/corpus.sqlite && test -d data/models
RUN npm run build && npx tsx scripts/warm.mts
# Lobbying pages for the featured bills, fetched on the US host by scripts/seed-lobbying.mts.
RUN mkdir -p data/cache && cp seed/cache/*.json.gz data/cache/ 2>/dev/null || true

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
