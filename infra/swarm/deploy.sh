#!/bin/sh
# Instala ou atualiza o Nexo no servidor compartilhado (Swarm com Traefik). Roda no servidor, como root.
#   infra/swarm/deploy.sh <commit>
# Faz, nesta ordem: baixa o commit em /opt/nexo/src, constrói as imagens nexo/<alvo>:<commit>,
# roda as migrações antes de trocar a api (na primeira instalação, logo depois de o banco subir),
# sobe a stack "nexo" e espera a saúde da API pelo endereço público.
# Voltar para a versão anterior: rodar de novo com o commit anterior (as imagens antigas ficam no
# servidor). As migrações são só aditivas, então o código anterior continua funcionando.
# Segredos: /opt/nexo/.env, fora do repositório.
set -eu

COMMIT="${1:?informe o commit a instalar}"
SRC="${NEXO_SRC:-/opt/nexo/src}"
ENV_FILE="${NEXO_ENV_FILE:-/opt/nexo/.env}"
STACK_FILE="$SRC/infra/swarm/nexo-stack.yml"

[ -f "$ENV_FILE" ] || { echo "falta $ENV_FILE" >&2; exit 1; }

cd "$SRC"
git fetch --quiet origin
git checkout --quiet --detach "$COMMIT"
TAG="$(git rev-parse HEAD)"
echo "commit: $TAG"

for target in api worker web; do
	echo "imagem: nexo/$target"
	docker build --quiet --target "$target" -t "nexo/$target:$TAG" . >/dev/null
done

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
export NEXO_TAG="$TAG" NEXO_SRC="$SRC"
# O Swarm não cria a pasta de um bind mount: sem ela, o serviço dump não sobe.
install -d -m 700 "${NEXO_BACKUPS_DIR:-/opt/nexo/backups}"
HOST="${NEXO_PUBLIC_HOST:-crm.iaraautomacoes.com.br}"

wait_postgres() {
	for _ in $(seq 1 60); do
		if [ -n "$(docker ps -q --filter name=nexo_postgres --filter health=healthy)" ]; then return 0; fi
		sleep 3
	done
	echo "o banco não ficou saudável em 180 s" >&2
	exit 1
}

migrate() {
	echo "migrações"
	docker run --rm --network nexo_interna \
		-e NODE_ENV=production \
		-e DATABASE_URL="postgres://nexo:${NEXO_DB_PASSWORD}@postgres:5432/nexo" \
		"nexo/api:$TAG" node --import tsx packages/db/src/migrate.ts
}

if docker service inspect nexo_postgres >/dev/null 2>&1; then
	# Atualização: o banco já existe, então as migrações rodam antes da api nova.
	wait_postgres
	migrate
	docker stack deploy --resolve-image never -c "$STACK_FILE" nexo
else
	# Primeira instalação: sobe tudo, espera o banco, migra e reinicia api e worker.
	docker stack deploy --resolve-image never -c "$STACK_FILE" nexo
	wait_postgres
	migrate
	docker service update --quiet --force nexo_api >/dev/null
	docker service update --quiet --force nexo_worker >/dev/null
fi

echo "NEXO_TAG=$TAG" >/opt/nexo/deployed.env

echo "saúde: https://$HOST/api/health"
for _ in $(seq 1 40); do
	if curl -fsS "https://$HOST/api/health"; then
		echo
		echo "no ar: $TAG"
		exit 0
	fi
	sleep 5
done
echo "a API não respondeu pelo endereço público em 200 s" >&2
exit 1
