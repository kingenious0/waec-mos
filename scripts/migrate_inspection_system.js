/**
 * Inspection system migration (idempotent):
 *  - inspection_visits: immutable denormalized check-in records
 *  - user.group_id FK -> field_groups (backfilled from group_name)
 *  - operations.cycle_type (BECE | WASSCE | NOVDEC | OTHER)
 *  - examination_centers.excluded_from_ops (standalone technical institutes)
 *  - partial unique index: at most one non-owner ADMIN account
 *
 * Technical-institute rule: exclude standalone technical/vocational
 * institutes; RETAIN anything with Senior High / SHS / SHTS in the name.
 * The matched list is printed before flags are applied.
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

const STATEMENTS = [
  `ALTER TABLE "user" ADD COLUMN IF NOT EXISTS group_id text REFERENCES field_groups(id) ON DELETE SET NULL`,
  `ALTER TABLE operations ADD COLUMN IF NOT EXISTS cycle_type text NOT NULL DEFAULT 'WASSCE'`,
  `ALTER TABLE examination_centers ADD COLUMN IF NOT EXISTS excluded_from_ops boolean NOT NULL DEFAULT false`,
  `CREATE TABLE IF NOT EXISTS inspection_visits (
     id text PRIMARY KEY,
     operation_id text REFERENCES operations(id) ON DELETE SET NULL,
     cycle_type text,
     officer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
     officer_name text NOT NULL,
     group_id text REFERENCES field_groups(id) ON DELETE SET NULL,
     group_name_snapshot text,
     leader_name_snapshot text,
     region_snapshot text,
     district_snapshot text,
     center_id text NOT NULL REFERENCES examination_centers(id) ON DELETE CASCADE,
     school_name text NOT NULL,
     school_code text,
     matched_exam_paper text,
     session_slot text,
     gps_lat decimal(10,7),
     gps_lng decimal(11,7),
     gps_accuracy_m integer,
     distance_m integer,
     geofence_status text NOT NULL DEFAULT 'INSIDE',
     photo_id text REFERENCES evidence_photos(id) ON DELETE SET NULL,
     visited_at timestamptz NOT NULL DEFAULT now(),
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS inspection_visits_officer_idx ON inspection_visits (officer_id, visited_at DESC)`,
  `CREATE INDEX IF NOT EXISTS inspection_visits_center_idx ON inspection_visits (center_id, visited_at DESC)`,
  `CREATE INDEX IF NOT EXISTS inspection_visits_operation_idx ON inspection_visits (operation_id, visited_at DESC)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS user_single_admin_idx ON "user" ((role)) WHERE role = 'ADMIN' AND is_system_owner = false`,
]

function isStandaloneTechnical(name) {
  const n = String(name || '').toLowerCase()
  if (/senior high|s\.h\.s\b|\bshs\b|shts/.test(n)) return false
  return /technical institute|technical training|vocational|\bnvti\b|\btvet\b|\btechnical\b/.test(n)
}

;(async () => {
  for (const stmt of STATEMENTS) {
    await run(stmt)
    console.log('ok:', stmt.slice(0, 72).replace(/\s+/g, ' '), '…')
  }

  // Backfill user.group_id from legacy group_name (+ region tie-break).
  const groups = await run(`SELECT id, name, region_id FROM field_groups`)
  const users = await run(
    `SELECT id, group_name, group_id, region_id FROM "user" WHERE group_name IS NOT NULL AND group_id IS NULL`,
  )
  let backfilled = 0
  for (const u of users) {
    const candidates = groups.filter(
      (g) => g.name.toLowerCase() === String(u.group_name).toLowerCase(),
    )
    if (!candidates.length) continue
    const pick =
      candidates.find((g) => g.region_id === u.region_id) || candidates[0]
    await run(`UPDATE "user" SET group_id = '${pick.id}' WHERE id = '${u.id}'`)
    backfilled++
  }
  console.log(`group_id backfilled: ${backfilled}/${users.length}`)

  // Technical-institute exclusion (review printed list; flag is reversible).
  const centres = await run(
    `SELECT id, center_name AS name, excluded_from_ops FROM examination_centers ORDER BY center_name`,
  )
  const matched = centres.filter((c) => isStandaloneTechnical(c.name))
  console.log(`\nStandalone technical institutes matched (${matched.length}):`)
  for (const c of matched) console.log(` - ${c.name}${c.excluded_from_ops ? ' (already excluded)' : ''}`)
  let flagged = 0
  for (const c of matched) {
    if (c.excluded_from_ops) continue
    await run(`UPDATE examination_centers SET excluded_from_ops = true WHERE id = '${c.id}'`)
    flagged++
  }
  console.log(`flagged excluded_from_ops: ${flagged}`)

  const visits = await run(`SELECT COUNT(*)::int AS c FROM inspection_visits`)
  console.log('inspection_visits rows:', visits[0].c)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
