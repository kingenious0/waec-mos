/**
 * Silent client telemetry — fire-and-forget event logging to /api/telemetry.
 *
 * Hard rules:
 *  - NEVER blocks or breaks the calling flow (all failures swallowed).
 *  - Events from the stealth system owner are dropped client-side as soon as
 *    /api/auth/me identifies the session, and again server-side.
 *  - Page views are sampled per route change by <SystemTelemetry/>, not here.
 */
export type TelemetryEventType =
  | 'page_view'
  | 'api_error'
  | 'client_error'
  | 'auth_event'
  | 'action'

export interface TelemetryPayload {
  eventType: TelemetryEventType
  route?: string | null
  message?: string | null
  stackTrace?: string | null
  metadata?: Record<string, unknown>
}

let ownerSkip: boolean | null = null
let mePromise: Promise<boolean> | null = null

export function setTelemetryOwnerSkip(skip: boolean) {
  ownerSkip = skip
}

/** Ask the server who we are (once); true when this session is the owner. */
export function detectTelemetryOwnerSkip(): Promise<boolean> {
  if (ownerSkip !== null) return Promise.resolve(ownerSkip)
  if (!mePromise) {
    mePromise = fetch('/api/auth/me', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return false
        const data = await res.json().catch(() => ({}))
        return Boolean(data?.user?.isSystemOwner)
      })
      .then((isOwner) => {
        ownerSkip = isOwner
        return isOwner
      })
      .catch(() => false)
  }
  return mePromise
}

export function deviceMetadata(): Record<string, unknown> {
  if (typeof window === 'undefined') return {}
  const ua = window.navigator?.userAgent || ''
  return {
    userAgent: ua.slice(0, 300),
    language: window.navigator?.language || null,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    online: typeof window.navigator?.onLine === 'boolean' ? window.navigator.onLine : null,
  }
}

/** Build a bounded payload (pure — unit-tested). */
export function buildTelemetryPayload(
  event: TelemetryPayload,
  meta: Record<string, unknown> = {},
): TelemetryPayload & { eventType: TelemetryEventType; metadata: Record<string, unknown> } {
  const clamp = (v: string | null | undefined, max: number) =>
    v ? String(v).slice(0, max) : null
  return {
    eventType: event.eventType,
    route: clamp(event.route ?? (typeof window !== 'undefined' ? window.location.pathname : null), 300),
    message: clamp(event.message, 2000),
    stackTrace: clamp(event.stackTrace, 8000),
    metadata: { ...meta, ...(event.metadata || {}) },
  }
}

/** Fire-and-forget log. Returns quickly; never throws. */
export function logTelemetry(event: TelemetryPayload): void {
  try {
    if (typeof window === 'undefined') return
    if (ownerSkip === null) {
      // First events may race the /me check — the server drops owner rows too.
      void detectTelemetryOwnerSkip()
    }
    if (ownerSkip) return
    const payload = buildTelemetryPayload(event, deviceMetadata())
    const body = JSON.stringify(payload)
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' })
      if (navigator.sendBeacon('/api/telemetry', blob)) return
    }
    void fetch('/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {})
  } catch {
    // Telemetry must never break the product.
  }
}
