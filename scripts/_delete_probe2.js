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
  const headers = { Cookie: cookie, 'Content-Type': 'application/json', Origin: BASE, Referer: `${BASE}/admin` }

  const create = await fetch(`${BASE}/api/officers`, {
    method: 'POST', headers,
    body: JSON.stringify({
      name: 'Probe Officer DeleteTest',
      phone: '0506999888',
      staffId: 'PROBE-DEL-001',
      assignedCenter: 'Feyiase Senior High School',
      region: 'Ashanti Region',
      group: 'Group 1',
    }),
  })
  const created = await create.json().catch(() => ({}))
  console.log('create:', create.status, JSON.stringify(created).slice(0, 200))
  const newId = created.officer?.id
  if (!newId) { console.log('no id returned — aborting'); return }

  const localRows = await sql([`SELECT id, name FROM "user" WHERE id = '${newId}'`])
  console.log('local DB row after create:', localRows.length)

  const del = await fetch(`${BASE}/api/officers?id=${newId}`, { method: 'DELETE', headers })
  console.log('DELETE:', del.status, (await del.text()).slice(0, 160))

  const after = await sql([`SELECT id, name FROM "user" WHERE id = '${newId}'`])
  console.log('local DB row after delete:', after.length)
})().catch((e) => { console.error(e); process.exit(1) })
