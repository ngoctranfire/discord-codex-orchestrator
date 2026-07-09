# Avora admin portal — Bun-native image.
#
# Build from the avora/ workspace root (workspace deps need the full context):
#   docker build -f apps/admin/Dockerfile --build-arg VITE_CONVEX_URL=https://<deployment>.convex.cloud -t avora-admin .
#   docker run -p 5173:5173 avora-admin

FROM oven/bun:1.3 AS build
WORKDIR /app

# Install with just the manifests first so deps cache across code changes.
COPY package.json bun.lock ./
COPY apps/admin/package.json apps/admin/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
COPY packages/backend/package.json packages/backend/
RUN bun install --frozen-lockfile

COPY . .

# Vite inlines VITE_* vars at build time.
ARG VITE_CONVEX_URL
ENV VITE_CONVEX_URL=$VITE_CONVEX_URL
RUN cd apps/admin && bun run build

FROM oven/bun:1.3-slim
WORKDIR /app
COPY --from=build /app/apps/admin/dist ./dist
COPY --from=build /app/apps/admin/server.ts ./

ENV PORT=5173
EXPOSE 5173
CMD ["bun", "run", "server.ts"]
