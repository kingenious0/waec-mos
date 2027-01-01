import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { and, desc, eq, gte, lte, isNull, ne } from 'drizzle-orm'
import { getServerUser, roleKind } from '@/lib/auth/guard'
import { verifyVisit, visitArrivalAction } from '@/lib/field/visit-verification'
import { resolveOfficerCentre } from '@/lib/field/officer-centre'
import { loadOfficerGroup } from '@/lib/field/groups'
import { matchPaperAt } from '@/lib/field/paper-match'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const visitSchema = z.object({
  centerId: z.string().min(1),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  accuracyM: z.number().int().min(0).max(100000).optional(),
  /** Live camera capture as a JPEG/PNG data URL. Gallery files are rejected
   *  by the client flow; the server requires a real image payload. */
  photoDataUrl: z.string().min(100).max(6_000_000),
}).refine(({ lat, lng }) => (lat === null) === (lng === null), 'Location coordinates must be supplied together.')

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Decode an image data URL to bytes. Returns null for anything else. */
function decodeImageDataUrl(raw: string): { bytes: Buffer; mimeType: string } | null {
  const m = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/)
  if (!m) return null
  try {
    const bytes = Buffer.from(m[2], 'base64')
    if (bytes.length < 1000 || bytes.length > 4_000_000) return null
    return { bytes, mimeType: m[1] === 'image/jpg' ? 'image/jpeg' : m[1] }
  } catch {
    return null
  }
}

async function activeOperation() {
  if (!db) return null
  const rows = await db
    .select()
    .from(schema.operations)
    .where(eq(schema.operations.status, 'ACTIVE'))
    .orderBy(desc(schema.operations.createdAt))
    .limit(1)
  return rows[0] || null
}

/**
 * POST /api/field/inspections — record one officer visit.
 * Officer self-selects the centre on arrival (verbal dispatch), GPS +
 * geofence status are captured server-side, a live photo is mandatory,
 * the paper is matched against the active timetable, and an immutable
 * denormalized snapshot row is written. Multiple visits/day are independent.
 */
