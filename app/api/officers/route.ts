import { NextResponse } from 'next/server'
import { db, isLiveDatabase, store, UserAccount } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { recordAuditLog } from '@/lib/db/audit'
import { hashPin } from '@/lib/auth/pin'
import { splitName } from '@/lib/name-utils'
import { validatePin } from '@/lib/auth/pin-policy'
import { requireCommand, requireAdmin } from '@/lib/auth/guard'
import { officerCreateSchema } from '@/lib/validation-schemas'
import { resolveOfficerCentreMap, loadCentresById } from '@/lib/field/officer-centre'
import { resolveGroupId } from '@/lib/field/groups'
import { and, asc, desc, eq, or } from 'drizzle-orm'

export async function GET(request: Request) {
  try {
    const gate = await requireCommand(request as any)
    if (gate.error) return gate.error
    if (isLiveDatabase && db) {
      const rows = await db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
          phone: schema.user.phone,
          groupName: schema.user.groupName,
          isGroupLeader: schema.user.isGroupLeader,
          staffId: schema.user.staffId,
          role: schema.user.role,
          status: schema.user.status,
          image: schema.user.image,
          bio: schema.user.bio,
          regionId: schema.user.regionId,
          regionName: schema.regions.name,
          mustChangePassword: schema.user.mustChangePassword,
          lastLoginAt: schema.user.lastLoginAt,
          assignmentId: schema.assignments.id,
          assignmentStatus: schema.assignments.status,
          checkInTime: schema.assignments.checkInTime,
          paperName: schema.assignments.paperName,
          startTime: schema.assignments.startTime,
          endTime: schema.assignments.endTime,
          centerName: schema.examinationCenters.centerName,
          centerCode: schema.examinationCenters.centerCode,
        })
        .from(schema.user)
        .leftJoin(schema.regions, eq(schema.user.regionId, schema.regions.id))
        .leftJoin(schema.assignments, eq(schema.user.id, schema.assignments.officerId))
        .leftJoin(schema.examinationCenters, eq(schema.assignments.centerId, schema.examinationCenters.id))
        // Stealth: never list the system-owner account in the WAEC directory.
        .where(
          and(
            eq(schema.user.role, 'FIELD_OFFICER'),
            eq(schema.user.isSystemOwner, false),
          ),
        )
        // Ascending by officer name (alphabetical directory).
        .orderBy(asc(schema.user.name))

      // Centre truth: today's group/officer school plan first, then the officer's
      // deployment, then a legacy check-in row. Resolved for every officer in one
      // pass so this list can never disagree with the Groups assignment panel.
      const centrePicks = await resolveOfficerCentreMap(
        rows.map((r) => ({ id: r.id, groupName: r.groupName, regionId: r.regionId }))
      )
      const centreMap = await loadCentresById(
        Array.from(centrePicks.values()).map((p) => p.centerId)
      )

      // Deduplicate by officer id (keeping latest assignment)
      const seen = new Set<string>()
      const officers: UserAccount[] = []

      for (const u of rows) {
        if (seen.has(u.id)) continue
        seen.add(u.id)

        const centrePick = centrePicks.get(u.id)
        const pickedCentre = centrePick ? centreMap.get(centrePick.centerId) : undefined
        officers.push({
          id: u.id,
          staffId: u.staffId || 'WAEC-GH-0000',
          email: u.email,
          name: u.name,
          phone: u.phone || '',
          pin: '', // never returned to clients — reset flow issues a fresh PIN instead
          role: 'FIELD_OFFICER',
          status: (u.status as any) || 'ACTIVE',
          region: u.regionName || 'Ashanti Region',
          group: u.groupName || 'Group 1',
          isGroupLeader: Boolean(u.isGroupLeader),
          assignedCenter: pickedCentre?.name || u.centerName || 'Unassigned',
          assignedCenterCode: pickedCentre?.code || u.centerCode || '',
          dutyStatus: u.assignmentStatus === 'ON_SITE' ? 'ON_DUTY' : 'OFF_DUTY',
          mustChangePassword: Boolean(u.mustChangePassword),
          passwordHash: '',
          photo: u.image || '',
          bio: u.bio || '',
          lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('en-GB') : 'Never',
          checkInTime: u.checkInTime
            ? new Date(u.checkInTime).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' GMT'
            : undefined,
        })
      }

      return NextResponse.json({ officers })
    }

    const officers = store.getFieldOfficers().map((o) => ({ ...o, pin: '' }))
    return NextResponse.json({ officers })
  } catch (error) {
    console.error('Failed to fetch field officers:', error)
    return NextResponse.json({ officers: store.getFieldOfficers().map((o) => ({ ...o, pin: '' })) })
  }
}

