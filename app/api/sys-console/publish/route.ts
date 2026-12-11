import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import { sql } from 'drizzle-orm'
import { requireSystemOwner } from '@/lib/auth/guard'

/**
 * "Push Changes to Live" — owner only. Delegates to the atomic Postgres RPC
 * publish_feature_flags(), which copies preview -> live for every flag and
 * bumps system_config_state.config_version in one transaction.
 */
export async function POST(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ error: 'Database unavailable' }, { status: 503 })
  }
  try {
    const result = await db.execute(
      sql`SELECT publish_feature_flags(${gate.user.id}, true) AS version`,
    )
    const rows = (result as unknown as Array<Record<string, unknown>>).flatMap((r) =>
      Array.isArray(r) ? r : [r],
    ) as Array<Record<string, unknown>>
    const version = Number(rows[0]?.version ?? rows[0]?.publish_feature_flags ?? 0) || null
    return NextResponse.json({ success: true, version })
  } catch (err) {
    console.error('publish_feature_flags failed:', err)
    return NextResponse.json({ error: 'Publish failed. Try again.' }, { status: 500 })
  }
}
