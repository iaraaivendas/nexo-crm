#!/bin/sh
# Backup do Postgres para o R2: pg_dump comprimido e cifrado, um arquivo por dia, guarda 30 dias.
#   backup.sh       espera o horário (BACKUP_HOUR, padrão 3h) e repete todo dia
#   backup.sh now   faz um backup agora e sai (código 1 se falhar)
# O dump é cifrado com a chave PÚBLICA do age (BACKUP_AGE_RECIPIENT). A chave privada fica fora do
# servidor, com o Matheus: quem pega o bucket ou o .env não consegue ler o backup.
# Os antigos só são apagados depois que o do dia chegou inteiro ao R2: o dump terminou (o pg_dump
# fecha o arquivo com "PostgreSQL database dump complete"), a cifra terminou e o tamanho no R2 é
# o mesmo daqui.
# Testado em apps/worker/test/backup-script.test.ts (pg_dump, age e rclone falsos).
set -eu
set -o pipefail
: "${BACKUP_AGE_RECIPIENT:?configure a chave pública do backup (docs/operacao.md)}"
: "${R2_ACCOUNT_ID:?configure o R2 no .env (docs/operacao.md)}"
: "${R2_ACCESS_KEY_ID:?configure o R2 no .env (docs/operacao.md)}"
: "${R2_SECRET_ACCESS_KEY:?configure o R2 no .env (docs/operacao.md)}"
: "${R2_BUCKET:?configure o R2 no .env (docs/operacao.md)}"

export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
DEST="r2:$R2_BUCKET/${BACKUP_PREFIX:-backups}"

# Cada passo confere o próprio erro: dentro de "if backup" ou "backup ||" o set -e não vale.
backup() {
  name="nexo-$(date +%Y-%m-%d-%H%M).sql.gz.age"
  tmp=$(mktemp) || return 1
  # Como superusuário: o dump precisa ver todas as linhas, acima do RLS.
  if ! pg_dump --no-owner --no-privileges | gzip -9 > "$tmp"; then
    echo "backup falhou: o pg_dump não terminou" >&2
    rm -f "$tmp"
    return 1
  fi
  # Sem "grep -q": ele sai na primeira linha e o tail morreria de SIGPIPE (falha com pipefail).
  if ! gzip -dc "$tmp" | tail -n 20 | grep "PostgreSQL database dump complete" > /dev/null; then
    echo "backup falhou: o dump está incompleto" >&2
    rm -f "$tmp"
    return 1
  fi
  # Só a versão cifrada sai do servidor; o dump aberto é apagado logo depois de cifrar.
  if ! age -r "$BACKUP_AGE_RECIPIENT" -o "$tmp.age" "$tmp"; then
    echo "backup falhou: a cifra não terminou" >&2
    rm -f "$tmp" "$tmp.age"
    return 1
  fi
  rm -f "$tmp"
  size=$(wc -c < "$tmp.age" | tr -d ' ')
  if ! rclone copyto "$tmp.age" "$DEST/$name"; then
    echo "backup falhou: o envio ao R2 não terminou" >&2
    rm -f "$tmp.age"
    return 1
  fi
  rm -f "$tmp.age"
  remote=$(rclone lsf --format s "$DEST/$name" || true)
  if [ "$remote" != "$size" ]; then
    echo "backup falhou: no R2 o arquivo tem ${remote:-0} bytes, o dump tem $size" >&2
    return 1
  fi
  if ! rclone delete --min-age "${BACKUP_KEEP_DAYS:-30}d" "$DEST"; then
    echo "aviso: o backup foi feito, mas os antigos não foram apagados" >&2
  fi
  echo "backup ok: $DEST/$name ($size bytes)"
}

if [ "${1:-}" = "now" ]; then
  if backup; then exit 0; fi
  exit 1
fi

while true; do
  wait=$(date +'%H %M %S' | awk -v h="${BACKUP_HOUR:-3}" '{ d = h * 3600 - ($1 * 3600 + $2 * 60 + $3); if (d <= 0) d += 86400; print d }')
  echo "próximo backup em ${wait}s"
  sleep "$wait"
  backup || echo "backup falhou; os antigos foram mantidos, tenta de novo amanhã" >&2
done
