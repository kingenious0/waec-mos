import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { desc, eq } from 'drizzle-orm'
import { requireAdmin } from '@/lib/auth/guard'
import { recordAuditLog } from '@/lib/db/audit'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const resetSchema = z.object({
  /** Optional: open the next cycle immediately with this type. */
  nextCycleType: z.enum(['BECE', 'WASSCE', 'NOVDEC', 'OTHER']).optional(),
})

/**
 * POST /api/admin/cycle-reset — archive the active exam cycle and wipe live
 * operational state for the next run (Admin + Super Admin).
 *
 * Archived: the ACTIVE operations row (status -> ARCHIVED).
 * Wiped: daily school plans, shift assignments, deployments, field groups,
 * and every officer's group membership/leadership.
 * Kept: accounts, centres, inspection history, arrival ledger, audit trail.
 */
export async function POST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if (gate.error) return gate.error
  // Exact-role lock: cycle reset is an Admin/Super Admin action only —
  // the Monitoring Boss (classified admin for read/manage) is excluded.
  if (!['ADMIN', 'SUPER_ADMIN'].includes(String(gate.user.role || '').toUpperCase())) {
    return NextResponse.json(
      { error: 'Only the Admin account can archive and reset an exam cycle.' },
      { status: 403 },
    )
  }
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ error: 'Database not connected' }, { status: 503 })
  }
  try {
    const parsed = resetSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid reset request.' }, { status: 400 })
    }

    const activeRows = await db
      .select()
      .from(schema.operations)
      .where(eq(schema.operations.status, 'ACTIVE'))
      .orderBy(desc(schema.operations.createdAt))
      .limit(1)
    const active = activeRows[0] || null

    let archivedOperation: string | null = null
    if (active) {
      await db
        .update(schema.operations)
        .set({ status: 'ARCHIVED' })
        .where(eq(schema.operations.id, active.id))
      archivedOperation = active.name
    }

    const deletedPlans = await db
      .delete(schema.dailySchoolAssignments)
      .returning({ id: schema.dailySchoolAssignments.id })
    const deletedAssignments = await db
      .delete(schema.assignments)
      .returning({ id: schema.assignments.id })
    const deletedDeployments = await db
      .delete(schema.officerDeployments)
      .returning({ id: schema.officerDeployments.id })
    const deletedGroups = await db
      .delete(schema.fieldGroups)
      .returning({ id: schema.fieldGroups.id })

    const clearedOfficers = await db
      .update(schema.user)
      .set({
        groupId: null,
        groupName: 'Unassigned',
        isGroupLeader: false,
        updatedAt: new Date(),
      })
      .where(eq(schema.user.role, 'FIELD_OFFICER'))
      .returning({ id: schema.user.id })

    let newOperation: string | null = null
    if (parsed.data.nextCycleType) {
      const now = new Date()
      const end = new Date(now)
      end.setMonth(end.getMonth() + 6)
      const inserted = await db
        .insert(schema.operations)
        .values({
          id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: `${parsed.data.nextCycleType} ${now.getUTCFullYear()}`,
          seriesYear: now.getUTCFullYear(),
          startDate: now,
          endDate: end,
          status: 'ACTIVE',
          cycleType: parsed.data.nextCycleType,
        })
        .returning({ id: schema.operations.id, name: schema.operations.name })
      newOperation = inserted[0]?.name || null
    }

    await recordAuditLog({
      actorId: gate.user.id,
      actorName: gate.user.name,
      actorRole: gate.user.role,
      action: 'CYCLE_RESET',
      entityType: 'operations',
      entityId: active?.id || 'none',
      details: {
        message: `Archived cycle "${archivedOperation || 'none'}" and reset live operations for a new exam run.`,
        archivedOperation,
        newOperation,
        deletedPlans: deletedPlans.length,
        deletedAssignments: deletedAssignments.length,
        deletedDeployments: deletedDeployments.length,
        deletedGroups: deletedGroups.length,
        clearedOfficers: clearedOfficers.length,
      },
    })

    return NextResponse.json({
      success: true,
      archivedOperation,
      newOperation,
      counts: {
        plans: deletedPlans.length,
        assignments: deletedAssignments.length,
        deployments: deletedDeployments.length,
        groups: deletedGroups.length,
        officersCleared: clearedOfficers.length,
      },
    })
  } catch (err) {
    console.error('cycle reset failed:', err)
    return NextResponse.json({ error: 'Cycle reset failed. Nothing was changed if an early step failed.' }, { status: 500 })
  }
}
