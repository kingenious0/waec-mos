import { NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { requireAdmin } from '@/lib/auth/guard'
import { recordAuditLog } from '@/lib/db/audit'
import { filterGroupOfficers } from '@/lib/field/group-assignment'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const MIN_GROUP_SIZE = 3
const MAX_GROUP_SIZE = 4

const memberSchema = z.object({
  groupId: z.string().min(1),
  officerId: z.string().min(1),
  action: z.enum(['add', 'remove', 'make-leader', 'move']),
  toGroupId: z.string().min(1).optional(),
})

/** Member ids of a group — canonical group_id, legacy group_name fallback. */
async function groupMemberIds(group: { id: string; name: string; regionId: string }) {
  if (!db) return []
  const rows = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(
      and(
        eq(schema.user.role, 'FIELD_OFFICER'),
        or(
          eq(schema.user.groupId, group.id),
          and(
            isNull(schema.user.groupId),
            eq(schema.user.groupName, group.name),
            eq(schema.user.regionId, group.regionId),
          ),
        ),
      ),
    )
  return rows.map((r) => r.id)
}

/** POST /api/field/groups/members — add, remove or promote an officer in a group. */
export async function POST(request: Request) {
  try {
    const gate = await requireAdmin(request as any)
    if (gate.error) return gate.error
    if (!isLiveDatabase || !db) {
      return NextResponse.json({ error: 'Database not connected' }, { status: 503 })
    }

    const parsed = memberSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid group member request.' }, { status: 400 })
    }
    const d = parsed.data

    const groupRows = await db
      .select()
      .from(schema.fieldGroups)
      .where(eq(schema.fieldGroups.id, d.groupId))
      .limit(1)
    const group = groupRows[0]
    if (!group) return NextResponse.json({ error: 'Group not found.' }, { status: 404 })

    const officerRows = await db
      .select({ id: schema.user.id, name: schema.user.name, role: schema.user.role, isGroupLeader: schema.user.isGroupLeader, groupId: schema.user.groupId })
      .from(schema.user)
      .where(eq(schema.user.id, d.officerId))
      .limit(1)
    const officer = officerRows[0]
    if (!officer || officer.role !== 'FIELD_OFFICER') {
      return NextResponse.json({ error: 'Choose a field officer.' }, { status: 400 })
    }

    const memberIds = await groupMemberIds(group)
    const isMember = memberIds.includes(officer.id)

    if (d.action === 'remove' || d.action === 'move') {
      // Hard floor: a group that already meets the minimum may not shrink below it.
      if (isMember && memberIds.length >= MIN_GROUP_SIZE && memberIds.length - 1 < MIN_GROUP_SIZE) {
        return NextResponse.json(
          { error: `Groups need at least ${MIN_GROUP_SIZE} officers. Move or add someone else first.` },
          { status: 409 },
        )
      }
    }

    if (d.action === 'remove') {
      if (group.leaderOfficerId === officer.id) {
        await db
          .update(schema.fieldGroups)
          .set({ leaderOfficerId: null, updatedAt: new Date() })
          .where(eq(schema.fieldGroups.id, group.id))
      }
      await db
        .update(schema.user)
        .set({ groupName: null, groupId: null, isGroupLeader: false, updatedAt: new Date() })
        .where(eq(schema.user.id, officer.id))

      await recordAuditLog({
        actorId: gate.user.id,
        actorName: gate.user.name || 'Unknown',
        actorRole: gate.user.role,
        action: 'FIELD_GROUP_MEMBER_REMOVED',
        entityType: 'field_groups',
        entityId: group.id,
        details: { officer: officer.name, group: group.name },
      })
      return NextResponse.json({ success: true })
    }

    if (d.action === 'move') {
      if (!d.toGroupId || d.toGroupId === group.id) {
        return NextResponse.json({ error: 'Choose a different group to move this officer to.' }, { status: 400 })
      }
      const targetRows = await db
        .select()
        .from(schema.fieldGroups)
        .where(eq(schema.fieldGroups.id, d.toGroupId))
        .limit(1)
      const target = targetRows[0]
      if (!target) return NextResponse.json({ error: 'Target group not found.' }, { status: 404 })
      const targetIds = await groupMemberIds(target)
      if (targetIds.length >= MAX_GROUP_SIZE && !targetIds.includes(officer.id)) {
        return NextResponse.json(
          { error: `That group already has ${MAX_GROUP_SIZE} officers.` },
          { status: 409 },
        )
      }
      const wasLeader = group.leaderOfficerId === officer.id
      if (wasLeader) {
        await db
          .update(schema.fieldGroups)
          .set({ leaderOfficerId: null, updatedAt: new Date() })
          .where(eq(schema.fieldGroups.id, group.id))
      }
      await db
        .update(schema.user)
        .set({
          groupName: target.name,
          groupId: target.id,
          regionId: target.regionId,
          isGroupLeader: false,
          updatedAt: new Date(),
        })
        .where(eq(schema.user.id, officer.id))
      await recordAuditLog({
        actorId: gate.user.id,
        actorName: gate.user.name || 'Unknown',
        actorRole: gate.user.role,
        action: 'OFFICER_SWAPPED',
        entityType: 'field_groups',
        entityId: target.id,
        details: {
          officer: officer.name,
          fromGroup: group.name,
          toGroup: target.name,
          wasLeader,
        },
      })
      return NextResponse.json({ success: true })
    }

    // add / make-leader both put the officer in the group and its region.
    if (!isMember && memberIds.length >= MAX_GROUP_SIZE) {
      return NextResponse.json(
        { error: `This group already has ${MAX_GROUP_SIZE} officers.` },
        { status: 409 },
      )
    }
    await db
      .update(schema.user)
      .set({
        groupName: group.name,
        groupId: group.id,
        regionId: group.regionId,
        isGroupLeader: d.action === 'make-leader' ? true : officer.isGroupLeader,
        updatedAt: new Date(),
      })
      .where(eq(schema.user.id, officer.id))

    if (d.action === 'make-leader') {
      const allOfficers = await db
        .select({
          id: schema.user.id,
          groupName: schema.user.groupName,
          regionId: schema.user.regionId,
        })
        .from(schema.user)
        .where(eq(schema.user.role, 'FIELD_OFFICER'))
      const demoteIds = filterGroupOfficers(allOfficers, group, officer.id).map((m) => m.id)
      if (demoteIds.length > 0) {
        await db
          .update(schema.user)
          .set({ isGroupLeader: false, updatedAt: new Date() })
          .where(inArray(schema.user.id, demoteIds))
      }
      // Canonical membership demote (group_id rows the legacy name missed).
      const otherMemberIds = memberIds.filter((id) => id !== officer.id)
      if (otherMemberIds.length > 0) {
        await db
          .update(schema.user)
          .set({ isGroupLeader: false, updatedAt: new Date() })
          .where(inArray(schema.user.id, otherMemberIds))
      }
      await db
        .update(schema.fieldGroups)
        .set({ leaderOfficerId: officer.id, updatedAt: new Date() })
        .where(eq(schema.fieldGroups.id, group.id))
    }

    await recordAuditLog({
      actorId: gate.user.id,
      actorName: gate.user.name || 'Unknown',
      actorRole: gate.user.role,
      action: d.action === 'make-leader' ? 'FIELD_GROUP_LEADER_SET' : 'FIELD_GROUP_MEMBER_ADDED',
      entityType: 'field_groups',
      entityId: group.id,
      details: { officer: officer.name, group: group.name, regionId: group.regionId },
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('field group member change failed:', err)
    return NextResponse.json({ error: 'Could not update group members.' }, { status: 500 })
  }
}
