const crypto = require('crypto')
const BASE = 'https://waec-mos-prd.vercel.app'
const ORIGIN = { Origin: BASE, Referer: `${BASE}/login`, 'Content-Type': 'application/json' }

async function login(body) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: ORIGIN, body: JSON.stringify(body) })
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0]
  const data = await res.json().catch(() => ({}))
  return { cookie, data, status: res.status }
}

;(async () => {
  const officer = await login({ phone: '0506746307', pin: '4745', keepSignedIn: true })
  console.log('officer login:', officer.status, officer.data?.user?.role)
  const oc = { Cookie: officer.cookie, 'Content-Type': 'application/json' }

  const centresRes = await fetch(`${BASE}/api/centers`, { headers: oc })
  const centresData = await centresRes.json().catch(() => ({}))
  const centres = centresData.centers || []
  const kufuor = centres.find((c) => /Kufuor/i.test(c.name || ''))
  console.log(`centres listed: ${centres.length}; J.A. Kufuor present: ${Boolean(kufuor)} (must be false)`)
  const target = centres.find((c) => (c.regionName || '') === 'Ashanti Region') || centres[0]
  console.log('target centre:', target?.name, target?.lat, target?.lng)

  // 1) Missing photo -> 400
  const noPhoto = await fetch(`${BASE}/api/field/inspections`, {
    method: 'POST', headers: oc,
    body: JSON.stringify({ centerId: target.id, lat: target.lat, lng: target.lng }),
  })
  console.log('POST without photo status:', noPhoto.status, '(expect 400)')

  // 2) With photo -> 201-ish 200
  const photoDataUrl = 'data:image/jpeg;base64,' + crypto.randomBytes(1600).toString('base64')
  const ok = await fetch(`${BASE}/api/field/inspections`, {
    method: 'POST', headers: oc,
    body: JSON.stringify({ centerId: target.id, lat: Number(target.lat), lng: Number(target.lng), accuracyM: 12, photoDataUrl }),
  })
  const okData = await ok.json().catch(() => ({}))
  console.log('POST with photo status:', ok.status, JSON.stringify(okData.visit || okData).slice(0, 220))

  // 3) Own list includes it
  const mine = await (await fetch(`${BASE}/api/field/inspections`, { headers: oc })).json().catch(() => ({}))
  console.log('own visits:', (mine.visits || []).length, mine.visits?.[0]?.schoolName || '')

  // 4) Meta as officer -> 404
  const meta = await fetch(`${BASE}/api/field/inspections?meta=1`, { headers: oc })
  console.log('officer meta status:', meta.status, '(expect 404)')

  // 5) Admin meta + list
  const admin = await login({ identifier: 'admin@waec.org', password: 'Admin@123', keepSignedIn: true })
  console.log('admin login:', admin.status)
  const ac = { Cookie: admin.cookie }
  const meta2 = await fetch(`${BASE}/api/field/inspections?meta=1`, { headers: ac })
  const metaData = await meta2.json().catch(() => ({}))
  console.log('admin meta status:', meta2.status, 'operations:', (metaData.operations || []).length, 'regions:', (metaData.regions || []).length)
  const all = await (await fetch(`${BASE}/api/field/inspections`, { headers: ac })).json().catch(() => ({}))
  console.log('admin all visits:', (all.visits || []).length)
})().catch((e) => { console.error(e); process.exit(1) })
