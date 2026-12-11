/**
 * Telemetry archive table — "Clear Logs" now ARCHIVES rows here instead of
 * deleting them, so cleared logs can be restored from the console.
 * Idempotent.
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
const run = (stmt) => sql([stmt])

;(async () => {
  await run(`
    CREATE TABLE IF NOT EXISTS system_telemetry_archive (
      id uuid PRIMARY KEY,
      event_type text NOT NULL,
      route text,
      message text,
      stack_trace text,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      user_id text,
      user_role text,
      created_at timestamptz NOT NULL,
      cleared_at timestamptz NOT NULL DEFAULT now(),
      cleared_by text
    )`)
  await run(`CREATE INDEX IF NOT EXISTS system_telemetry_archive_cleared_idx ON system_telemetry_archive (cleared_at DESC)`)
  console.log('system_telemetry_archive ready')
  const counts = await run(
    `SELECT (SELECT COUNT(*)::int FROM system_telemetry) AS live_rows,
            (SELECT COUNT(*)::int FROM system_telemetry_archive) AS archived_rows`,
  )
  console.log('counts:', counts)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
