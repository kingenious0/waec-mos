import { describe, expect, it } from 'vitest'
import { verifyVisit, visitArrivalAction, visitVerificationLabel } from '@/lib/field/visit-verification'

const schoolA = { id: 'school-a', lat: 6, lng: -1, radius: 150 }
const schoolB = { id: 'school-b', lat: 6.01, lng: -1, radius: 150 }
const atA = { lat: 6, lng: -1, accuracyM: 10 }
const atB = { lat: 6.01, lng: -1, accuracyM: 10 }
const arrivalA = { id: 'arrival-a', kind: 'ARRIVAL', centerId: 'school-a', confirmedAt: null }
const arrivalB = { id: 'arrival-b', kind: 'ARRIVAL', centerId: 'school-b', confirmedAt: null }

describe('photo check-in verification', () => {
  it('accepts GPS and the actual assigned school', () => {
    expect(verifyVisit(schoolA, 'school-a', atA)).toEqual({ status: 'INSIDE', distanceM: 0, needsReview: false })
  })
  it('measures against the selected school, not an unrelated assigned one', () => {
    expect(verifyVisit(schoolB, 'school-a', atA).status).toBe('OUTSIDE')
    expect(verifyVisit(schoolB, 'school-a', atB).status).toBe('OTHER_CENTRE')
    expect(verifyVisit(schoolB, null, atB).needsReview).toBe(true)
  })
  it('retains outside, weak and missing GPS as exceptions rather than verification', () => {
    expect(verifyVisit(schoolA, 'school-a', atB).status).toBe('OUTSIDE')
    expect(verifyVisit(schoolA, 'school-a', { ...atA, accuracyM: 101 }).status).toBe('WEAK_GPS')
    expect(verifyVisit(schoolA, 'school-a', { ...atA, accuracyM: 100 }).status).toBe('INSIDE')
    expect(verifyVisit(schoolA, 'school-a', { ...atA, accuracyM: null }).status).toBe('WEAK_GPS')
    expect(verifyVisit(schoolA, 'school-a', null).status).toBe('NO_GPS')
    expect(verifyVisit({ ...schoolA, lat: null }, 'school-a', atA).status).toBe('CENTRE_LOCATION_UNAVAILABLE')
    expect(visitVerificationLabel('OUTSIDE')).toContain('Review')
  })
  it('never rounds a just-outside fix into an inside result', () => {
    expect(verifyVisit(schoolA, 'school-a', { lat: 6 + 150.2 / 111194.9266, lng: -1, accuracyM: 10 }).status).toBe('OUTSIDE')
  })
})

describe('arrival association', () => {
  it('confirms only the current matching event', () => {
    expect(visitArrivalAction('INSIDE', 'school-b', arrivalB)).toEqual({ kind: 'confirm', id: 'arrival-b' })
    expect(visitArrivalAction('INSIDE', 'school-b', arrivalA)).toEqual({ kind: 'create' })
  })
  it('creates a new arrival after a departure or before the automatic detector', () => {
    expect(visitArrivalAction('INSIDE', 'school-a', null)).toEqual({ kind: 'create' })
    expect(visitArrivalAction('INSIDE', 'school-a', { ...arrivalA, kind: 'DEPARTURE' })).toEqual({ kind: 'create' })
    expect(visitArrivalAction('INSIDE', 'school-a', { ...arrivalA, confirmedAt: new Date() })).toEqual({ kind: 'already-confirmed' })
  })
  it.each(['OUTSIDE', 'WEAK_GPS', 'OTHER_CENTRE', 'NO_GPS', 'CENTRE_LOCATION_UNAVAILABLE'] as const)(
    'does not confirm any arrival for %s',
    (status) => expect(visitArrivalAction(status, 'school-a', arrivalA)).toEqual({ kind: 'review' })
  )
})
