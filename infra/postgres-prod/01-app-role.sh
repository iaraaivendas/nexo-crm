#!/bin/sh
# Roda só na primeira subida do banco (volume vazio).
# O app conecta como "nexo": dono do banco, sem superusuário, para o RLS valer.
set -eu
: "${NEXO_DB_PASSWORD:?defina NEXO_DB_PASSWORD no .env}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v pw="$NEXO_DB_PASSWORD" <<'SQL'
CREATE ROLE nexo LOGIN PASSWORD :'pw' NOSUPERUSER;
CREATE DATABASE nexo OWNER nexo;
SQL
