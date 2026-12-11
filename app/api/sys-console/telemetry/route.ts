import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { desc, inArray, sql } from 'drizzle-orm'
import { requireSystemOwner } from '@/lib/auth/guard'
import { executeRows } from '@/lib/execute-rows'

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

/**
 * DELETE — owner only: ARCHIVE all telemetry rows (never hard-delete), so an
 * accidental clear can be restored. Rows move to system_telemetry_archive
 * with cleared_at/cleared_by stamped.
 */
export async function DELETE(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ success: true, archived: 0 })
  }
  try {
    const result = await db.execute(sql`
      WITH moved AS (
        INSERT INTO system_telemetry_archive
          (id, event_type, route, message, stack_trace, metadata, user_id, user_role, created_at, cleared_by)
        SELECT id, event_type, route, message, stack_trace, metadata, user_id, user_role, created_at, ${gate.user.id}
        FROM system_telemetry
        RETURNING id
      )
      DELETE FROM system_telemetry WHERE id IN (SELECT id FROM moved)
      RETURNING id
    `)
    const archived = executeRows(result).length
    return NextResponse.json({ success: true, archived })
  } catch {
    return NextResponse.json({ error: 'Could not archive logs' }, { status: 500 })
  }
}

/**
 * POST — owner only: restore archived rows back into the live telemetry
 * table (undo a Clear Logs). Rows already present are skipped.
 */
export async function restoreArchived(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ success: true, restored: 0 })
  }
  try {
    const result = await db.execute(sql`
      WITH moved AS (
        INSERT INTO system_telemetry
          (id, event_type, route, message, stack_trace, metadata, user_id, user_role, created_at)
        SELECT id, event_type, route, message, stack_trace, metadata, user_id, user_role, created_at
        FROM system_telemetry_archive
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      )
      DELETE FROM system_telemetry_archive WHERE id IN (SELECT id FROM moved)
      RETURNING id
    `)
    const restored = executeRows(result).length
    return NextResponse.json({ success: true, restored })
  } catch {
    return NextResponse.json({ error: 'Could not restore logs' }, { status: 500 })
  }
}
