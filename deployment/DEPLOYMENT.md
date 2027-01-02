# UCC Desk — Production Deployment Guide

Transfer this `deployment/` package (together with the `backend/` and `frontend/`
source for approach B, or prebuilt image archives for approach A) to your Linux
production server, configure environment variables, and run Docker Compose.

## Architecture discovered

| Layer | Technology | Port |
|-------|------------|------|
| Frontend | React 19 + Vite 8 + Tailwind v4 (SPA) | 80 (Nginx) |
| Backend | Express.js 5.3 + mysql2 | 5000 (internal) |
| Database | MySQL 8.4 LTS | 3306 (internal only) |

Flow: `Browser -> http://SERVER_IP:8085/api -> Frontend Nginx -> backend:5000 -> mysql:3306`

- MySQL is NOT exposed to the host by default.
- Backend is NOT published to the host.
- Frontend is the only publicly accessible service (configurable `FRONTEND_PORT`).

## Files

```
deployment/
  docker-compose.yml          # Compose specification (frontend, backend, mysql)
  .env.example                # Template with explanations
  .env.production.example     # Copy to .env, set real secrets
  init.sql                    # One-time MySQL schema (IF NOT EXISTS)
  nginx/default.conf          # Nginx config (inside frontend container)
  scripts/
    deploy.sh                 # Deployment script
    health-check.sh           # Verify containers + endpoints
    backup-db.sh              # mysqldump backup
    restore-db.sh             # Restore from backup
  DEPLOYMENT.md               # This file
backend/Dockerfile            # Backend image (alongside app)
frontend/Dockerfile           # Frontend image (alongside app)
```

## Required environment variables

Copy `.env.production.example` to `.env` and set real values:

| Variable | Meaning | Example |
|----------|---------|---------|
| `FRONTEND_PORT` | Host port for the frontend | `8085` |
| `VITE_API_URL` | [build-time] API base, relative `/api` | `/api` |
| `DB_HOST` | Backend DB host (Docker DNS) | `mysql` |
| `DB_PORT` | Backend DB port | `3306` |
| `DB_USER` | App DB user (must match `MYSQL_USER`) | `app_user` |
| `DB_PASSWORD` | App DB password (must match `MYSQL_PASSWORD`) | `CHANGE_ME` |
| `DB_NAME` | App database name | `smart_invoice_system` |
| `JWT_SECRET` | Auth token secret | `CHANGE_ME_JWT_SECRET` |
| `MYSQL_DATABASE` | MySQL DB name | `smart_invoice_system` |
| `MYSQL_USER` | MySQL app user | `app_user` |
| `MYSQL_PASSWORD` | MySQL app user password | `CHANGE_ME` |
| `MYSQL_ROOT_PASSWORD` | MySQL root password | `CHANGE_ME_ROOT` |
| `MYSQL_HOST_PORT` | [optional] Host port for MySQL admin (empty = not exposed) | `` or `3307` |

`DB_USER`/`DB_PASSWORD`/`DB_NAME` must equal `MYSQL_USER`/`MYSQL_PASSWORD`/`MYSQL_DATABASE`.
`NODE_ENV=production` and the internal backend port (`5000`) are fixed in the
images/compose and are not `.env` settings.

Never commit `.env`. It is gitignored.

## Initialization / migrations

There is no existing migration framework. `deployment/init.sql` creates the
database and all tables (`tbl_user`, `tbl_ucc_data`, `tbl_ucc_number`,
`tbl_ucc_report`, `tbl_ucc_webhook`) with `IF NOT EXISTS`. It runs only once
(when the MySQL data directory is empty) via MySQL's
`docker-entrypoint-initdb.d`, so data is preserved across container recreations
and nothing is ever dropped or reset.

## Two deployment approaches

### Approach A — Recommended: build locally, transfer image archives

This avoids rebuilding on the server and does not require the app source on the
server. Build and verify images locally (same architecture as the server, or use
`--platform`), then transfer only the deployment package + image archives.

**Local machine:**

```bash
# From the repository root
cd /path/to/Ucc_Desk

# Validate compose
docker compose -f deployment/docker-compose.yml config

# Build all images
docker compose -f deployment/docker-compose.yml build

# Start locally to verify
docker compose -f deployment/docker-compose.yml up -d
docker compose -f deployment/docker-compose.yml ps

# Save the application images (mysql is official, not saved)
docker save -o uccdesk-images.tar uccdesk/frontend:latest uccdesk/backend:latest

# Stop local verification containers (optional)
docker compose -f deployment/docker-compose.yml down

# Transfer to the server (contents of deployment/, including dotfiles)
ssh user@SERVER "mkdir -p /opt/uccdesk"
scp uccdesk-images.tar user@SERVER:/opt/uccdesk/
scp -r deployment/. user@SERVER:/opt/uccdesk/
```

**Production server:**

