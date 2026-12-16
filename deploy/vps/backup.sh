#!/usr/bin/env bash
# Nightly database backup to S3-compatible storage (Cloudflare R2, S3, …) with rotation (D-103).
# Run from /srv/gurukulam by the systemd timer that setup.sh installs, or by hand: ./backup.sh
#
# Dumps the app's schemas (public, app, drizzle): the same on Supabase (option A/B) and on plain
# Postgres (option C). pg_dump custom format, optionally encrypted with BACKUP_PASSPHRASE.
# Keeps 14 daily dumps and 8 weekly ones (Sundays, IST). Restore and drill: restore.sh.
set -euo pipefail
cd "$(dirname "$0")"

# Read one KEY=value from .env (unquoted values may end in an inline "# comment").
envval() {
  local v
  v="$(grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true)"
  v="${v%%[[:space:]]#*}"
  v="${v%"${v##*[![:space:]]}"}"
  v="${v#[\"\']}"
  v="${v%[\"\']}"
  printf '%s' "${v}"
}

DB_URL="$(envval DATABASE_URL_DIRECT)"
[[ -n "${DB_URL}" ]] || DB_URL="$(envval DATABASE_URL)"
BUCKET="$(envval BACKUP_S3_BUCKET)"
[[ -n "${DB_URL}" && -n "${BUCKET}" ]] || { echo "DATABASE_URL and BACKUP_S3_BUCKET are required" >&2; exit 1; }
PASSPHRASE="$(envval BACKUP_PASSPHRASE)"
PING_URL="$(envval BACKUP_PING_URL)"

KEEP_DAILY=14
KEEP_WEEKLY=8
NETWORK=gurukulam_default # reaches the option C postgres service; also has internet access
STAMP="$(date -u +%Y%m%d-%H%M)"
NAME="gurukulam-${STAMP}.dump"
[[ -n "${PASSPHRASE}" ]] && NAME="${NAME}.enc"
LOCAL="backups/${NAME}"
mkdir -p backups

# Secrets travel as environment variables (`-e NAME` copies the value), never as arguments.
export DB_URL BACKUP_PASSPHRASE="${PASSPHRASE}"
AWS_ACCESS_KEY_ID="$(envval BACKUP_S3_ACCESS_KEY_ID)"
AWS_SECRET_ACCESS_KEY="$(envval BACKUP_S3_SECRET_ACCESS_KEY)"
AWS_DEFAULT_REGION="$(envval BACKUP_S3_REGION)"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}"
ENDPOINT="$(envval BACKUP_S3_ENDPOINT)"
ENDPOINT_ARGS=()
[[ -n "${ENDPOINT}" ]] && ENDPOINT_ARGS=(--endpoint-url "${ENDPOINT}")

s3() {
  docker run --rm -i --network "${NETWORK}" \
    -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
    -v "${PWD}/backups:/backups" \
    amazon/aws-cli:2.27.0 "${ENDPOINT_ARGS[@]}" "$@"
}

echo "dumping to ${LOCAL}"
docker run --rm --network "${NETWORK}" -e DB_URL postgres:17-alpine \
  sh -c 'pg_dump --format=custom --compress=6 --schema=public --schema=app --schema=drizzle "$DB_URL"' \
  | if [[ -n "${PASSPHRASE}" ]]; then
      openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE
    else
      cat
    fi >"${LOCAL}.part"
mv "${LOCAL}.part" "${LOCAL}"
size="$(stat -c %s "${LOCAL}")"
((size > 1024)) || { echo "dump is suspiciously small (${size} bytes)" >&2; exit 1; }

echo "uploading ($((size / 1024)) KiB)"
s3 s3 cp "/backups/${NAME}" "s3://${BUCKET}/daily/${NAME}" --only-show-errors
if [[ "$(TZ=Asia/Kolkata date +%u)" == 7 ]]; then
  s3 s3 cp "/backups/${NAME}" "s3://${BUCKET}/weekly/${NAME}" --only-show-errors
fi

# Rotation: object names sort by time, so keep the newest N in each prefix.
rotate() {
  local prefix="$1" keep="$2"
  s3 s3 ls "s3://${BUCKET}/${prefix}/" | awk '{print $4}' | grep '^gurukulam-' | sort | head -n "-${keep}" \
    | while read -r old; do
        echo "deleting ${prefix}/${old}"
        s3 s3 rm "s3://${BUCKET}/${prefix}/${old}" --only-show-errors
      done
}
rotate daily "${KEEP_DAILY}"
rotate weekly "${KEEP_WEEKLY}"

# Keep only the newest local copy (a fast path for restore.sh).
find backups -maxdepth 1 -name 'gurukulam-*' ! -name "${NAME}" -delete

if [[ -n "${PING_URL}" ]]; then curl -fsS -m 10 --retry 3 "${PING_URL}" >/dev/null || true; fi
echo "backup ${NAME} done"
