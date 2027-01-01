/**
 * One place that answers "which examination centre is this officer at on <date>?"
 *
 * Every screen — the admin officer list, the live map, the officer's own
 * profile and duty card, check-in and telemetry alerts — resolves the centre
 * through this file so no screen can drift back to a stale or static value
 * after HQ assigns a school in the Groups panel.
 *
 * Order of truth for a chosen date:
 *   1. daily-plan  — the officer's own daily_school_assignments row for that
 *                    date (written by the Groups panel, a leader, or the officer)
 *   2. group-plan  — the group's plan for that date, used only when the officer
 *                    has no row of their own (they may have joined later)
 *   3. deployment  — the officer's deployment: that day's override, else the
 *                    series anchor
 *   4. check-in    — the officer's latest assignment row (legacy fallback)
 *
 * When all four are empty the database genuinely knows nothing, and callers
 * must show an honest "no centre" state instead of an invented one.
 */

import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { loadOfficerGroup } from '@/lib/field/groups'
import { chooseGroupId, todayGmt } from '@/lib/field/group-assignment'
import { and, desc, eq, inArray } from 'drizzle-orm'

export type OfficerCentreSource = 'daily-plan' | 'group-plan' | 'deployment' | 'check-in'

export interface OfficerCentrePick {
  centerId: string
  source: OfficerCentreSource
}

export interface OfficerCentreDetail extends OfficerCentrePick {
  name: string
  code: string | null
}

export interface OfficerVenueDetail extends OfficerCentreDetail {
  lat: number | null
  lng: number | null
  radiusMeters: number | null
}

export interface CentreCandidates {
  dailyPlan?: string | null
  groupPlan?: string | null
  deployment?: string | null
  checkIn?: string | null
}

/** Pure precedence rule — kept pure so tests can pin it down without a database. */
export function pickOfficerCentre(candidates: CentreCandidates): OfficerCentrePick | null {
  if (candidates.dailyPlan) return { centerId: candidates.dailyPlan, source: 'daily-plan' }
  if (candidates.groupPlan) return { centerId: candidates.groupPlan, source: 'group-plan' }
  if (candidates.deployment) return { centerId: candidates.deployment, source: 'deployment' }
  if (candidates.checkIn) return { centerId: candidates.checkIn, source: 'check-in' }
  return null
}

/** Name + code for a set of centre ids, so a resolved id can be shown anywhere. */
export async function loadCentresById(
  centerIds: string[]
): Promise<Map<string, { name: string; code: string | null }>> {
  const ids = Array.from(new Set(centerIds.filter(Boolean)))
  const out = new Map<string, { name: string; code: string | null }>()
  if (!isLiveDatabase || !db || ids.length === 0) return out

  const rows = await db
    .select({
      id: schema.examinationCenters.id,
      name: schema.examinationCenters.centerName,
      code: schema.examinationCenters.centerCode,
    })
    .from(schema.examinationCenters)
    .where(inArray(schema.examinationCenters.id, ids))

  for (const r of rows) out.set(r.id, { name: r.name, code: r.code })
  return out
}

/**
 * The group's plan for `date` — used only as a fallback for officers who have
 * no row of their own (e.g. they joined the group after the school was set).
 */
export async function officerGroupPlanCenterId(
  officerId: string,
  date: string
): Promise<string | null> {
  if (!isLiveDatabase || !db) return null
  const group = await loadOfficerGroup(officerId)
  if (!group) return null
  const rows = await db
    .select({ centerId: schema.dailySchoolAssignments.centerId })
    .from(schema.dailySchoolAssignments)
    .where(
      and(
        eq(schema.dailySchoolAssignments.groupId, group.id),
        eq(schema.dailySchoolAssignments.date, date)
      )
    )
    .limit(1)
  return rows[0]?.centerId || null
}

/** The deployment covering `date`: a that-day override wins over the series anchor. */
function pickDeployment(
  rows: Array<{ centerId: string; deploymentDate: string }>,
  date: string,
  currentOnly = false
): string | null {
  const override = rows.find((d) => d.deploymentDate === date)
  if (override) return override.centerId
  const anchor = rows.find((d) => !d.deploymentDate)
  if (anchor) return anchor.centerId
  return currentOnly ? null : rows[0]?.centerId || null
}

/**
 * Resolve one officer's centre for `date`. Returns null only when the database
 * genuinely has nothing for that officer.
 */
export async function resolveOfficerCentre(
  officerId: string,
  date: string = todayGmt(),
  currentOnly = false
): Promise<OfficerCentrePick | null> {
  if (!isLiveDatabase || !db) return null

  const ownRows = await db
    .select({ centerId: schema.dailySchoolAssignments.centerId })
    .from(schema.dailySchoolAssignments)
    .where(
      and(
        eq(schema.dailySchoolAssignments.officerId, officerId),
        eq(schema.dailySchoolAssignments.date, date)
      )
    )
    .limit(1)
  const dailyPlan = ownRows[0]?.centerId || null

  // The group's plan only ever matters when this officer has no row of their own.
  const groupPlan = dailyPlan ? null : await officerGroupPlanCenterId(officerId, date)

  const deploymentRows = await db
    .select({
      centerId: schema.officerDeployments.centerId,
      deploymentDate: schema.officerDeployments.deploymentDate,
    })
    .from(schema.officerDeployments)
    .where(eq(schema.officerDeployments.officerId, officerId))
    .orderBy(desc(schema.officerDeployments.updatedAt))
  const deployment = pickDeployment(deploymentRows, date, currentOnly)
  if (currentOnly) return pickOfficerCentre({ dailyPlan, groupPlan, deployment })

  const checkInRows = await db
    .select({ centerId: schema.assignments.centerId })
    .from(schema.assignments)
    .where(eq(schema.assignments.officerId, officerId))
    .orderBy(desc(schema.assignments.updatedAt))
    .limit(1)
  const checkIn = checkInRows[0]?.centerId || null

  return pickOfficerCentre({ dailyPlan, groupPlan, deployment, checkIn })
}

