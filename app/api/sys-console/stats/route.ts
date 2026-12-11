import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import { sql } from 'drizzle-orm'
import { requireSystemOwner } from '@/lib/auth/guard'
import { todayGmt } from '@/lib/field/group-assignment'

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  const arr = result as unknown[]
  if (!Array.isArray(arr)) return []
  // neon-http via drizzle returns rows directly; be tolerant of wrappers.
  const first = arr[0] as Record<string, unknown> | undefined
  if (first && Array.isArray((first as { rows?: unknown }).rows)) {
    return (first as { rows: Array<Record<string, unknown>> }).rows
  }
  return arr as Array<Record<string, unknown>>
}

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/** GET — owner only: KPI cards + traffic-by-route for the console. */
export async function GET(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({
      success: true,
      pageLoads24h: 0,
      pageLoads7d: 0,
      activeUsers15m: 0,
      activeAdmins15m: 0,
      activeOfficers15m: 0,
      errors24h: 0,
      checkinRate: null,
      checkinDue: 0,
      checkinArrived: 0,
      traffic: [],
    })
  }
  try {
    const today = todayGmt()
    const kpiRows = rowsOf(
      await db.execute(sql`
        SELECT
          (SELECT COUNT(*)::int FROM system_telemetry
            WHERE event_type = 'page_view' AND created_at >= now() - interval '24 hours') AS page_loads_24h,
          (SELECT COUNT(*)::int FROM system_telemetry
            WHERE event_type = 'page_view' AND created_at >= now() - interval '7 days') AS page_loads_7d,
          (SELECT COUNT(*)::int FROM system_telemetry
            WHERE event_type IN ('api_error', 'client_error') AND created_at >= now() - interval '24 hours') AS errors_24h,
          (SELECT COUNT(DISTINCT user_id)::int FROM system_telemetry
            WHERE user_id IS NOT NULL AND created_at >= now() - interval '15 minutes') AS active_15m,
          (SELECT COUNT(DISTINCT user_id)::int FROM system_telemetry
            WHERE user_id IS NOT NULL AND user_role IN ('ADMIN', 'SUPER_ADMIN', 'REGIONAL_COORD', 'SUPERVISOR')
              AND created_at >= now() - interval '15 minutes') AS active_admins_15m,
          (SELECT COUNT(DISTINCT user_id)::int FROM system_telemetry
            WHERE user_id IS NOT NULL AND user_role = 'FIELD_OFFICER'
              AND created_at >= now() - interval '15 minutes') AS active_officers_15m,
          (SELECT COUNT(*)::int FROM daily_school_assignments WHERE date = ${today}) AS checkin_due,
          (SELECT COUNT(DISTINCT officer_id)::int FROM arrival_events
            WHERE kind = 'ARRIVAL' AND server_time >= (now() AT TIME ZONE 'UTC')::date) AS checkin_arrived
      `),
    )
    const k = kpiRows[0] || {}
    const due = num(k.checkin_due)
    const arrived = num(k.checkin_arrived)

    const trafficRows = rowsOf(
      await db.execute(sql`
        SELECT route, COUNT(*)::int AS views
        FROM system_telemetry
        WHERE event_type = 'page_view' AND route IS NOT NULL AND route <> ''
        GROUP BY route
        ORDER BY views DESC
        LIMIT 10
      `),
    )

    return NextResponse.json({
      success: true,
      pageLoads24h: num(k.page_loads_24h),
      pageLoads7d: num(k.page_loads_7d),
      activeUsers15m: num(k.active_15m),
      activeAdmins15m: num(k.active_admins_15m),
      activeOfficers15m: num(k.active_officers_15m),
      errors24h: num(k.errors_24h),
      checkinRate: due > 0 ? Math.round((Math.min(arrived, due) / due) * 100) : null,
      checkinDue: due,
      checkinArrived: arrived,
      today,
      traffic: trafficRows.map((r) => ({ route: String(r.route || ''), views: num(r.views) })),
    })
  } catch (err) {
    console.error('sys-console stats failed:', err)
    return NextResponse.json({ error: 'Could not load stats' }, { status: 500 })
  }
}
