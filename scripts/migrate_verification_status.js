/**
 * Add verification_status column to examination_centers.
 *
 * Values: 'verified' | 'provisional' | 'unverified'
 * Default: 'unverified'
 * Idempotent — safe to re-run.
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
    SELECT column_name, data_type, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'examination_centers' AND column_name = 'verification_status'`;
  if (cols.length > 0) {
    console.log('verification_status already exists:', cols[0]);
    return;
  }

  await sql`
    ALTER TABLE examination_centers
    ADD COLUMN verification_status text NOT NULL DEFAULT 'unverified'`;

  const after = await sql`
    SELECT column_name, data_type, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'examination_centers' AND column_name = 'verification_status'`;
  console.log('Added verification_status:', after[0]);

  // Backfill any existing centres that might have been imported with codes as 'verified'
  // (centres created via import with an official code are likely verified; others stay 'unverified')
  await sql`
    UPDATE examination_centers
    SET verification_status = 'verified'
    WHERE center_code IS NOT NULL AND center_code <> ''`;
  console.log('Backfilled verified status for centres with official codes');
})().catch((e) => { console.error(e); process.exit(1); });
