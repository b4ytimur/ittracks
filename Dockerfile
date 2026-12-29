# Debian rather than Alpine: what makes words of speech (sherpa-onnx) is built on glibc.
# Build stage
FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# The server image never runs the desktop app, so skip Electron's download.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# Run stage
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production \
    DATABASE_PATH=/data/ittracks.db \
    BODY_SIZE_LIMIT=50M \
    PORT=3000
COPY --from=build /app/server-build ./server-build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/drizzle ./drizzle
COPY scripts ./scripts
COPY package.json ./
VOLUME /data
EXPOSE 3000
CMD ["node", "server-build"]
