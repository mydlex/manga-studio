# Multi-stage Dockerfile compatible with x86_64 and Raspberry Pi 2B (linux/arm/v7)
# Tip for RPi 2B: build on your PC with `docker buildx build --platform linux/arm/v7 ...`
# OR run `npm run build` on PC and use the runtime stage directly.

FROM node:20-bookworm-slim AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY . .
RUN npm run build

FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV DATA_DIR=/data
ENV NODE_OPTIONS="--max-old-space-size=192"

COPY package.json ./
COPY server ./server
COPY --from=builder /app/dist ./dist

VOLUME ["/data"]
EXPOSE 3001

CMD ["node", "server/index.mjs"]
