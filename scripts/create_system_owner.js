/**
 * Create the separate stealth system-owner account and move the flag onto it.
 *
 *  - New account: system.owner@waec.org (SUPER_ADMIN role, is_system_owner=true)
 *  - Password: generated once and printed by this script (store it safely;
 *    rotate it any time from the console Guard tab). Hashed with the legacy
 *    scrypt format the verifier still accepts, so it works regardless of
 *    AUTH_PEPPER differences between environments.
 *  - The old HQ account (usr-admin-hq) has is_system_owner cleared inside a
 *    Pool transaction that declares owner context (protect_system_owner
 *    trigger), restoring it to a normal admin login.
 *
 * Idempotent: re-running reports the existing owner instead of duplicating.
 * Pass --reset-password to also rotate the owner password.
 */
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { neon, neonConfig, Pool } = require(path.resolve('node_modules/@neondatabase/serverless'))
try {
  neonConfig.webSocketConstructor = require(path.resolve('node_modules/ws'))
} catch {}

const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
if (!m) {
  console.error('No DATABASE_URL in .env')
  process.exit(1)
}
const connectionString = m[1].trim()
const sql = neon(connectionString)

const OWNER_EMAIL = 'system.owner@waec.org'
const OWNER_ID = 'usr-system-owner'
const RESET = process.argv.includes('--reset-password')

function legacyScryptHash(password) {
  const salt = crypto.randomBytes(32).toString('hex')
  const key = crypto.scryptSync(password, salt, 64)
  return `${salt}:${key.toString('hex')}`
}

function generatePassword() {
  // 18 chars, unambiguous alphabet.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%'
  let out = ''
  const bytes = crypto.randomBytes(18)
  for (let i = 0; i < 18; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

;(async () => {
  const existing = await sql([
    `SELECT id, email, is_system_owner FROM "user" WHERE email = '${OWNER_EMAIL}' LIMIT 1`,
  ])

  let generated = null
  if (existing.length === 0) {
    generated = generatePassword()
    const hash = legacyScryptHash(generated)
    await sql([
      `INSERT INTO "user" (
         id, name, email, "emailVerified", "createdAt", "updatedAt",
         staff_id, phone, group_name, is_group_leader, role, status,
         must_change_password, password_hash, is_system_owner
       ) VALUES (
         '${OWNER_ID}', 'System Owner', '${OWNER_EMAIL}', true, now(), now(),
         'WAEC-HQ-000', '', 'HQ Command', true, 'SUPER_ADMIN', 'ACTIVE',
         false, '${hash}', true
       )`,
    ])
    console.log('Created system owner account:', OWNER_EMAIL)
  } else {
    console.log('System owner account already exists:', existing[0])
    if (!existing[0].is_system_owner) {
      await sql([
        `UPDATE "user" SET is_system_owner = true WHERE email = '${OWNER_EMAIL}'`,
      ])
      console.log('Flag ensured on existing owner account')
    }
  }

  if (RESET) {
    generated = generatePassword()
    const hash = legacyScryptHash(generated)
    const pool = new Pool({ connectionString })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`SELECT set_config('app.is_system_owner','true',true)`)
      await client.query('UPDATE "user" SET password_hash = $1 WHERE email = $2', [
        hash,
        OWNER_EMAIL,
      ])
      await client.query('COMMIT')
    } catch (e) {
      try { await client.query('ROLLBACK') } catch {}
      throw e
    } finally {
      client.release()
      await pool.end()
    }
    console.log('Owner password rotated.')
  }

  // Move the flag OFF the old HQ account (trigger-safe transaction).
  const pool = new Pool({ connectionString })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT set_config('app.is_system_owner','true',true)`)
    await client.query(
      `UPDATE "user" SET is_system_owner = false WHERE id = 'usr-admin-hq' AND is_system_owner = true`,
    )
    await client.query('COMMIT')
    console.log('Cleared is_system_owner from usr-admin-hq (normal admin again)')
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
    await pool.end()
  }

  const owners = await sql([
    `SELECT id, name, email, role, is_system_owner FROM "user" WHERE is_system_owner = true`,
  ])
  console.log('system owners now:', owners)

  if (generated) {
    console.log('\n=== NEW SYSTEM OWNER LOGIN (store safely, shown once) ===')
    console.log('Email:   ', OWNER_EMAIL)
    console.log('Password:', generated)
    console.log('Staff ID: WAEC-HQ-000')
  } else {
    console.log('\nOwner password unchanged (use --reset-password to rotate).')
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
