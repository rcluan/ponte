# ── Stage 1: build ───────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

RUN apk add --no-cache python3 make g++
RUN corepack enable && corepack prepare pnpm@10.12.4 --activate

WORKDIR /app

# Install deps (layer-cached unless lock file changes)
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json        ./apps/api/
RUN pnpm install --frozen-lockfile

# Build shared first (api depends on it)
COPY packages/shared ./packages/shared
RUN pnpm --filter @ponte/shared build

# Build API
COPY apps/api ./apps/api
RUN pnpm --filter @ponte/api build

# Flatten production deps for the API into /app/deploy
# (resolves workspace:* refs, excludes devDependencies)
RUN pnpm deploy --filter @ponte/api --prod --legacy /app/deploy

# ── Stage 2: run ─────────────────────────────────────────────────────────────
FROM node:22-alpine

WORKDIR /app

# Copy flattened production package
COPY --from=builder /app/deploy .

# Overwrite the workspace stub that pnpm deploy creates for @ponte/shared
# with the actual compiled output
COPY --from=builder /app/packages/shared/dist ./node_modules/@ponte/shared/dist

# SQLite data lives in a volume mounted here
RUN mkdir -p /data
ENV DATABASE_PATH=/data/ponte.db

EXPOSE 3001

CMD ["node", "dist/index.js"]
