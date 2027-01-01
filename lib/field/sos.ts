/**
 * Emergency SOS interaction rules.
 *
 * These constants are shared by the officer trigger and its tests so the
 * emergency gesture stays fast, predictable and consistent across web and APK.
 */

/** One second is long enough to prevent a pocket dial, short enough under stress. */
export const SOS_HOLD_MS = 1000

/** How long the "help sent" confirmation stays visible before the button resets. */
export const SOS_RESET_MS = 3200

/** Clamped 0..1 progress for the hold ring. */
export function sosHoldProgress(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0
  return Math.min(1, elapsedMs / SOS_HOLD_MS)
}

/** Plain-language countdown shown while the officer is holding. */
export function sosCountdownLabel(progress: number): string {
  const clamped = Math.min(1, Math.max(0, progress))
  if (clamped >= 1) return 'Sending now'
  const remaining = Math.ceil((1 - clamped) * (SOS_HOLD_MS / 1000) * 10) / 10
  return `Keep holding… ${remaining.toFixed(1)}s`
}

/** Result line after a completed hold. */
export function sosResultLabel(status: SosDeliveryStatus): string {
  if (status === 'sent') return 'SOS recorded by Regional Command — response not yet confirmed'
  if (status === 'queued') return 'SOS saved on this device — not sent yet. Call for help if possible.'
  return 'SOS delivery not confirmed — retry or call for help directly.'
}

/** A completed hold is not a delivery acknowledgement. */
export type SosDeliveryStatus = 'sent' | 'queued' | 'failed'

/** The live endpoint returns an incident receipt only after recording the alert. */
export async function hasSosReceipt(response: Pick<Response, 'ok' | 'json'>): Promise<boolean> {
  if (!response.ok) return false
  try {
    const data = await response.json()
    return data?.success === true && typeof data.incident?.id === 'string' && data.incident.id.length > 0
  } catch {
    return false
  }
}

/** A queue may be called "saved" only after persistent storage succeeds. */
export async function deliverSos({ offline, save, send }: {
  offline: boolean
  save: () => void
  send: () => Promise<Pick<Response, 'ok' | 'json'>>
}): Promise<SosDeliveryStatus> {
  try {
    if (offline) {
      save()
      return 'queued'
    }
    return await hasSosReceipt(await send()) ? 'sent' : 'failed'
  } catch {
    // A transport failure is ambiguous; never announce success or silently
    // resend the request (which could create a duplicate emergency alert).
    return 'failed'
  }
}
