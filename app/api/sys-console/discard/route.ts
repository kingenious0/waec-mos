import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { requireSystemOwner } from '@/lib/auth/guard'

/** Discard drafts — owner only: preview_enabled := live_enabled everywhere. */
export async function POST(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ error: 'Database unavailable' }, { status: 503 })
  }
  try {
    const rows = await db.select().from(schema.appFeatureFlags)
    for (const row of rows) {
      if (row.previewEnabled !== row.liveEnabled) {
        await db
          .update(schema.appFeatureFlags)
          .set({ previewEnabled: row.liveEnabled, updatedAt: new Date() })
          .where(eq(schema.appFeatureFlags.key, row.key))
      }
    }
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Could not discard drafts' }, { status: 500 })
  }
}
