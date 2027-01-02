#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# UCC Desk — Production deployment script
# Run on the production server after transferring the deployment package.
#
#   chmod +x deploy.sh
#   cp .env.production.example .env   # then edit .env with real secrets
#   ./deploy.sh
# ---------------------------------------------------------------------------
set -euo pipefail

COMPOSE_FILE="docker-compose.yml"
ENV_FILE=".env"
PROJECT_NAME="uccdesk"

log()  { echo "[deploy] $*"; }
warn() { echo "[deploy] WARNING: $*" >&2; }
err()  { echo "[deploy] ERROR: $*" >&2; exit 1; }

cd "$(dirname "$0")/.."

log "UCC Desk deployment starting"

# ---- 1. Docker availability ----
if ! command -v docker >/dev/null 2>&1; then
  err "Docker is not installed or not in PATH."
fi
log "Docker available: $(docker --version)"

# ---- 2. Docker Compose availability ----
if ! docker compose version >/dev/null 2>&1; then
  err "Docker Compose is not available."
fi
log "Docker Compose available: $(docker compose version | head -1)"

# ---- 3. Environment file ----
if [[ ! -f "$ENV_FILE" ]]; then
  err "$ENV_FILE not found. Copy .env.production.example to .env and configure real secrets."
fi
# shellcheck disable=SC1090
set -a
. ./"$ENV_FILE"
set +a
log "Loaded environment from $ENV_FILE"

# ---- 4. Verify required environment variables ----
required=(FRONTEND_PORT MYSQL_ROOT_PASSWORD MYSQL_PASSWORD MYSQL_DATABASE MYSQL_USER DB_USER DB_PASSWORD DB_NAME JWT_SECRET)
missing=()
for v in "${required[@]}"; do
  if [[ -z "${!v:-}" ]]; then missing+=("$v"); fi
done
if [[ ${#missing[@]} -gt 0 ]]; then
  err "Missing required environment variables: ${missing[*]}"
fi

# Warn about placeholder values
for v in MYSQL_ROOT_PASSWORD MYSQL_PASSWORD JWT_SECRET DB_PASSWORD; do
  case "${!v}" in
    CHANGE_ME*) warn "$v still contains a placeholder. Change it before production use." ;;
  esac
done

# ---- 5. Build images when source is available or images are missing ----
# Approach A (deployment-only package): use prebuilt images loaded via
# `docker load`. Approach B (source tree): always rebuild so a stale existing
# image cannot hide newly added backend files such as the UCC processors.
missing_images=()
for img in uccdesk/backend:latest uccdesk/frontend:latest; do
  if ! docker image inspect "$img" >/dev/null 2>&1; then missing_images+=("$img"); fi
done
if [[ -f ../backend/Dockerfile || ${#missing_images[@]} -gt 0 ]]; then
  log "Building images from the available source..."
  docker compose build
else
  log "Images already loaded; using prebuilt images (Approach A)."
fi

# ---- 6. Start the application ----
log "Starting application services..."
docker compose up -d

# ---- 7. Wait for health checks ----
log "Waiting for services to become healthy..."
for svc in mysql backend frontend; do
  log "  - $svc"
  healthy=0
  for i in $(seq 1 180); do
    status="$(docker inspect --format='{{.State.Health.Status}}' "uccdesk-${svc}" 2>/dev/null || echo "starting")"
    case "$status" in
      healthy) healthy=1; break ;;
    esac
    sleep 2
  done
  if [[ $healthy -ne 1 ]]; then
    warn "$svc did not report healthy. Status: ${status:-unknown}."
    warn "  Check logs: docker compose logs $svc"
  fi
done

# ---- 8. Container status ----
log "Container status:"
docker compose ps

# ---- 9. Frontend access URL ----
HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || echo 'SERVER_IP')"
FPORT="${FRONTEND_PORT:-8085}"
echo
log "Application is reachable at: http://${HOST_IP}:${FPORT}/"
log "   (use your server's public IP or domain in place of ${HOST_IP})"
echo

# ---- 10. Troubleshooting commands ----
log "Useful troubleshooting commands:"
log "  docker compose logs -f          # follow all logs"
log "  docker compose logs backend     # backend logs"
log "  docker compose logs frontend    # frontend (nginx) logs"
log "  docker compose logs mysql       # mysql logs"
log "  docker compose restart          # restart all services"
log "  docker compose ps               # container status"
log "  ./health-check.sh               # run health checks"

log "Deployment complete."
