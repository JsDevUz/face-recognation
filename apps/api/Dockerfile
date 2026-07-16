FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile --filter @face-guard/api...

COPY apps/api apps/api
RUN pnpm --filter @face-guard/api build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && useradd --create-home --uid 10001 faceguard
WORKDIR /app
COPY --from=build --chown=faceguard:faceguard /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=build --chown=faceguard:faceguard /app/node_modules ./node_modules
COPY --from=build --chown=faceguard:faceguard /app/apps/api ./apps/api
USER faceguard
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]
