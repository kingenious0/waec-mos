import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import { sql } from 'drizzle-orm'
import { requireSystemOwner } from '@/lib/auth/guard'

/** GET — owner only: protected-account status + anti-lockout verification. */
export async function GET(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error

  let triggerActive = false
  if (isLiveDatabase && db) {
    try {
      const result = await db.execute(
        sql`SELECT EXISTS (
              SELECT 1 FROM pg_trigger
              WHERE tgname = 'protect_system_owner' AND NOT tgisinternal
            ) AS active`,
      )
      const rows = result as unknown as Array<Record<string, unknown>>
      const first = Array.isArray(rows) ? (rows[0] as Record<string, unknown>) : undefined
      triggerActive = Boolean(first?.active)
    } catch {
      triggerActive = false
    }
  }

  return NextResponse.json({
    success: true,
    owner: {
      id: gate.user.id,
      name: gate.user.name,
      role: gate.user.role,
      regionName: gate.user.regionName,
      isSystemOwner: true,
    },
    antiLockoutActive: triggerActive,
  })
}
