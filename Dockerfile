FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/check-lockfile.mjs ./scripts/check-lockfile.mjs
ENV NPM_CONFIG_REGISTRY=https://registry.npmjs.org/ NPM_CONFIG_IGNORE_SCRIPTS=true
RUN node scripts/check-lockfile.mjs && npm ci --ignore-scripts --no-audit --no-fund
COPY . .
# Transitional provider only: these arguments must be public, never privileged credentials.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER=supabase
ENV BUILDPULSE_CONTAINER_BUILD=1 NEXT_TELEMETRY_DISABLED=1
RUN node scripts/check-container-build-env.mjs && npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node","server.js"]
