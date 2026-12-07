#!/bin/sh
# Backup do Postgres para o R2: pg_dump comprimido, um arquivo por dia, guarda 30 dias.
#   backup.sh       espera o horário (BACKUP_HOUR, padrão 3h) e repete todo dia
#   backup.sh now   faz um backup agora e sai
set -eu
: "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}" "${R2_BUCKET:?}"

export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
DEST="r2:$R2_BUCKET/${BACKUP_PREFIX:-backups}"

backup() {
  name="nexo-$(date +%Y-%m-%d-%H%M).sql.gz"
  # Como superusuário: o dump precisa ver todas as linhas, acima do RLS.
  pg_dump --no-owner --no-privileges | gzip -9 | rclone rcat "$DEST/$name"
  rclone delete --min-age "${BACKUP_KEEP_DAYS:-30}d" "$DEST"
  echo "backup ok: $DEST/$name"
}

if [ "${1:-}" = "now" ]; then
  backup
  exit 0
fi

while true; do
  wait=$(date +'%H %M %S' | awk -v h="${BACKUP_HOUR:-3}" '{ d = h * 3600 - ($1 * 3600 + $2 * 60 + $3); if (d <= 0) d += 86400; print d }')
  echo "próximo backup em ${wait}s"
  sleep "$wait"
  backup || echo "backup falhou" >&2
done