export async function POST(request: Request) {
  try {
    const gate = await requireAdmin(request as any)
    if (gate.error) return gate.error
    const raw = await request.json()
    const parsed = officerCreateSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid input' },
        { status: 400 }
      )
    }
    const {
      name,
      staffId,
      email,
      phone,
      pin,
      group,
      isGroupLeader,
      region,
      assignedCenter,
      assignedCenterCode,
    } = parsed.data
    const actorId = gate.user.id
    const actorName = gate.user.name

    // Single-admin rule: the system has exactly ONE Admin account (plus the
    // stealth system owner). Any attempt to create another ADMIN/SUPER_ADMIN
    // account is refused here and by the user_single_admin_idx DB index.
    const requestedRole = String((raw as { role?: unknown })?.role || '').toUpperCase()
    if (requestedRole === 'ADMIN' || requestedRole === 'SUPER_ADMIN') {
      if (isLiveDatabase && db) {
        const existingAdmins = await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(
            and(
              or(eq(schema.user.role, 'ADMIN'), eq(schema.user.role, 'SUPER_ADMIN')),
              eq(schema.user.isSystemOwner, false),
            ),
          )
          .limit(1)
        if (existingAdmins.length > 0) {
          return NextResponse.json(
            { error: 'Only one Admin account is permitted. Additional admin accounts cannot be created.' },
            { status: 403 },
          )
        }
      }
    }

    if (!name || !phone || !assignedCenter) {
      return NextResponse.json(
        { error: 'Name, Phone number, and Assigned Center are required' },
        { status: 400 }
      )
    }

    const effectiveStaffId = staffId || 'WAEC-GH-' + Math.floor(1000 + Math.random() * 9000)
    const effectiveEmail =
      email || `${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}.${Date.now().toString().slice(-3)}@waec.org`
    // Enforce the trivial-PIN policy on BOTH caller-supplied and generated PINs
    const supplied = Boolean(pin)
    let effectivePin = pin ? String(pin).padStart(4, '0') : ''
    if (supplied) {
      const check = validatePin(effectivePin, phone)
      if (!check.ok) {
        return NextResponse.json({ error: check.reason }, { status: 400 })
      }
    }

    // No PIN supplied — generate one that passes the policy
    if (!effectivePin) {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        effectivePin = String(1000 + Math.floor(Math.random() * 9000))
        if (validatePin(effectivePin, phone).ok) break
      }
    }

    const newUserId = `usr-off-${Date.now()}`

    if (isLiveDatabase && db) {
      const existing = await db
        .select()
        .from(schema.user)
        .where(or(eq(schema.user.phone, phone.trim()), eq(schema.user.staffId, effectiveStaffId)))
        .limit(1)

      if (existing.length > 0) {
        return NextResponse.json(
          { error: 'An officer with this phone number or Staff ID already exists.' },
          { status: 409 }
        )
      }

      // Resolve regionId dynamically from DB
      let resolvedRegionId = 'reg-ashanti'
      if (region) {
        const regRows = await db
          .select({ id: schema.regions.id, name: schema.regions.name })
          .from(schema.regions)
        const matchedReg = regRows.find((r) => r.name.toLowerCase().includes(String(region).toLowerCase()))
        if (matchedReg) resolvedRegionId = matchedReg.id
      }

      const split = splitName(name.trim())
      const resolvedGroupId = await resolveGroupId(group || 'Group 1', resolvedRegionId)
      await db.insert(schema.user).values({
        id: newUserId,
        name: name.trim(),
        title: split.title,
        firstName: split.firstName,
        lastName: split.lastName,
        email: effectiveEmail,
        staffId: effectiveStaffId,
        phone: phone.trim(),
        pin: hashPin(effectivePin),
        pinChangedAt: new Date(),
        groupName: group || 'Group 1',
        groupId: resolvedGroupId,
        isGroupLeader: Boolean(isGroupLeader),
        role: 'FIELD_OFFICER',
        status: 'ACTIVE',
        regionId: resolvedRegionId,
        mustChangePassword: false,
      })

      // NOTE: registering an officer does NOT invent a duty. Officers are
      // deployed to papers via the Timetable tab (officer_deployments) —
      // nothing else creates a duty record.

      await recordAuditLog({
        actorId,
        actorName,
        actorRole: 'ADMIN',
        action: 'USER_CREATED',
        entityType: 'users',
        entityId: newUserId,
        details: {
          message: `Registered officer ${name.trim()} (${effectiveStaffId}) at ${assignedCenter || 'Unassigned'}`,
          centerName: assignedCenter || 'Unassigned',
          group: group || 'Group 1',
        },
      })
    }

    const created = store.createUser({
      name,
      staffId: effectiveStaffId,
      email: effectiveEmail,
      phone: phone.trim(),
      pin: effectivePin,
      role: 'FIELD_OFFICER',
      status: 'ACTIVE',
      region: region || 'Ashanti Region',
      group: group || 'Group 1',
      isGroupLeader: Boolean(isGroupLeader),
      assignedCenter,
      assignedCenterCode: assignedCenterCode || '',
      passwordHash: '',
      photo: '',
    })

    return NextResponse.json(
      { success: true, officer: { ...created, id: newUserId, pin: '' } },
      { status: 201 }
    )
  } catch (error) {
    console.error('Failed to provision field officer:', error)
    return NextResponse.json({ error: 'Failed to provision field officer' }, { status: 500 })
  }
}

