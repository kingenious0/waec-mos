const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))
const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
const sql = neon(m[1].trim())
;(async () => {
  const row = await sql([
    `SELECT id, name, email, staff_id, status FROM "user" WHERE id = 'usr-off-1796009852210'`,
  ])
  console.log('DB row:', row)
  const byStaff = await sql([
    `SELECT id, name, staff_id, status FROM "user" WHERE staff_id = 'WAEC-ASH-183'`,
  ])
  console.log('by staff WAEC-ASH-183:', byStaff)
  const all = await sql([
    `SELECT id, name, staff_id FROM "user" WHERE role = 'FIELD_OFFICER' AND is_system_owner = false ORDER BY name`,
  ])
  console.log('all officers:', all.map((o) => `${o.name} (${o.staff_id}, ${o.id})`))
})().catch((e) => { console.error(e); process.exit(1) })
