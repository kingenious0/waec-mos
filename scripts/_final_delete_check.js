const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))
const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
const sql = neon(m[1].trim())
const BASE = 'https://waec-mos-prd.vercel.app'
;(async () => {
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE, Referer: `${BASE}/login` },
    body: JSON.stringify({ identifier: 'Emthead@gmail.com', password: 'Admin@123', keepSignedIn: true }),
  })
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0]
  const headers = { Cookie: cookie, Origin: BASE, Referer: `${BASE}/admin` }
  for (const id of ['usr-off-1796009852210']) {
    const del = await fetch(`${BASE}/api/officers?id=${id}`, { method: 'DELETE', headers })
    console.log('DELETE Kingenious:', del.status, (await del.text()).slice(0, 140))
  }
  const probe = await sql([`SELECT id, name FROM "user" WHERE staff_id = 'PROBE-DEL-001'`])
  console.log('probe rows in DB:', probe.length)
  if (probe.length) {
    const del2 = await fetch(`${BASE}/api/officers?id=${probe[0].id}`, { method: 'DELETE', headers })
    console.log('DELETE probe:', del2.status, (await del2.text()).slice(0, 140))
  }
  const check = await sql([
    `SELECT id, name FROM "user" WHERE id IN ('usr-off-1796009852210') OR staff_id = 'PROBE-DEL-001'`,
  ])
  console.log('remaining rows (expect 0):', check.length)
})().catch((e) => { console.error(e); process.exit(1) })
