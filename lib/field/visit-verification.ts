import { haversineMeters } from './geo'

// Same upper limit as automatic arrival detection. Weak but usable fixes are
// retained; accuracy beyond 100 m (or unknown) requires human review.
export const MAX_VISIT_ACCURACY_M = 100
export type VisitVerification = 'INSIDE' | 'OUTSIDE' | 'WEAK_GPS' | 'OTHER_CENTRE' | 'NO_GPS' | 'CENTRE_LOCATION_UNAVAILABLE'

interface CentreLocation {
  id: string
  lat?: number | null
  lng?: number | null
  radius?: number | null
}
interface GpsFix {
  lat: number
  lng: number
  accuracyM?: number | null
}

function coordinatesValid(lat: unknown, lng: unknown): lat is number {
  return typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    typeof lng === 'number' && Number.isFinite(lng) && Math.abs(lng) <= 180
}

/** Evaluate against the selected school's coordinates, not the displayed plan's. */
export function verifyVisit(centre: CentreLocation, assignedCenterId: string | null, gps: GpsFix | null) {
  const hasGps = Boolean(gps && coordinatesValid(gps.lat, gps.lng))
  const hasCentreLocation = coordinatesValid(centre.lat, centre.lng)
  const radius = typeof centre.radius === 'number' && Number.isFinite(centre.radius) && centre.radius > 0
    ? centre.radius : 150
  const distance = hasGps && gps && hasCentreLocation
    ? haversineMeters(gps.lat, gps.lng, centre.lat!, centre.lng!) : null
  let status: VisitVerification
  if (distance !== null && distance > radius) status = 'OUTSIDE'
  else if (centre.id !== assignedCenterId) status = 'OTHER_CENTRE'
  else if (!hasGps) status = 'NO_GPS'
  else if (!hasCentreLocation) status = 'CENTRE_LOCATION_UNAVAILABLE'
  else if (gps?.accuracyM == null || !Number.isFinite(gps.accuracyM) ||
    gps.accuracyM < 0 || gps.accuracyM > MAX_VISIT_ACCURACY_M) status = 'WEAK_GPS'
  else status = 'INSIDE'
  return { status, distanceM: distance === null ? null : Math.round(distance), needsReview: status !== 'INSIDE' }
}

export function visitVerificationLabel(status: string): string {
  switch (status) {
    case 'INSIDE': return 'Inside'
    case 'OUTSIDE': return 'Review: outside boundary'
    case 'WEAK_GPS': return 'Review: weak GPS'
    case 'OTHER_CENTRE': return 'Review: different or unassigned school'
    case 'NO_GPS': return 'Review: GPS unavailable'
    case 'CENTRE_LOCATION_UNAVAILABLE': return 'Review: school location unavailable'
    default: return 'Review: unverified'
  }
}

export interface ArrivalForVisit {
  id: string
  kind: string
  centerId: string | null
  confirmedAt: Date | null
}

/** Only the most recent event can be confirmed. Never backfill another school,
 * an earlier visit, or a departed shift using today's new photograph. */
export function visitArrivalAction(status: VisitVerification, centerId: string, latest: ArrivalForVisit | null) {
  if (status !== 'INSIDE') return { kind: 'review' } as const
  if (latest?.kind === 'ARRIVAL' && latest.centerId === centerId) {
    return latest.confirmedAt
      ? { kind: 'already-confirmed' } as const
      : { kind: 'confirm', id: latest.id } as const
  }
  return { kind: 'create' } as const
}
