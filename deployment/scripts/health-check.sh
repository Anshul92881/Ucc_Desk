#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# UCC Desk — Health-check script
# Verifies containers are healthy and key endpoints respond.
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")/.."

ENV_FILE=".env"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  . ./"$ENV_FILE"
  set +a
fi

FPORT="${FRONTEND_PORT:-8085}"
FRONTEND_URL="http://localhost:${FPORT}"

pass() { echo "  [PASS] $*"; }
fail() { echo "  [FAIL] $*" >&2; }

echo "== Container health =="
for svc in mysql backend frontend; do
  status="$(docker inspect --format='{{.State.Health.Status}}' "uccdesk-${svc}" 2>/dev/null || echo "not_found")"
  case "$status" in
    healthy) pass "$svc is healthy" ;;
    *) fail "$svc is ${status}" ;;
  esac
done

echo "== Endpoint checks =="
# Frontend root
if code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$FRONTEND_URL/" 2>/dev/null); then
  if [[ "$code" == "200" ]]; then pass "Frontend GET / -> $code"; else fail "Frontend GET / -> $code"; fi
else
  fail "Frontend GET / unreachable"
fi
# Nginx health
if code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$FRONTEND_URL/health" 2>/dev/null); then
  if [[ "$code" == "200" ]]; then pass "Frontend GET /health -> $code"; else fail "Frontend GET /health -> $code"; fi
else
  fail "Frontend GET /health unreachable"
fi
# Backend API health via frontend proxy (/api -> backend)
if code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$FRONTEND_URL/api/health" 2>/dev/null); then
  if [[ "$code" == "200" ]]; then pass "Backend GET /api/health -> $code"; else fail "Backend GET /api/health -> $code"; fi
else
  fail "Backend GET /api/health unreachable"
fi
# Backend root API
if code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$FRONTEND_URL/api" 2>/dev/null); then
  if [[ "$code" == "200" ]]; then pass "Backend GET /api -> $code"; else fail "Backend GET /api -> $code"; fi
else
  fail "Backend GET /api unreachable"
fi

echo
echo "== MySQL =="
if docker compose exec -T mysql mysqladmin ping -h 127.0.0.1 -u root -p"${MYSQL_ROOT_PASSWORD}" --silent >/dev/null 2>&1; then
  pass "MySQL responds to ping"
else
  fail "MySQL ping failed"
fi

echo "Done."
