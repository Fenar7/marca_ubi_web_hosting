# Supabase Free-Tier Continuity & Weekly Encrypted Backup Runbook

## 1. 48-Hour Keepalive & Stale Media Sweep
- **Endpoint:** `POST /api/hub/cron/keepalive-and-sweep` (also accepts `GET` with `Authorization: Bearer <CRON_SECRET>`).
- **Schedule:** Every 48 hours at `03:00 UTC` via `.github/workflows/hub-continuity-and-backup.yml`.
- **Actions Performed:**
  1. Calls `public.hub_keepalive_ping()` (`service_role`) to keep the Supabase PostgreSQL project active and prevent 7-day Free-Tier auto-pause.
  2. Calls `public.sweep_stale_hub_media_reservations()` (`service_role`) to release expired `reserved` slots in `public.hub_storage_usage`.
  3. Reports `usedBytes` and `warnThresholdReached` (`>= 650 MiB` warning / `800 MiB` hard cap).

## 2. Weekly Encrypted `pg_dump` Backup & Restore
- **Schedule:** Every Sunday at `04:00 UTC` via `.github/workflows/hub-continuity-and-backup.yml`.
- **Encryption:** AES-256-CBC with PBKDF2 (`openssl enc -aes-256-cbc -pbkdf2 -salt`), stored as a 30-day GitHub Actions artifact (`hub_backup_<YYYYMMDD_HHMMSS>.dump.enc`).
- **Required Repository Secrets:**
  - `PRODUCTION_SITE_URL`
  - `CRON_SECRET`
  - `SUPABASE_DB_URL`
  - `HUB_BACKUP_PASSPHRASE`
- **Emergency Restore Procedure:**
  1. Download `client-hub-weekly-backup` artifact from GitHub Actions.
  2. Decrypt: `openssl enc -d -aes-256-cbc -pbkdf2 -in hub_backup_YYYYMMDD_HHMMSS.dump.enc -out hub_backup.dump -pass pass:<HUB_BACKUP_PASSPHRASE>`
  3. Restore: `pg_restore --clean --if-exists --no-owner --no-acl -d "$TARGET_DATABASE_URL" hub_backup.dump`
