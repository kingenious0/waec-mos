/**
 * Centre precedence for an officer's duty day.
 *
 * Every screen reads the officer's centre through pickOfficerCentre, so this
 * ordering is the single contract behind the admin officer badges, the officer
 * profile, check-in geofence and the live map: today's plan first, the group's
 * plan only when the officer has no row of their own, then the deployment,
 * then the legacy check-in row — and an honest "nothing" when the database
 * genuinely knows nothing.
 */
import { describe, expect, it } from 'vitest'
import { pickOfficerCentre, type CentreCandidates } from '@/lib/field/officer-centre'

const none: CentreCandidates = {}

describe('pickOfficerCentre precedence', () => {
  it("uses today's own plan over everything else", () => {
    expect(
      pickOfficerCentre({
        dailyPlan: 'cen-plan',
        groupPlan: 'cen-group',
        deployment: 'cen-deploy',
        checkIn: 'cen-old',
      })
    ).toEqual({ centerId: 'cen-plan', source: 'daily-plan' })
  })

  it("falls back to the group's plan when the officer has no row of their own", () => {
    expect(
      pickOfficerCentre({
        dailyPlan: null,
        groupPlan: 'cen-group',
        deployment: 'cen-deploy',
        checkIn: 'cen-old',
      })
    ).toEqual({ centerId: 'cen-group', source: 'group-plan' })
  })

  it('uses the deployment when there is no plan for today', () => {
    expect(
      pickOfficerCentre({ dailyPlan: null, groupPlan: null, deployment: 'cen-deploy', checkIn: 'cen-old' })
    ).toEqual({ centerId: 'cen-deploy', source: 'deployment' })
  })

  it('keeps the legacy check-in row only as the last resort', () => {
    expect(
      pickOfficerCentre({ dailyPlan: null, groupPlan: null, deployment: null, checkIn: 'cen-old' })
    ).toEqual({ centerId: 'cen-old', source: 'check-in' })
  })

  it('returns null when the database knows nothing — no invented centre', () => {
    expect(pickOfficerCentre(none)).toBeNull()
    expect(pickOfficerCentre({ dailyPlan: null, groupPlan: '', deployment: undefined })).toBeNull()
  })
})
