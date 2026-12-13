const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))
const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
const sql = neon(m[1].trim())
;(async () => {
  const rows = await sql([
    `SELECT id, email, role, status, failed_login_attempts, locked_until, lockout_count, must_change_password
       FROM "user" WHERE email IN ('admin@waec.org','system.owner@waec.org')`,
  ])
  console.log(JSON.stringify(rows, null, 2))
  const offs = await sql([
    `SELECT id, name, staff_id, status FROM "user" WHERE staff_id = 'WAEC-ASH-183'`,
  ])
  console.log('WAEC-ASH-183:', offs)
  const assigned = await sql([
    `SELECT COUNT(*)::int AS c FROM incidents WHERE assigned_to = 'usr-off-1796009852210'`,
  ])
  console.log('incidents assignedTo blocker:', assigned)
})().catch((e) => { console.error(e); process.exit(1) })