async function updateOfficerRecord(
  body: any,
  actorId: string,
  actorName: string,
  actorIsOwner = false,
) {
  const {
    id,
    action,
    status,
    newStatus,
    pin,
    newPin,
    name,
    email,
    phone,
    group,
    groupName,
    isGroupLeader,
    assignedCenter,
    assignedCenterCode,
    photo,
    image,
    bio,
    dutyStatus,
  } = body

  if (!id) {
    return { error: 'User ID is required', status: 400 }
  }

  const effectiveStatus = status || newStatus || (action === 'TOGGLE_STATUS' ? body.status : undefined)
  const effectivePin = pin || newPin || (action === 'RESET_PIN' ? body.newPin : undefined)
  const effectiveGroup = groupName || group
  const effectivePhoto = photo || image

  const userUpdates: Record<string, any> = { updatedAt: new Date() }
  if (effectiveStatus !== undefined) userUpdates.status = effectiveStatus
  if (effectivePin !== undefined) {
    let targetPhone = ''
    if (isLiveDatabase && db) {
      const targetRows = await db
        .select({ phone: schema.user.phone })
        .from(schema.user)
        .where(eq(schema.user.id, id))
        .limit(1)
      targetPhone = targetRows[0]?.phone || ''
    }
    const check = validatePin(String(effectivePin).trim(), targetPhone)
    if (!check.ok) {
      return { error: check.reason, status: 400 }
    }
    userUpdates.pin = hashPin(String(effectivePin).trim())
    userUpdates.pinChangedAt = new Date()
  }
  if (name !== undefined && String(name).trim()) userUpdates.name = String(name).trim()
  if (email !== undefined && String(email).trim()) userUpdates.email = String(email).trim()
  if (phone !== undefined) userUpdates.phone = String(phone).trim()
  if (effectiveGroup !== undefined) userUpdates.groupName = effectiveGroup
  if (isGroupLeader !== undefined) userUpdates.isGroupLeader = Boolean(isGroupLeader)
  if (effectivePhoto !== undefined) userUpdates.image = effectivePhoto
  if (bio !== undefined) userUpdates.bio = String(bio)

  if (isLiveDatabase && db) {
    const existingRows = await db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        status: schema.user.status,
        isSystemOwner: schema.user.isSystemOwner,
      })
      .from(schema.user)
      .where(eq(schema.user.id, id))
      .limit(1)

    if (existingRows.length === 0) {
      return { error: 'Officer not found in database', status: 404 }
    }

    const existing = existingRows[0]

    // Anti-lockout (app layer; DB trigger is the backstop): the protected
    // system account can never be edited by a regular WAEC admin.
    if (existing.isSystemOwner && !actorIsOwner) {
      return { error: 'Operation denied: Protected system account', status: 403 }
    }

    if (Object.keys(userUpdates).length > 1) {
      await db.update(schema.user).set(userUpdates).where(eq(schema.user.id, id))
    }

    if (
      assignedCenter !== undefined &&
      assignedCenterCode !== undefined &&
      assignedCenter === '' &&
      assignedCenterCode === ''
    ) {
      // Explicit unassign — remove all centre assignments for this officer
      await db.delete(schema.assignments).where(eq(schema.assignments.officerId, id))
    } else {
      // Centre changes flow through the Timetable deployments board.
      // An officer's check-in centre is never rewritten from a profile edit.
    }

    const targetName = (userUpdates.name as string) || existing.name
    let auditAction = 'USER_UPDATED'
    let auditMessage = `Updated profile for ${targetName}`

    if (effectiveStatus && effectiveStatus !== existing.status) {
      auditAction = effectiveStatus === 'REVOKED' ? 'USER_REVOKED' : 'USER_RESTORED'
      auditMessage =
        effectiveStatus === 'REVOKED'
          ? `Revoked access for ${targetName}`
          : `Restored active access for ${targetName}`
    } else if (effectivePin !== undefined && Object.keys(userUpdates).length === 2) {
      auditAction = 'PIN_RESET'
      auditMessage = `Reset login PIN for ${targetName}`
    }

    if (!actorIsOwner) {
      await recordAuditLog({
        actorId: actorId || 'usr-admin-hq',
        actorName: actorName || 'HQ Command',
        actorRole: 'ADMIN',
        action: auditAction,
        entityType: 'users',
        entityId: id,
        details: {
          message: auditMessage,
          targetName,
        },
      })
    }
  }

  const storeUpdates: Partial<UserAccount> = {}
  if (effectiveStatus !== undefined) storeUpdates.status = effectiveStatus as any
  if (effectivePin !== undefined) storeUpdates.pin = hashPin(String(effectivePin).trim())
  if (name !== undefined) storeUpdates.name = name.trim()
  if (email !== undefined) storeUpdates.email = email.trim()
  if (phone !== undefined) storeUpdates.phone = phone.trim()
  if (effectiveGroup !== undefined) storeUpdates.group = effectiveGroup
  if (isGroupLeader !== undefined) storeUpdates.isGroupLeader = Boolean(isGroupLeader)
  if (assignedCenter !== undefined) storeUpdates.assignedCenter = assignedCenter
  if (assignedCenterCode !== undefined) storeUpdates.assignedCenterCode = assignedCenterCode
  if (bio !== undefined) storeUpdates.bio = bio
  if (dutyStatus !== undefined) storeUpdates.dutyStatus = dutyStatus as any

  const updatedStoreOfficer = store.updateUser(id, storeUpdates)

  return { success: true, officer: updatedStoreOfficer }
}