export async function POST(request: Request) {
  try {
    const caller = await getServerUser(request as any)
    if (!caller) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    if (roleKind(caller.role) !== 'officer') {
      return NextResponse.json({ error: 'Inspections are recorded by field officers.' }, { status: 403 })
    }
    if (!isLiveDatabase || !db) {
      return NextResponse.json({ error: 'Database not connected' }, { status: 503 })
    }

    const parsed = visitSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'A centre and a live photo are required; provide both GPS coordinates or neither.' },
        { status: 400 },
      )
    }
    const decoded = decodeImageDataUrl(parsed.data.photoDataUrl)
    if (!decoded) {
      return NextResponse.json(
        { error: 'We could not read that photo. Please take it again with the camera.' },
        { status: 400 },
      )
    }
    const { centerId, lat, lng, accuracyM } = parsed.data

    const centreRows = await db
      .select({
        id: schema.examinationCenters.id,
        name: schema.examinationCenters.centerName,
        code: schema.examinationCenters.centerCode,
        lat: schema.examinationCenters.latitude,
        lng: schema.examinationCenters.longitude,
        radius: schema.examinationCenters.geofenceRadiusMeters,
        districtName: schema.districts.name,
        regionName: schema.regions.name,
        excluded: schema.examinationCenters.excludedFromOps,
      })
      .from(schema.examinationCenters)
      .leftJoin(schema.districts, eq(schema.districts.id, schema.examinationCenters.districtId))
      .leftJoin(schema.regions, eq(schema.regions.id, schema.districts.regionId))
      .where(eq(schema.examinationCenters.id, centerId))
      .limit(1)
    const centre = centreRows[0]
    if (!centre || centre.excluded) {
      return NextResponse.json({ error: 'Unknown centre.' }, { status: 404 })
    }

    const now = new Date()
    const today = now.toISOString().slice(0, 10)
    const assigned = await resolveOfficerCentre(caller.id, today, true)
    const { status: geofenceStatus, distanceM, needsReview } = verifyVisit({
      id: centre.id,
      lat: centre.lat == null ? null : Number(centre.lat),
      lng: centre.lng == null ? null : Number(centre.lng),
      radius: centre.radius,
    }, assigned?.centerId || null, lat !== null && lng !== null ? { lat, lng, accuracyM } : null)

    // Paper matching against the active cycle's timetable (GMT, weekend rule).
    const operation = await activeOperation()
    let matchedPaper: string | null = null
    let sessionSlot: string | null = null
    if (operation) {
      const papers = await db
        .select({
          paperName: schema.examTimetable.paperName,
          startTime: schema.examTimetable.startTime,
          endTime: schema.examTimetable.endTime,
          sessionSlot: schema.examTimetable.sessionSlot,
        })
        .from(schema.examTimetable)
        .where(
          and(
            eq(schema.examTimetable.operationId, operation.id),
            eq(schema.examTimetable.examDate, today),
          ),
        )
      const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
      const matched = matchPaperAt(papers, {
        cycleType: operation.cycleType,
        includeWeekends: operation.includeWeekends,
        utcDay: now.getUTCDay(),
        nowMinutes,
      })
      matchedPaper = matched?.paperName || null
      sessionSlot = matched?.sessionSlot || null
    }

    // Snapshots: group + leader names frozen at this moment.
    const group = await loadOfficerGroup(caller.id)
    let leaderName: string | null = null
    if (group) {
      const groupRows = await db
        .select({ leaderOfficerId: schema.fieldGroups.leaderOfficerId })
        .from(schema.fieldGroups)
        .where(eq(schema.fieldGroups.id, group.id))
        .limit(1)
      const leaderId = groupRows[0]?.leaderOfficerId
      if (leaderId) {
        const leaderRows = await db
          .select({ name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, leaderId))
          .limit(1)
        leaderName = leaderRows[0]?.name || null
      }
    }

    // Photo first (bytea proof), then the visit row referencing it.
    const photoInserted = await db
      .insert(schema.evidencePhotos)
      .values({
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        officerId: caller.id,
        centerId: centre.id,
        mimeType: decoded.mimeType,
        photo: decoded.bytes,
        watermark: `${centre.name} · ${now.toISOString()} · ${caller.name}`,
      })
      .returning({ id: schema.evidencePhotos.id })

    const visitId = `visit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    await db.insert(schema.inspectionVisits).values({
      id: visitId,
      operationId: operation?.id || null,
      cycleType: operation?.cycleType || null,
      officerId: caller.id,
      officerName: caller.name,
      groupId: group?.id || null,
      groupNameSnapshot: group?.name || null,
      leaderNameSnapshot: leaderName,
      regionSnapshot: centre.regionName || null,
      districtSnapshot: centre.districtName || null,
      centerId: centre.id,
      schoolName: centre.name,
      schoolCode: centre.code || null,
      matchedExamPaper: matchedPaper,
      sessionSlot,
      gpsLat: lat === null ? null : String(lat),
      gpsLng: lng === null ? null : String(lng),
      gpsAccuracyM: accuracyM ?? null,
      distanceM,
      geofenceStatus,
      photoId: photoInserted[0]?.id || null,
      visitedAt: now,
    })

    // Exceptions are immutable visits for command review, NOT attendance
    // confirmations. A valid photo visit may only confirm the latest matching
    // centre event from this GMT day (never a different centre or old shift).
    let arrivalConfirmed = false
    if (!needsReview) {
      try {
        const todayStart = new Date(`${today}T00:00:00.000Z`)
        const [latest] = await db.select({
          id: schema.arrivalEvents.id,
          kind: schema.arrivalEvents.kind,
          centerId: schema.arrivalEvents.centerId,
          confirmedAt: schema.arrivalEvents.confirmedAt,
        }).from(schema.arrivalEvents).where(and(
          eq(schema.arrivalEvents.officerId, caller.id),
          gte(schema.arrivalEvents.serverTime, todayStart),
          lte(schema.arrivalEvents.serverTime, now),
        )).orderBy(desc(schema.arrivalEvents.serverTime), desc(schema.arrivalEvents.id)).limit(1)
        const action = visitArrivalAction(geofenceStatus, centre.id, latest || null)
        if (action.kind === 'confirm') {
          const updated = await db.update(schema.arrivalEvents).set({ confirmedAt: now })
            .where(and(
              eq(schema.arrivalEvents.id, action.id),
              eq(schema.arrivalEvents.officerId, caller.id),
              eq(schema.arrivalEvents.centerId, centre.id),
              eq(schema.arrivalEvents.kind, 'ARRIVAL'),
              gte(schema.arrivalEvents.serverTime, todayStart),
              isNull(schema.arrivalEvents.confirmedAt),
            )).returning({ id: schema.arrivalEvents.id })
          arrivalConfirmed = updated.length === 1
        } else if (action.kind === 'create') {
          // Arrived before the 2-minute detector, or after a previous visit.
          await db.insert(schema.arrivalEvents).values({
            id: `evt-photo-${visitId}`,
            officerId: caller.id, centerId: centre.id, kind: 'ARRIVAL',
            phoneTime: now, serverTime: now, confirmedAt: now,
            lat: lat === null ? null : String(lat),
            lng: lng === null ? null : String(lng),
            accuracyM: accuracyM ?? null, source: 'officer',
            accuracyTier: accuracyM != null && accuracyM <= 30 ? 'solid' : 'weak',
            note: 'photo-confirmed',
          })
          arrivalConfirmed = true
        } else if (action.kind === 'already-confirmed') {
          arrivalConfirmed = true
        }
      } catch (error) {
        // Do not falsely claim attendance confirmation if its write failed.
        console.error('photo visit arrival confirmation failed:', error)
      }
    }

    return NextResponse.json({
      success: true,
      visit: {
        id: visitId,
        schoolName: centre.name,
        matchedExamPaper: matchedPaper,
        geofenceStatus,
        needsReview,
        arrivalConfirmed,
        distanceM,
        visitedAt: now.toISOString(),
      },
    })
  } catch (err) {
    console.error('inspection POST failed:', err)
    return NextResponse.json({ error: 'Could not record your visit. Try again.' }, { status: 500 })
  }
}

function visitToJson(v: typeof schema.inspectionVisits.$inferSelect) {
  return {
    id: v.id,
    operationId: v.operationId,
    cycleType: v.cycleType,
    officerId: v.officerId,
    officerName: v.officerName,
    groupId: v.groupId,
    groupName: v.groupNameSnapshot,
    leaderName: v.leaderNameSnapshot,
    region: v.regionSnapshot,
    district: v.districtSnapshot,
    centerId: v.centerId,
    schoolName: v.schoolName,
    schoolCode: v.schoolCode,
    matchedExamPaper: v.matchedExamPaper,
    sessionSlot: v.sessionSlot,
    gpsLat: v.gpsLat ? Number(v.gpsLat) : null,
    gpsLng: v.gpsLng ? Number(v.gpsLng) : null,
    gpsAccuracyM: v.gpsAccuracyM,
    distanceM: v.distanceM,
    geofenceStatus: v.geofenceStatus,
    needsReview: v.geofenceStatus !== 'INSIDE',
    photoId: v.photoId,
    hasPhoto: Boolean(v.photoId),
    visitedAt: v.visitedAt ? new Date(v.visitedAt).toISOString() : null,
  }
}

/**
 * GET /api/field/inspections
 *  - ?meta=1 (command roles): filter option lists (cycles/regions/districts/groups/officers)
 *  - officers: own visits only (active cycle by default via operationId of ACTIVE cycle — all own visits returned, newest first)
 *  - command roles: all visits with filters (dateFrom,dateTo,region,district,centerId,groupId,officerId,operationId)
 *  - ?format=csv|json (command or own-scope): download export of the filtered set
 */
export async function GET(request: NextRequest) {
  try {
    const caller = await getServerUser(request as any)
    if (!caller) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    if (!isLiveDatabase || !db) {
      return NextResponse.json({ success: true, visits: [] })
    }
    const role = roleKind(caller.role)
    const sp = request.nextUrl.searchParams

    if (sp.get('meta') === '1') {
      if (role === 'officer') {
        return NextResponse.json({ error: 'Not found.' }, { status: 404 })
      }
      const [ops, regions, districts, groups, officers] = await Promise.all([
        db.select().from(schema.operations).orderBy(desc(schema.operations.createdAt)),
        db.select({ id: schema.regions.id, name: schema.regions.name }).from(schema.regions),
        db
          .select({ id: schema.districts.id, name: schema.districts.name, regionId: schema.districts.regionId })
          .from(schema.districts),
        db.select().from(schema.fieldGroups).orderBy(desc(schema.fieldGroups.createdAt)),
        db
          .select({ id: schema.user.id, name: schema.user.name })
          .from(schema.user)
          .where(and(eq(schema.user.role, 'FIELD_OFFICER'), eq(schema.user.isSystemOwner, false)))
          .orderBy(schema.user.name),
      ])
      return NextResponse.json({
        success: true,
        operations: ops.map((o) => ({ id: o.id, name: o.name, cycleType: o.cycleType, status: o.status })),
        regions,
        districts,
        groups: groups.map((g) => ({ id: g.id, name: g.name, regionId: g.regionId })),
        officers,
      })
    }

    const conditions = []
    if (role === 'officer') {
      conditions.push(eq(schema.inspectionVisits.officerId, caller.id))
    } else {
      if (sp.get('officerId')) conditions.push(eq(schema.inspectionVisits.officerId, sp.get('officerId')!))
      if (sp.get('operationId')) conditions.push(eq(schema.inspectionVisits.operationId, sp.get('operationId')!))
      if (sp.get('centerId')) conditions.push(eq(schema.inspectionVisits.centerId, sp.get('centerId')!))
      if (sp.get('groupId')) conditions.push(eq(schema.inspectionVisits.groupId, sp.get('groupId')!))
      if (sp.get('region')) conditions.push(eq(schema.inspectionVisits.regionSnapshot, sp.get('region')!))
      if (sp.get('district')) conditions.push(eq(schema.inspectionVisits.districtSnapshot, sp.get('district')!))
    }
    if (sp.get('reviewOnly') === '1') conditions.push(ne(schema.inspectionVisits.geofenceStatus, 'INSIDE'))
    const from = sp.get('dateFrom')
    const to = sp.get('dateTo')
    if (from && DATE_RE.test(from)) conditions.push(gte(schema.inspectionVisits.visitedAt, new Date(`${from}T00:00:00.000Z`)))
    if (to && DATE_RE.test(to)) conditions.push(lte(schema.inspectionVisits.visitedAt, new Date(`${to}T23:59:59.999Z`)))

    const rows = await db
      .select()
      .from(schema.inspectionVisits)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.inspectionVisits.visitedAt))
      .limit(500)

    const visits = rows.map(visitToJson)
    const format = sp.get('format')
    if (format === 'json') {
      return NextResponse.json({ success: true, visits })
    }
    if (format === 'csv') {
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const header = [
        'Visited At (GMT)', 'Officer', 'Group', 'Leader', 'Region', 'District',
        'School', 'School Code', 'Paper', 'Session', 'Geofence', 'Distance (m)', 'GPS Lat', 'GPS Lng', 'GPS Accuracy (m)',
      ]
      const lines = [
        header.join(','),
        ...visits.map((v) =>
          [
            v.visitedAt, v.officerName, v.groupName, v.leaderName, v.region, v.district,
            v.schoolName, v.schoolCode, v.matchedExamPaper, v.sessionSlot,
            v.geofenceStatus, v.distanceM, v.gpsLat, v.gpsLng, v.gpsAccuracyM,
          ]
            .map(esc)
            .join(','),
        ),
      ]
      return new NextResponse(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="inspection-history.csv"',
        },
      })
    }

    return NextResponse.json({ success: true, visits })
  } catch (err) {
    console.error('inspections GET failed:', err)
    return NextResponse.json({ error: 'Could not load inspection history.' }, { status: 500 })
  }
}