/** Same as resolveOfficerCentre but also returns the centre's name and code. */
export async function resolveOfficerCentreDetail(
  officerId: string,
  date: string = todayGmt()
): Promise<OfficerCentreDetail | null> {
  const pick = await resolveOfficerCentre(officerId, date)
  if (!pick) return null
  const centres = await loadCentresById([pick.centerId])
  const detail = centres.get(pick.centerId)
  if (!detail) return null
  return { ...pick, name: detail.name, code: detail.code }
}

/**
 * The duty venue: the resolved centre plus its coordinates and geofence radius.
 * Check-in, telemetry alerts and the duty card all read this so they measure
 * and name the same school.
 */
export async function resolveOfficerVenue(
  officerId: string,
  date: string = todayGmt(),
  currentOnly = false
): Promise<OfficerVenueDetail | null> {
  const pick = await resolveOfficerCentre(officerId, date, currentOnly)
  if (!pick || !db) return null

  const rows = await db
    .select({
      name: schema.examinationCenters.centerName,
      code: schema.examinationCenters.centerCode,
      lat: schema.examinationCenters.latitude,
      lng: schema.examinationCenters.longitude,
      radius: schema.examinationCenters.geofenceRadiusMeters,
    })
    .from(schema.examinationCenters)
    .where(eq(schema.examinationCenters.id, pick.centerId))
    .limit(1)
  const c = rows[0]
  if (!c) return null

  return {
    ...pick,
    name: c.name,
    code: c.code,
    lat: c.lat == null || !Number.isFinite(Number(c.lat)) ? null : Number(c.lat),
    lng: c.lng == null || !Number.isFinite(Number(c.lng)) ? null : Number(c.lng),
    radiusMeters: Number(c.radius) || null,
  }
}

export interface OfficerCentreLookup {
  id: string
  groupName?: string | null
  regionId?: string | null
}

/**
 * Batch version for the officer directory and the live map: one pass over
 * today's plan rows, group identities and deployments instead of a query per
 * officer. Officers with nothing in the database are simply absent from the
 * map — the caller falls back to its legacy value and never invents one.
 */
export async function resolveOfficerCentreMap(
  officers: OfficerCentreLookup[],
  date: string = todayGmt()
): Promise<Map<string, OfficerCentrePick>> {
  const out = new Map<string, OfficerCentrePick>()
  if (!isLiveDatabase || !db || officers.length === 0) return out
  const ids = officers.map((o) => o.id)

  const planRows = await db
    .select({
      officerId: schema.dailySchoolAssignments.officerId,
      centerId: schema.dailySchoolAssignments.centerId,
      groupId: schema.dailySchoolAssignments.groupId,
    })
    .from(schema.dailySchoolAssignments)
    .where(eq(schema.dailySchoolAssignments.date, date))

  const planByOfficer = new Map<string, string>()
  const planByGroup = new Map<string, string>()
  for (const r of planRows) {
    if (!planByOfficer.has(r.officerId)) planByOfficer.set(r.officerId, r.centerId)
    if (r.groupId && !planByGroup.has(r.groupId)) planByGroup.set(r.groupId, r.centerId)
  }

  const deploymentRows = await db
    .select({
      officerId: schema.officerDeployments.officerId,
      centerId: schema.officerDeployments.centerId,
      deploymentDate: schema.officerDeployments.deploymentDate,
    })
    .from(schema.officerDeployments)
    .where(inArray(schema.officerDeployments.officerId, ids))
    .orderBy(desc(schema.officerDeployments.updatedAt))

  const deploymentByOfficer = new Map<string, Array<{ centerId: string; deploymentDate: string }>>()
  for (const d of deploymentRows) {
    const list = deploymentByOfficer.get(d.officerId) || []
    list.push({ centerId: d.centerId, deploymentDate: d.deploymentDate })
    deploymentByOfficer.set(d.officerId, list)
  }

  const groups = await db
    .select({
      id: schema.fieldGroups.id,
      name: schema.fieldGroups.name,
      regionId: schema.fieldGroups.regionId,
    })
    .from(schema.fieldGroups)

  for (const o of officers) {
    const dailyPlan = planByOfficer.get(o.id) || null
    const groupId = dailyPlan ? null : chooseGroupId(groups, o.groupName, o.regionId)
    const groupPlan = groupId ? planByGroup.get(groupId) || null : null
    const pick = pickOfficerCentre({
      dailyPlan,
      groupPlan,
      deployment: pickDeployment(deploymentByOfficer.get(o.id) || [], date),
    })
    if (pick) out.set(o.id, pick)
  }
  return out
}