export async function PUT(request: Request) {
  try {
    const gate = await requireAdmin(request as any)
    if (gate.error) return gate.error
    const body = await request.json()
    const result = await updateOfficerRecord(
      body,
      gate.user.id,
      gate.user.name,
      gate.user.isSystemOwner,
    )
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }
    return NextResponse.json({ success: true, officer: result.officer })
  } catch (error) {
    console.error('Failed to update officer (PUT):', error)
    return NextResponse.json({ error: 'Failed to update field officer' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  try {
    const gate = await requireAdmin(request as any)
    if (gate.error) return gate.error
    const body = await request.json()
    const result = await updateOfficerRecord(
      body,
      gate.user.id,
      gate.user.name,
      gate.user.isSystemOwner,
    )
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }
    return NextResponse.json({ success: true, officer: result.officer })
  } catch (error) {
    console.error('Failed to update officer (PATCH):', error)
    return NextResponse.json({ error: 'Failed to update field officer' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const gate = await requireAdmin(request as any)
    if (gate.error) return gate.error
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const actorId = gate.user.id
    const actorName = gate.user.name

    if (!id) {
      return NextResponse.json({ error: 'Officer ID is required' }, { status: 400 })
    }

    let deletedName = 'Officer'
    let deletedStaffId = ''

    if (isLiveDatabase && db) {
      const existing = await db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          staffId: schema.user.staffId,
          isSystemOwner: schema.user.isSystemOwner,
        })
        .from(schema.user)
        .where(eq(schema.user.id, id))
        .limit(1)

      if (existing.length === 0) {
        return NextResponse.json({ error: 'Officer not found in database' }, { status: 404 })
      }

      // Anti-lockout: the protected system account can never be deleted.
      if (existing[0].isSystemOwner && !gate.user.isSystemOwner) {
        return NextResponse.json(
          { error: 'Operation denied: Protected system account' },
          { status: 403 },
        )
      }

      deletedName = existing[0].name
      deletedStaffId = existing[0].staffId || ''

      // Clean up assignments
      await db.delete(schema.assignments).where(eq(schema.assignments.officerId, id))

      // Unassign incidents this officer owns (assignedTo is RESTRICT — it
      // would otherwise block the user delete below), then clean up the
      // officer's own incident updates and reported incidents.
      await db
        .update(schema.incidents)
        .set({ assignedTo: null, updatedAt: new Date() })
        .where(eq(schema.incidents.assignedTo, id))
      await db.delete(schema.incidentUpdates).where(eq(schema.incidentUpdates.actorId, id))
      await db.delete(schema.incidents).where(eq(schema.incidents.reportedBy, id))

      // Delete from Better Auth account, session, & user
      await db.delete(schema.account).where(eq(schema.account.userId, id))
      await db.delete(schema.session).where(eq(schema.session.userId, id))
      await db.delete(schema.user).where(eq(schema.user.id, id))

      if (!gate.user.isSystemOwner) {
        await recordAuditLog({
          actorId,
          actorName,
          actorRole: 'ADMIN',
          action: 'USER_DELETED',
          entityType: 'users',
          entityId: id,
          details: {
            message: `${actorName} decommissioned field officer ${deletedName} (${deletedStaffId || id})`,
            targetName: deletedName,
            staffId: deletedStaffId,
          },
        })
      }
    }

    store.users = store.users.filter((u) => u.id !== id && u.staffId !== id)

    return NextResponse.json({
      success: true,
      message: `Officer ${deletedName} decommissioned successfully`,
    })
  } catch (error) {
    console.error('Failed to delete officer:', error)
    return NextResponse.json({ error: 'Failed to delete field officer' }, { status: 500 })
  }
}
