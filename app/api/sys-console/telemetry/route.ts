import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { desc, inArray } from 'drizzle-orm'
import { requireSystemOwner } from '@/lib/auth/guard'

const FILTERS: Record<string, string[]> = {
  all: [],
  api: ['api_error'],
  client: ['client_error'],
  gps_auth: ['auth_event'],
  actions: ['action'],
  page_views: ['page_view'],
}

/** GET — owner only: recent telemetry rows, optionally filtered by group. */
export async function GET(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ success: true, rows: [] })
  }
  try {
    const filter = request.nextUrl.searchParams.get('filter') || 'all'
    const types = FILTERS[filter] ?? []
    const limit = Math.min(200, Math.max(1, Number(request.nextUrl.searchParams.get('limit') || 100)))

    const rows = types.length
      ? await db
          .select()
          .from(schema.systemTelemetry)
          .where(inArray(schema.systemTelemetry.eventType, types))
          .orderBy(desc(schema.systemTelemetry.createdAt))
          .limit(limit)
      : await db
          .select()
          .from(schema.systemTelemetry)
          .orderBy(desc(schema.systemTelemetry.createdAt))
          .limit(limit)

    return NextResponse.json({
      success: true,
      rows: rows.map((r) => ({
        id: r.id,
        eventType: r.eventType,
        route: r.route,
        message: r.message,
        stackTrace: r.stackTrace,
        metadata: r.metadata || {},
        userId: r.userId,
        userRole: r.userRole,
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
      })),
    })
  } catch {
    return NextResponse.json({ error: 'Could not load telemetry' }, { status: 500 })
  }
}

/** DELETE — owner only: clear all telemetry/error logs. */
export async function DELETE(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ success: true, deleted: 0 })
  }
  try {
    const deleted = await db
      .delete(schema.systemTelemetry)
      .returning({ id: schema.systemTelemetry.id })
    return NextResponse.json({ success: true, deleted: deleted.length })
  } catch {
    return NextResponse.json({ error: 'Could not clear logs' }, { status: 500 })
  }
}
