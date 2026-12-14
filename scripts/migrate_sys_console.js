/**
 * Stealth Developer Control Plane schema (idempotent):
 *  - user.is_system_owner flag + protect_system_owner anti-lockout trigger
 *  - system_telemetry, app_feature_flags (seeded), system_config_state
 *  - publish_feature_flags() atomic publish RPC
 *  - grants is_system_owner to the developer account (admin@waec.org)
 *
 * NOTE on RLS: this app connects to Postgres as the table owner through
 * Drizzle, so Postgres RLS would not isolate API reads. SELECT/DELETE on
 * telemetry and all flag publishing are enforced owner-only at the API layer
 * (requireSystemOwner) — same effect, no risk of locking the app out.
 */
const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))

const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
if (!m) {
  console.error('No DATABASE_URL in .env')
  process.exit(1)
}
const sql = neon(m[1].trim())

const STATEMENTS = [
  `ALTER TABLE "user" ADD COLUMN IF NOT EXISTS is_system_owner boolean NOT NULL DEFAULT false`,

  `CREATE TABLE IF NOT EXISTS system_telemetry (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     event_type text NOT NULL,
     route text,
     message text,
     stack_trace text,
     metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
     user_id text,
     user_role text,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS system_telemetry_created_idx ON system_telemetry (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS system_telemetry_type_idx ON system_telemetry (event_type, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS app_feature_flags (
     key text PRIMARY KEY,
     name text NOT NULL,
     description text,
     category text NOT NULL,
     preview_enabled boolean NOT NULL DEFAULT true,
     live_enabled boolean NOT NULL DEFAULT true,
     config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,

  `CREATE TABLE IF NOT EXISTS system_config_state (
     id integer PRIMARY KEY,
     config_version integer NOT NULL DEFAULT 1,
     last_published_at timestamptz NOT NULL DEFAULT now(),
     published_by text
   )`,
  `INSERT INTO system_config_state (id, config_version) VALUES (1, 1)
     ON CONFLICT (id) DO NOTHING`,

  // Seed flags (live = preview at first publish baseline).
  `INSERT INTO app_feature_flags (key, name, description, category, preview_enabled, live_enabled, config_json) VALUES
     ('live_map', 'Live Command Map', 'HQ live fleet map module', 'admin_modules', true, true, '{}'::jsonb),
     ('field_groups', 'Field Groups & Daily Assignments', 'Groups, leaders and daily school plans', 'admin_modules', true, true, '{}'::jsonb),
     ('exam_centres', 'Exam Centres Directory', 'Centres register, import and export', 'admin_modules', true, true, '{}'::jsonb),
     ('sos_alerts', 'Emergency SOS Distress System', 'Officer SOS beacon and HQ handling', 'security_gps', true, true, '{}'::jsonb),
     ('gps_auto_shutoff', 'Battery-Saver GPS Auto-Shutoff', 'Pause GPS pings on low battery', 'security_gps', true, true, '{}'::jsonb),
     ('strict_geofence_checkin', 'Strict Live-Location Check-In Lock', 'Require live GPS inside the centre geofence to check in', 'security_gps', true, true, '{}'::jsonb),
     ('daily_summary_reports', 'Daily Summary Report Form [V2]', 'Officer end-of-day summary form', 'officer_modules', false, false, '{}'::jsonb),
     ('malpractice_vault', 'Malpractice Evidence Vault [V2]', 'Sealed malpractice evidence storage', 'officer_modules', false, false, '{}'::jsonb),
     ('maintenance_mode', 'Global Maintenance Banner', 'Show a system-wide maintenance notice', 'system_wide', false, false, '{}'::jsonb)
   ON CONFLICT (key) DO NOTHING`,

  // NOTE: no account is auto-flagged here anymore. The owner account is
  // created/flagged exclusively by scripts/create_system_owner.js so that
  // re-running this migration can never re-flag the HQ admin account.

  // Anti-lockout: sensitive changes to the owner row require the transaction
  // to declare itself the owner via set_config('app.is_system_owner','true').
  `CREATE OR REPLACE FUNCTION protect_system_owner() RETURNS trigger AS $$
   BEGIN
     IF OLD.is_system_owner IS TRUE THEN
       IF COALESCE(current_setting('app.is_system_owner', true), '') = 'true' THEN
         RETURN COALESCE(NEW, OLD);
       END IF;
       IF TG_OP = 'DELETE' THEN
         RAISE EXCEPTION 'Operation denied: Protected system account';
       END IF;
       IF NEW.is_system_owner IS DISTINCT FROM OLD.is_system_owner
          OR NEW.status IS DISTINCT FROM OLD.status
          OR NEW.pin IS DISTINCT FROM OLD.pin
          OR NEW.password_hash IS DISTINCT FROM OLD.password_hash
          OR NEW.role IS DISTINCT FROM OLD.role
          OR NEW.email IS DISTINCT FROM OLD.email THEN
         RAISE EXCEPTION 'Operation denied: Protected system account';
       END IF;
     END IF;
     -- IMPORTANT: non-owner rows must RETURN the row (DELETE: OLD, UPDATE: NEW).
     -- Falling off the end returns NULL, which silently SKIPS the operation.
     RETURN COALESCE(NEW, OLD);
   END;
   $$ LANGUAGE plpgsql`,
  `DROP TRIGGER IF EXISTS protect_system_owner ON "user"`,
  `CREATE TRIGGER protect_system_owner
     BEFORE UPDATE OR DELETE ON "user"
     FOR EACH ROW EXECUTE FUNCTION protect_system_owner()`,

  // Atomic publish: preview -> live + version bump. Caller (API) must have
  // verified the actor is the system owner; the flag is re-checked here.
  `CREATE OR REPLACE FUNCTION publish_feature_flags(p_actor_id text DEFAULT NULL, p_actor_is_owner boolean DEFAULT false)
   RETURNS integer AS $$
   DECLARE v_version integer;
   BEGIN
     IF NOT COALESCE(p_actor_is_owner, false) THEN
       RAISE EXCEPTION 'Operation denied: publish_feature_flags is system-owner only';
     END IF;
     UPDATE app_feature_flags SET live_enabled = preview_enabled, updated_at = now();
     UPDATE system_config_state
        SET config_version = config_version + 1, last_published_at = now(), published_by = p_actor_id
      WHERE id = 1
      RETURNING config_version INTO v_version;
     IF v_version IS NULL THEN
       INSERT INTO system_config_state (id, config_version, last_published_at, published_by)
       VALUES (1, 2, now(), p_actor_id) RETURNING config_version INTO v_version;
     END IF;
     RETURN v_version;
   END;
   $$ LANGUAGE plpgsql`,
]

;(async () => {
  const run = (stmt) => sql([stmt])
  for (const stmt of STATEMENTS) {
    await run(stmt)
    console.log('ok:', stmt.slice(0, 70).replace(/\s+/g, ' '), '…')
  }
  const owners = await run(
    `SELECT id, email, role, is_system_owner FROM "user" WHERE is_system_owner = true`,
  )
  console.log('system owners:', owners)
  const flags = await run(
    `SELECT key, preview_enabled, live_enabled FROM app_feature_flags ORDER BY key`,
  )
  console.log('flags:', flags)
  const state = await run(`SELECT * FROM system_config_state WHERE id = 1`)
  console.log('config state:', state)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
