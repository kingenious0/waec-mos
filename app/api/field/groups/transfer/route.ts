import { NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { requireAdmin } from '@/lib/auth/guard'
import { recordAuditLog } from '@/lib/db/audit'
import { and, eq, or } from 'drizzle-orm'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const transferSchema = z.object({
  groupId: z.string().min(1),
  toRegionId: z.string().min(1),
})

/**
 * POST /api/field/groups/transfer — move a whole group (leader + members)
 * to another region in one action. Updates the group's region and every
 * member's posting region, and writes a movement audit record.
 */
export async function POST(request: Request) {
  try {
    const gate = await requireAdmin(request as any)
    if (gate.error) return gate.error
    if (!isLiveDatabase || !db) {
      return NextResponse.json({ error: 'Database not connected' }, { status: 503 })
    }

    const parsed = transferSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Choose a group and a destination region.' }, { status: 400 })
    }
    const { groupId, toRegionId } = parsed.data

    const [groupRows, regionRows] = await Promise.all([
      db.select().from(schema.fieldGroups).where(eq(schema.fieldGroups.id, groupId)).limit(1),
      db
        .select({ id: schema.regions.id, name: schema.regions.name })
        .from(schema.regions)
        .where(eq(schema.regions.id, toRegionId))
        .limit(1),
    ])
    const group = groupRows[0]
    const toRegion = regionRows[0]
    if (!group) return NextResponse.json({ error: 'Group not found.' }, { status: 404 })
    if (!toRegion) return NextResponse.json({ error: 'Choose a valid destination region.' }, { status: 400 })
    if (group.regionId === toRegionId) {
      return NextResponse.json({ error: 'That group is already in this region.' }, { status: 409 })
    }

    const fromRegionRows = await db
      .select({ name: schema.regions.name })
      .from(schema.regions)
      .where(eq(schema.regions.id, group.regionId))
      .limit(1)
    const fromRegionName = fromRegionRows[0]?.name || 'Unknown region'

    await db
      .update(schema.fieldGroups)
      .set({ regionId: toRegionId, updatedAt: new Date() })
      .where(eq(schema.fieldGroups.id, group.id))

    // Members: canonical group_id rows plus legacy name-matched rows.
    await db
      .update(schema.user)
      .set({ regionId: toRegionId, updatedAt: new Date() })
      .where(
        and(
          eq(schema.user.role, 'FIELD_OFFICER'),
          or(
            eq(schema.user.groupId, group.id),
            and(
              eq(schema.user.groupName, group.name),
              eq(schema.user.regionId, group.regionId),
            ),
          ),
        ),
      )

    await recordAuditLog({
      actorId: gate.user.id,
      actorName: gate.user.name || 'Unknown',
      actorRole: gate.user.role,
      action: 'GROUP_TRANSFERRED',
      entityType: 'field_groups',
      entityId: group.id,
      details: {
        message: `${group.name} moved from ${fromRegionName} to ${toRegion.name}`,
        group: group.name,
        fromRegion: fromRegionName,
        toRegion: toRegion.name,
      },
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('group transfer failed:', err)
    return NextResponse.json({ error: 'Could not transfer the group.' }, { status: 500 })
  }
}
