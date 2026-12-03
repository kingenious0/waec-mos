/**
 * Make examination_centers.center_code nullable.
 *
 * Requirement: imported schools may arrive without a centre code; do not fake
 * an IMP-XXXX placeholder. Keep the UNIQUE constraint (Postgres allows multiple
 * NULLs). Idempotent.
 */
const path = require('path');
const fs = require('fs');
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'));

const env = fs.readFileSync('.env', 'utf-8');
const m = env.match(/DATABASE_URL=([^\r\n]+)/);
if (!m) { console.error('No DATABASE_URL in .env'); process.exit(1); }
const sql = neon(m[1].trim());

(async () => {
  const cols = await sql`
    SELECT column_name, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'examination_centers' AND column_name = 'center_code'`;
  console.log('before:', cols[0]);
  await sql`ALTER TABLE examination_centers ALTER COLUMN center_code DROP NOT NULL`;
  const after = await sql`
    SELECT column_name, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'examination_centers' AND column_name = 'center_code'`;
  console.log('after:', after[0]);
})().catch((e) => { console.error(e); process.exit(1); });
