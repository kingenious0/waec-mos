const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))
const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
const sql = neon(m[1].trim())
const ID = 'usr-off-1796009852210'
;(async () => {
  // Login as HQ admin, delete, then poll DB row existence.
  const loginRes = await fetch('https://waec-mos-prd.vercel.app/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://waec-mos-prd.vercel.app', Referer: 'https://waec-mos-prd.vercel.app/login' },
    body: JSON.stringify({ identifier: 'Emthead@gmail.com', password: 'Admin@123', keepSignedIn: true }),
  })
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0]
  console.log('login:', loginRes.status, cookie ? 'cookie ok' : 'NO COOKIE')
  const del = await fetch(`https://waec-mos-prd.vercel.app/api/officers?id=${ID}`, {
    method: 'DELETE',
    headers: { Cookie: cookie, Origin: 'https://waec-mos-prd.vercel.app', Referer: 'https://waec-mos-prd.vercel.app/admin' },
  })
  console.log('DELETE:', del.status, await del.text().then((t) => t.slice(0, 160)))
  for (let i = 0; i < 4; i++) {
    const rows = await sql([`SELECT id, name FROM "user" WHERE id = '${ID}'`])
    console.log(`check ${i}: rows=${rows.length}`)
    await new Promise((r) => setTimeout(r, 4000))
  }
})().catch((e) => { console.error(e); process.exit(1) })
