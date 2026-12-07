# Nexo CRM

CRM multi-tenant da I.Ara. Especificação em [docs/SPEC.md](docs/SPEC.md), plano de implementação em [docs/PLANO.md](docs/PLANO.md).

## Rodar localmente

1. Node 24 e pnpm 12 instalados; Docker Desktop aberto.
2. `cp .env.example .env` e preencha os valores.
3. `pnpm install`
4. `docker compose up -d`
5. `pnpm dev` e abra http://localhost:5173
