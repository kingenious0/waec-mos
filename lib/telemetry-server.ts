/**
 * Server-side telemetry inserts (login failures, SOS triggers, API errors
 * raised inside route handlers). Silent by contract: never throws to callers.
 */
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import type { TelemetryEventType } from '@/lib/telemetry'

export interface ServerTelemetryEvent {
  eventType: TelemetryEventType
  route?: string | null
  message?: string | null
  stackTrace?: string | null
  metadata?: Record<string, unknown>
  userId?: string | null
  userRole?: string | null
}

export async function recordTelemetry(event: ServerTelemetryEvent): Promise<void> {
  try {
    if (!isLiveDatabase || !db) return
    // Stealth: never persist the system owner's own activity.
    if (event.userId) {
      const { eq } = await import('drizzle-orm')
      const rows = await db
        .select({ isSystemOwner: schema.user.isSystemOwner })
        .from(schema.user)
        .where(eq(schema.user.id, event.userId))
        .limit(1)
      if (rows[0]?.isSystemOwner) return
    }
    await db.insert(schema.systemTelemetry).values({
      eventType: event.eventType,
      route: event.route ? String(event.route).slice(0, 300) : null,
      message: event.message ? String(event.message).slice(0, 2000) : null,
      stackTrace: event.stackTrace ? String(event.stackTrace).slice(0, 8000) : null,
      metadata: event.metadata || {},
      userId: event.userId || null,
      userRole: event.userRole || null,
    })
  } catch {
    // Telemetry must never break the product.
  }
}
