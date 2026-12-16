#!/usr/bin/env bash
# Zero-downtime release on the VPS (D-103). Run in /srv/gurukulam as the deploy user:
#   ./deploy.sh <tag>          # e.g. the git sha the workflow built
#   ./deploy.sh rollback       # back to the previous tag (migrations are forward-only)
# Steps: pull images → migrate → start a second web container on the new image → wait for its
# health check → stop the old one → restart the worker → make sure Caddy runs.
set -euo pipefail
cd "$(dirname "$0")"

STATE=.deploy-state
log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }

TAG="${1:?usage: deploy.sh <tag>|rollback}"
if [[ "${TAG}" == "rollback" ]]; then
  TAG="$(sed -n 's/^previous=//p' "${STATE}" 2>/dev/null || true)"
  [[ -n "${TAG}" ]] || { echo "no previous release recorded" >&2; exit 1; }
  log "rolling back to ${TAG}"
fi
CURRENT="$(sed -n 's/^current=//p' "${STATE}" 2>/dev/null || true)"
export TAG

[[ -f .env ]] || { echo ".env missing (see env.example)" >&2; exit 1; }
PROFILE=()
grep -q '^DATABASE_URL=.*@postgres:' .env && PROFILE=(--profile db)
dc() { docker compose "${PROFILE[@]}" "$@"; }

log "pulling ${TAG}"
dc pull -q web worker

if ((${#PROFILE[@]})); then
  dc up -d postgres
  for _ in $(seq 1 30); do
    [[ "$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q postgres)")" == healthy ]] && break
    sleep 2
  done
fi

log "migrations"
dc run --rm --no-deps worker node_modules/.bin/tsx src/migrate.ts

mapfile -t old_web < <(dc ps -q web)
if ((${#old_web[@]} == 0)); then
  log "first start"
  dc up -d web
else
  log "starting new web container"
  dc up -d --no-deps --no-recreate --scale web=$((${#old_web[@]} + 1)) web
  new_web="$(dc ps -q web | grep -vxF -f <(printf '%s\n' "${old_web[@]}") | head -n1 || true)"
  [[ -n "${new_web}" ]] || { echo "new web container did not start" >&2; exit 1; }
  status=starting
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "${new_web}")"
    [[ "${status}" == healthy || "${status}" == unhealthy ]] && break
    sleep 2
  done
  if [[ "${status}" != healthy ]]; then
    log "new container is ${status}; keeping the old one"
    docker logs --tail 50 "${new_web}" || true
    docker rm -f "${new_web}" >/dev/null
    exit 1
  fi
  log "new container healthy; draining the old one(s)"
  sleep 4 # Caddy re-resolves upstreams every 2 s
  docker stop -t 20 "${old_web[@]}" >/dev/null
  docker rm "${old_web[@]}" >/dev/null
  dc up -d --no-deps --no-recreate --scale web=1 web
fi

log "worker"
dc up -d --no-deps worker
log "caddy"
dc up -d caddy

printf 'current=%s\nprevious=%s\n' "${TAG}" "${CURRENT:-}" >"${STATE}"
docker image prune -f --filter "until=168h" >/dev/null || true
log "released ${TAG}"
