# syntax=docker/dockerfile:1
# Imagens de produção do Nexo. Um alvo por serviço:
#   docker build --target api|worker|web|backup -t <nome> .
# api e worker rodam o TypeScript direto com tsx (o mesmo do desenvolvimento);
# web é o build estático do Vite servido pelo Caddy, que também faz o proxy da API.

FROM node:24-slim AS base
ENV CI=true
RUN npm install -g pnpm@12.26.0
WORKDIR /app

# Dependências: a camada do "fetch" só depende do lockfile, então volta do cache
# enquanto as dependências não mudam.
FROM base AS source
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline

FROM source AS app
ENV NODE_ENV=production
# Disco local (mídia sem R2): volume compartilhado entre api e worker.
RUN mkdir -p /app/.data && chown node:node /app/.data
USER node

FROM app AS api
EXPOSE 3000
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]

FROM app AS worker
CMD ["node", "--import", "tsx", "apps/worker/src/index.ts"]

FROM source AS web-build
# Produção nunca usa os dados de exemplo da interface.
ENV VITE_MOCKS=
RUN pnpm --filter @nexo/web build

FROM caddy:2.11-alpine AS web
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv

# Backup diário do Postgres para o R2 (pg_dump da mesma versão do banco: mantenha igual ao
# postgres do docker-compose.prod.yml). O age cifra o dump com a chave pública antes do envio.
FROM postgres:16.16-alpine AS backup
RUN apk add --no-cache age rclone tzdata
COPY infra/backup/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh
ENTRYPOINT ["/usr/local/bin/backup.sh"]
