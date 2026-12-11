import { NextRequest, NextResponse } from 'next/server'
import { getServerUser } from '@/lib/auth/guard'
import { recordTelemetry } from '@/lib/telemetry-server'
import type { TelemetryEventType } from '@/lib/telemetry'

const ALLOWED: TelemetryEventType[] = [
  'page_view',
  'api_error',
  'client_error',
  'auth_event',
  'action',
]

/**
 * Silent telemetry intake. Open to any session (including anonymous client
 * errors) so crashes always log; rows written by the system owner are dropped
 * here and again inside recordTelemetry. Always answers 204 — never breaks UI.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const eventType = body?.eventType as TelemetryEventType
    if (!ALLOWED.includes(eventType)) {
      return NextResponse.json({ error: 'Unknown event type' }, { status: 400 })
    }

    const user = await getServerUser(request).catch(() => null)
    if (user?.isSystemOwner) {
      return new NextResponse(null, { status: 204 })
    }

    void recordTelemetry({
      eventType,
      route: typeof body.route === 'string' ? body.route : null,
      message: typeof body.message === 'string' ? body.message : null,
      stackTrace: typeof body.stackTrace === 'string' ? body.stackTrace : null,
      metadata:
        body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
          ? body.metadata
          : {},
      userId: user?.id || null,
      userRole: user?.role || null,
    })
  } catch {
    // Intake failures are invisible by design.
  }
  return new NextResponse(null, { status: 204 })
}
