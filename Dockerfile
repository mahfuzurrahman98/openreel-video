# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder

WORKDIR /app

# Enable pnpm matching packageManager in package.json
RUN corepack enable && corepack prepare pnpm@11.7.0 --activate

# Copy workspace manifests first for better layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/core/package.json ./packages/core/
COPY packages/ui/package.json ./packages/ui/
COPY packages/agent/package.json ./packages/agent/
COPY packages/collab/package.json ./packages/collab/
COPY packages/i18n/package.json ./packages/i18n/
COPY patches/ ./patches/

# Install dependencies strictly for @openreel/web and its workspace packages
RUN pnpm install --frozen-lockfile --filter @openreel/web...

# Copy source needed to build WASM and the web app
COPY packages/ ./packages/
COPY apps/desktop/package.json ./apps/desktop/package.json
COPY apps/web/ ./apps/web/

# Optional SapieLab build-time endpoints (defaults automatically to api.sapielab.com / sapielab.com)
ARG VITE_SAPIELAB_API_URL
ARG VITE_SAPIELAB_APP_URL
ENV VITE_SAPIELAB_API_URL=${VITE_SAPIELAB_API_URL}
ENV VITE_SAPIELAB_APP_URL=${VITE_SAPIELAB_APP_URL}
ENV NODE_OPTIONS="--max-old-space-size=4096"

# Build AssemblyScript WASM modules and the Vite production bundle directly
# (bypasses pnpm 11's runDepsStatusCheck and skips redundant tsc on tests during container build)
RUN (cd packages/core && npm run build:wasm) \
  && (cd apps/web && ./node_modules/.bin/vite build)

# -----------------------------------------------------------------------------

FROM nginx:1.27-alpine AS runner

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
