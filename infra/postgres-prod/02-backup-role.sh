#!/bin/sh
# Roda só na primeira subida do banco (volume vazio). Banco que já existia: rode o SQL abaixo à mão
# (docs/operacao.md, "Backup").
# O backup conecta como "nexo_backup": só lê (pg_read_all_data) e passa por cima do RLS
# (BYPASSRLS) para o dump ver todas as organizações. Não é superusuário e não escreve nada.
set -eu
: "${NEXO_BACKUP_DB_PASSWORD:?defina NEXO_BACKUP_DB_PASSWORD no .env}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v pw="$NEXO_BACKUP_DB_PASSWORD" <<'SQL'
CREATE ROLE nexo_backup LOGIN PASSWORD :'pw' NOSUPERUSER BYPASSRLS;
GRANT pg_read_all_data TO nexo_backup;
SQL
