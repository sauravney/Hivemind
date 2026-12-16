# syntax=docker/dockerfile:1.7
# The Next.js frontend, built as a standalone server.
#   NEXT_PUBLIC_* values are inlined into the browser bundle at build time.

ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN npm install --global pnpm@10.28.0 && pnpm config set store-dir /pnpm/store

FROM base AS pruner
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.10 prune "@hivemind/frontend" --docker

FROM base AS builder
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY --from=pruner /repo/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
RUN test -n "${NEXT_PUBLIC_API_URL}" || (echo "NEXT_PUBLIC_API_URL build arg is required" && exit 1)
RUN pnpm turbo run build --filter="@hivemind/frontend"

FROM ${NODE_IMAGE} AS runner
ARG PORT=3000
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=${PORT}
WORKDIR /app
# Standalone output holds a minimal server and only the files it needs.
COPY --from=builder --chown=node:node /repo/frontend/.next/standalone ./
COPY --from=builder --chown=node:node /repo/frontend/.next/static ./frontend/.next/static
USER node
EXPOSE ${PORT}
CMD ["sh", "-c", "exec node frontend/server.js"]
