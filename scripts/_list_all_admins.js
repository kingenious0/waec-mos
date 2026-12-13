const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))
const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
const sql = neon(m[1].trim())
;(async () => {
  const rows = await sql([
    `SELECT id, name, email, staff_id, role, status, is_system_owner, "createdAt" FROM "user"
      WHERE role IN ('ADMIN','SUPER_ADMIN','REGIONAL_COORD','SUPERVISOR') ORDER BY "createdAt"`,
  ])
  console.log(JSON.stringify(rows, null, 2))
  const byId = await sql([`SELECT id, name, email, role FROM "user" WHERE id = 'usr-admin-hq'`])
  console.log('usr-admin-hq:', byId)
})().catch((e) => { console.error(e); process.exit(1) })
