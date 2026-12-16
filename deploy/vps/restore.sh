#!/usr/bin/env bash
# $DB_URL in single quotes is expanded inside the client container, on purpose.
# shellcheck disable=SC2016
# Restore a backup made by backup.sh (D-103). Run from /srv/gurukulam.
#
#   ./restore.sh drill [object]          # restore into a throwaway Postgres container, run checks,
#                                        # remove it. Do this monthly and after changing backups.
#   ./restore.sh into <db-url> [object]  # restore into an EMPTY database (a new Supabase project or
#                                        # Postgres), e.g. after losing the primary. Asks to confirm.
#
# <object> is a key under the bucket (daily/… or weekly/…); default: the newest daily backup.
# Procedure (tested in Phase 10): apply migration 0000 (extensions, roles, auth shim) to the
# target, then pg_restore everything except the dump's CREATE SCHEMA public.
set -euo pipefail
cd "$(dirname "$0")"

envval() {
  local v
  v="$(grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true)"
  v="${v%%[[:space:]]#*}"
  v="${v%"${v##*[![:space:]]}"}"
  v="${v#[\"\']}"
  v="${v%[\"\']}"
  printf '%s' "${v}"
}

MODE="${1:?usage: restore.sh drill [object] | into <db-url> [object]}"
case "${MODE}" in
  drill) OBJECT="${2:-}" ;;
  into)
    TARGET_URL="${2:?usage: restore.sh into <db-url> [object]}"
    OBJECT="${3:-}"
    ;;
  *) echo "unknown mode ${MODE}" >&2; exit 1 ;;
esac

BUCKET="$(envval BACKUP_S3_BUCKET)"
BACKUP_PASSPHRASE="$(envval BACKUP_PASSPHRASE)"
export BACKUP_PASSPHRASE
AWS_ACCESS_KEY_ID="$(envval BACKUP_S3_ACCESS_KEY_ID)"
AWS_SECRET_ACCESS_KEY="$(envval BACKUP_S3_SECRET_ACCESS_KEY)"
AWS_DEFAULT_REGION="$(envval BACKUP_S3_REGION)"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}"
ENDPOINT="$(envval BACKUP_S3_ENDPOINT)"
ENDPOINT_ARGS=()
[[ -n "${ENDPOINT}" ]] && ENDPOINT_ARGS=(--endpoint-url "${ENDPOINT}")
WORKER_IMAGE="$(envval WORKER_IMAGE):$(sed -n 's/^current=//p' .deploy-state 2>/dev/null || echo latest)"
NETWORK=gurukulam_default
mkdir -p backups

s3() {
  docker run --rm -i -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
    -v "${PWD}/backups:/backups" amazon/aws-cli:2.27.0 "${ENDPOINT_ARGS[@]}" "$@"
}
pg() { # run a Postgres 17 client command with DB_URL set
  docker run --rm -i --network "${NETWORK}" -e DB_URL -v "${PWD}/backups:/backups" postgres:17-alpine "$@"
}

# 1. Fetch the dump.
if [[ -z "${OBJECT}" ]]; then
  OBJECT="daily/$(s3 s3 ls "s3://${BUCKET}/daily/" | awk '{print $4}' | grep '^gurukulam-' | sort | tail -n1)"
fi
FILE="backups/$(basename "${OBJECT}")"
if [[ ! -s "${FILE}" ]]; then
  echo "downloading ${OBJECT}"
  s3 s3 cp "s3://${BUCKET}/${OBJECT}" "/${FILE}" --only-show-errors
fi
DUMP=backups/restore.dump
if [[ "${FILE}" == *.enc ]]; then
  [[ -n "${BACKUP_PASSPHRASE}" ]] || { echo "BACKUP_PASSPHRASE is needed for ${FILE}" >&2; exit 1; }
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE <"${FILE}" >"${DUMP}"
else
  cp "${FILE}" "${DUMP}"
fi
trap 'rm -f backups/restore.dump backups/restore.list' EXIT

# 2. The target.
DRILL=""
if [[ "${MODE}" == drill ]]; then
  DRILL=gk-restore-drill
  docker rm -f "${DRILL}" >/dev/null 2>&1 || true
  docker run -d --name "${DRILL}" --network "${NETWORK}" -e POSTGRES_PASSWORD=drill \
    -e POSTGRES_DB=drill --memory 1g postgres:16-alpine >/dev/null
  trap 'rm -f backups/restore.dump backups/restore.list; docker rm -f gk-restore-drill >/dev/null 2>&1 || true' EXIT
  for _ in $(seq 1 30); do
    docker exec "${DRILL}" pg_isready -U postgres >/dev/null 2>&1 && break
    sleep 1
  done
  sleep 2
  TARGET_URL="postgres://postgres:drill@${DRILL}:5432/drill"
else
  read -r -p "Restore ${OBJECT} into ${TARGET_URL%%@*}@…? It must be an empty database. Type 'restore': " ok
  [[ "${ok}" == restore ]] || { echo "aborted"; exit 1; }
fi
export DB_URL="${TARGET_URL}"

# 3. Prerequisites from migration 0000 (in the worker image), then the data.
echo "preparing target"
docker run --rm "${WORKER_IMAGE}" cat /repo/packages/db/migrations/0000_extensions_auth_shim.sql \
  | sed 's/--> statement-breakpoint//' | pg sh -c 'psql -q -v ON_ERROR_STOP=1 "$DB_URL"'
pg sh -c 'pg_restore -l /backups/restore.dump' | grep -vE ' SCHEMA - public ' >backups/restore.list
echo "restoring"
pg sh -c 'pg_restore --no-owner --exit-on-error -L /backups/restore.list -d "$DB_URL" /backups/restore.dump'

# 4. Checks: data present, ledger consistent with stock levels, migrations recorded.
echo "checking"
pg sh -c 'psql -At -v ON_ERROR_STOP=1 "$DB_URL"' <<'SQL'
select 'orders: ' || count(*) from orders;
select 'latest order: ' || coalesce(max(placed_at)::text, 'none') from orders;
select 'products: ' || count(*) from products;
select 'migrations: ' || count(*) from drizzle.__drizzle_migrations;
select 'rls policies: ' || count(*) from pg_policies where schemaname = 'public';
select 'ledger mismatches (must be 0): ' || app.rebuild_inventory_levels(false);
SQL
echo "restore of ${OBJECT} OK"
