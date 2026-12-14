/**
 * Create the Monitoring Boss account (idempotent).
 *
 * Role MONITORING_BOSS: full national admin API access (classified 'admin'
 * in the guard), but the admin UI hides Safety centre, Incidents,
 * History & Audit and Settings for this role. Cycle reset additionally
 * requires an exact ADMIN/SUPER_ADMIN role, so the boss cannot run it.
 *
 * Password: generated once and printed (store it safely). Legacy scrypt
 * format so it verifies regardless of AUTH_PEPPER differences.
 * Re-running reports the existing account; --reset-password rotates.
 */
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))

const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
if (!m) {
  console.error('No DATABASE_URL in .env')
  process.exit(1)
}
const sql = neon(m[1].trim())
const run = (stmt) => sql([stmt])

const EMAIL = 'monitoring.boss@waec.org'
const RESET = process.argv.includes('--reset-password')

function legacyScryptHash(password) {
  const salt = crypto.randomBytes(32).toString('hex')
  const key = crypto.scryptSync(password, salt, 64)
  return `${salt}:${key.toString('hex')}`
}

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%'
  let out = ''
  const bytes = crypto.randomBytes(18)
  for (let i = 0; i < 18; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

;(async () => {
  const existing = await run(`SELECT id, email, role FROM "user" WHERE email = '${EMAIL}' LIMIT 1`)
  let generated = null

  if (existing.length === 0) {
    generated = generatePassword()
    await run(
      `INSERT INTO "user" (
         id, name, email, "emailVerified", "createdAt", "updatedAt",
         staff_id, phone, group_name, group_id, is_group_leader, role, status,
         region_id, must_change_password, password_hash, is_system_owner
       ) VALUES (
         'usr-monitoring-boss', 'National Monitoring Boss', '${EMAIL}', true, now(), now(),
         'WAEC-HQ-002', '', 'HQ Command', NULL, false, 'MONITORING_BOSS', 'ACTIVE',
         'reg-ashanti', false, '${legacyScryptHash(generated)}', false
       )`,
    )
    console.log('Created monitoring boss account:', EMAIL)
  } else {
    console.log('Monitoring boss account already exists:', existing[0])
    if (existing[0].role !== 'MONITORING_BOSS') {
      await run(`UPDATE "user" SET role = 'MONITORING_BOSS' WHERE email = '${EMAIL}'`)
      console.log('Role corrected to MONITORING_BOSS')
    }
  }

  if (RESET) {
    generated = generatePassword()
    await run(
      `UPDATE "user" SET password_hash = '${legacyScryptHash(generated)}' WHERE email = '${EMAIL}'`,
    )
    console.log('Password rotated.')
  }

  if (generated) {
    console.log('\n=== MONITORING BOSS LOGIN (store safely, shown once) ===')
    console.log('Email:    ', EMAIL)
    console.log('Password:', generated)
    console.log('Staff ID: WAEC-HQ-002')
  } else {
    console.log('\nPassword unchanged (use --reset-password to rotate).')
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