```bash
cd /opt/uccdesk
docker load -i uccdesk-images.tar

cp .env.production.example .env
# edit .env and set real secrets (MYSQL_*, DB_PASSWORD, JWT_SECRET, ...)

# Optional: expose MySQL to 127.0.0.1 only by setting MYSQL_HOST_PORT=3307 in .env

docker compose up -d
docker compose ps
docker compose logs -f

# Verify
./scripts/health-check.sh
```

**Frontend URL:** `http://SERVER_IP:8085/` (port from `FRONTEND_PORT`).

### Approach B — Transfer source and build on the server

Transfer the whole repository (`backend/`, `frontend/`, `deployment/`) to the
server, e.g. `/opt/uccdesk`, then:

```bash
cd /opt/uccdesk/deployment   # (deployment/ alongside backend/ and frontend/)
cp .env.production.example .env
# edit .env
docker compose up -d --build
docker compose ps
./scripts/health-check.sh
```

The `docker-compose.yml` build contexts point at `../backend` and `../frontend`,
so `backend/` and `frontend/` must sit next to `deployment/`.

### Architecture compatibility

Build images on a machine with the same CPU architecture as the production
server (e.g. both `amd64`). If they differ, build with the target platform:

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose -f deployment/docker-compose.yml build --platform=linux/amd64
```

## Running the deployment

```bash
cd /opt/uccdesk
chmod +x scripts/*.sh
./scripts/deploy.sh
```

`deploy.sh` checks Docker/Compose, verifies env vars, builds images only if they
are not already loaded, starts the app, waits for health checks, prints status
and the frontend URL.

## Creating the first admin user

`init.sql` intentionally seeds no users (it never inserts or resets data).
After the stack is healthy, create a `super_admin` with a bcrypt password hash:

```bash
cd /opt/uccdesk
HASH=$(docker compose exec -T backend node -e "console.log(require('bcryptjs').hashSync('CHANGE_ME_ADMIN_PASSWORD', 10))" | tr -d '\r')
docker compose exec -T mysql sh -c 'mysql -u root -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' <<SQL
INSERT INTO tbl_user (username, login_password, role, status)
VALUES ('admin', '$HASH', 'super_admin', 'active');
SQL
```

## Verification

```bash
cd /opt/uccdesk
docker compose ps
./scripts/health-check.sh
# open http://SERVER_IP:8085/ in a browser
docker compose logs -f
```

Key checks:
- Frontend `GET /` and `GET /health` return 200.
- Backend `GET /api/health` (proxied via frontend) returns 200 with
  `"database":"connected"`.
- Login at `http://SERVER_IP:8085/` works (JWT auth).
- File upload/download works (10 MB limit).
- MySQL data persists in volume `uccdesk_mysql_data`.
- Uploads persist in volume `uccdesk_uploads`.

## Updating the application

```bash
# Locally (Approach A: prebuilt images)
docker compose -f deployment/docker-compose.yml build
docker save -o uccdesk-images.tar uccdesk/frontend:latest uccdesk/backend:latest
# transfer uccdesk-images.tar to the server

# On the server
cd /opt/uccdesk
docker load -i uccdesk-images.tar
docker compose up -d

# Approach B alternative (source on server): build and recreate
cd /opt/uccdesk/deployment
docker compose up -d --build
```

Existing MySQL data and uploads are preserved (named volumes are not removed).

## Daily UCC webhook processing

The backend processes `tbl_ucc_number` rows whose `status = 'not_updated'`
on an automatic schedule that defaults to **22:00 Asia/Kolkata**, independent
of the host timezone. It runs inside the existing backend container (no
separate worker, no new public port).

### Schedule configuration
| Variable | Default | Meaning |
|---|---|---|
| `WEBHOOK_SCHEDULER_ENABLED` | `true` | Set to `false` to disable only automatic scheduling. |
| `WEBHOOK_SCHEDULE_CRON` | `0 22 * * *` | `node-cron` expression for the automatic run. |
| `WEBHOOK_SCHEDULE_TIMEZONE` | `Asia/Kolkata` | IANA timezone used to interpret the cron expression. |

The cron expression and timezone are validated at backend startup. An
explicitly configured invalid value stops startup with a configuration error
that names the invalid variable. The configured schedule and timezone are
logged at startup. After editing `.env`, recreate the backend container so
Compose applies the new environment; schedule-only changes do not require an
image rebuild:

```bash
cd /opt/uccdesk
docker compose up -d --force-recreate backend
docker compose logs backend
```

A plain `docker compose restart` reuses the existing container environment;
use the recreate command above after changing these values in `.env`.

### Overlap prevention
- `noOverlap: true` skips a scheduled run if a previous run is still active.
- A MySQL named lock (`GET_LOCK`) serializes execution across backend
  instances, so two containers never process the same record.

### Batch and retry behaviour (tunable via `.env`)
| Variable | Default | Meaning |
|---|---|---|
| `WEBHOOK_BATCH_SIZE` | `100` | Rows claimed per transaction (`FOR UPDATE SKIP LOCKED`). |
| `WEBHOOK_CONCURRENCY` | `2` | Concurrent webhook calls within a batch. |
| `WEBHOOK_TIMEOUT_MS` | `15000` | Per webhook request timeout. |
| `WEBHOOK_MAX_RETRIES` | `2` | Retries per webhook request on failure/timeout. |
| `WEBHOOK_RETRY_DELAY_MS` | `500` | Delay between retries. |
| `WEBHOOK_REQUEST_DELAY_MS` | `250` | Delay between webhook URLs for the same number. |

Rows are claimed in batches of 100 with `ORDER BY id ... FOR UPDATE SKIP LOCKED`
and fenced by `processing_job_id`, so the entire dataset is never loaded into
memory and a crashed run leaves `in_progress` rows to be recovered on the next
start.

### Webhook handling
- URLs are read from `tbl_ucc_webhook` at the start of every execution. If the
  table is empty, the job logs and exits without changing any statuses (no
  hardcoded example URL is ever used).
- Each eligible number is POSTed as `{ "number", "uccDate" }` with
  `Content-Type: application/json` to **every** configured webhook URL.
- `ucc_date` (VARCHAR) is normalized to exactly `DD-MM-YYYY HH:mm:ss` with no
  timezone conversion; invalid dates are logged, not sent, and left retryable.
- `status: true` with records → every returned record is inserted into
  `tbl_ucc_report` with `status='not_resolved'` and `dnid` copied from the
  source number's `did_number`; processing never automatically marks these rows
  `resolved`. If all webhooks succeed and at least one returned records, the
  source is marked `status='updated'`.
- `status: false` is a valid no-match response for every webhook. Valid no-match
  responses insert no report rows; if every webhook returns no matches and there
  are no technical failures, the source is marked `status='not_found'`.
- Timeout, network, non-2xx, invalid JSON, or malformed responses are technical
  failures. The source stays `not_updated` for retry, while successful records
  from other webhooks are preserved and deduplicated via `dedupe_key`.

### Schema migration (additive, safe)
A startup migration (`services/schemaMigration.js`) runs on every backend boot
and performs these additive changes and the DNID backfill:
- table `tbl_ucc_processing_job` (durable job log),
- columns `processing_job_id`, `processing_started_at` on `tbl_ucc_number`,
- column `dedupe_key` (unique) on `tbl_ucc_report`,
- nullable `dnid VARCHAR(20)` on `tbl_ucc_report`, populated from
  `tbl_ucc_number.did_number`,
- the `tbl_ucc_number.status` default → `not_updated` (fresh installs via
  `init.sql`; existing deployments via the migration).

The migration backfills only NULL `dnid` values using both `ucc_id = number.id`
and matching `ucc_file_id`; it does not guess associations or modify other
report values. Nothing is dropped, and `tbl_ucc_number.status` keeps accepting
`pending` values already in the table.

`deployment/init.sql` was updated so fresh installations default
`tbl_ucc_number.status` to `not_updated`.

### Manual trigger (super admin only)
`POST /api/ucc/processing/run` — authenticated, restricted to `super_admin`
(reuses `authMiddleware` + `requireSuperAdmin`). Returns `job_id` + `status`,
rejects with 409 while a job is running, runs non-blocking, and never returns
webhook URLs or secrets. This endpoint remains operational when
`WEBHOOK_SCHEDULER_ENABLED=false`; disabling automatic scheduling does not
disable manual processing.

### Logs
Each job logs job ID, start/completion time, selected count, updated count,
not_found count, failed/deferred count, report rows inserted, webhook
failures/timeouts, invalid date count, and batch progress. No passwords or
sensitive webhook response data are logged.

### Deploying webhook scheduler changes
Schedule and timezone changes are runtime configuration and do not require an
image rebuild. After editing `.env`, use
`docker compose up -d --force-recreate backend` as shown above. The commands
below are only needed when deploying the scheduler code with a new backend
image:

```bash
# Approach A (prebuilt images, recommended)
cd /path/to/Ucc_Desk
docker compose -f deployment/docker-compose.yml build backend
docker save -o uccdesk-images.tar uccdesk/backend:latest uccdesk/frontend:latest
# transfer uccdesk-images.tar to the server, then:
docker load -i uccdesk-images.tar
docker compose up -d   # recreate backend to pick up the new image

# Approach B (source on server)
cd /opt/uccdesk/deployment
docker compose up -d --build backend
```

The migration runs automatically on backend startup; no manual SQL is needed.
Do **not** run `docker compose down -v` (that deletes MySQL data).

## Troubleshooting

```bash
docker compose logs -f              # all logs
docker compose logs backend         # backend only
docker compose logs frontend        # nginx only
docker compose logs mysql           # mysql only
docker compose restart              # restart all
docker compose down -v              # STOP and DELETE volumes (data loss!)
```

**Security notes:**
- MySQL root/app passwords are never hardcoded; set them in `.env`.
- MySQL is bound only inside the Docker network (not `0.0.0.0`).
- Backend runs as non-root user `nodeapp`.
- `.env` and secrets are gitignored; never commit them.
