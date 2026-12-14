/** operations.include_weekends — weekend sittings toggle (idempotent). */
const path = require('path')
const fs = require('fs')
const { neon } = require(path.resolve('node_modules/@neondatabase/serverless'))
const env = fs.readFileSync('.env', 'utf-8')
const m = env.match(/DATABASE_URL=([^\r\n]+)/)
if (!m) { console.error('No DATABASE_URL in .env'); process.exit(1) }
const sql = neon(m[1].trim())
;(async () => {
  await sql([`ALTER TABLE operations ADD COLUMN IF NOT EXISTS include_weekends boolean NOT NULL DEFAULT false`])
  const cols = await sql([`SELECT column_name, data_type, column_default FROM information_schema.columns WHERE table_name='operations' AND column_name='include_weekends'`])
  console.log('include_weekends:', cols[0])
  const nov = await sql([`UPDATE operations SET include_weekends = true WHERE upper(cycle_type) = 'NOVDEC' AND include_weekends = false RETURNING id`])
  console.log('NOVDEC series switched to weekends:', nov.length)
})().catch((e) => { console.error(e); process.exit(1) })
