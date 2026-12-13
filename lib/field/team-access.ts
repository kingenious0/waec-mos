/**
 * Who may act on whose duty.
 *
 * A group leader sets schools and marks attendance for the officers in their
 * own group — nobody else's. Command roles (HQ, controllers) can act on anyone.
 * One rule, used by the day-plan API, the arrival API and anything else that
 * writes to another officer's record.
 */

import { db } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { roleKind } from '@/lib/auth/guard'
import { loadOfficerGroup } from '@/lib/field/groups'

export interface ActingUser {
  id: string
  role: string
}

export async function canActOnOfficer(
  caller: ActingUser,
  targetOfficerId: string
): Promise<boolean> {
  // Acting on yourself is always fine.
  if (targetOfficerId === caller.id) return true
  if (roleKind(caller.role) !== 'officer') return true

  if (!db) return false

  const rows = await db
    .select({
      id: schema.user.id,
      isGroupLeader: schema.user.isGroupLeader,
      groupName: schema.user.groupName,
      groupId: schema.user.groupId,
    })
    .from(schema.user)
    .where(and(eq(schema.user.id, caller.id)))
    .limit(1)
  const me = rows[0]
  if (!me?.isGroupLeader) return false

  const targets = await db
    .select({ groupName: schema.user.groupName, groupId: schema.user.groupId })
    .from(schema.user)
    .where(eq(schema.user.id, targetOfficerId))
    .limit(1)
  const target = targets[0]

  // Canonical: both officers carry the same group_id and the caller leads it.
  if (me.groupId && target?.groupId) {
    if (me.groupId !== target.groupId) return false
    const myGroup = await loadOfficerGroup(caller.id)
    return Boolean(myGroup && myGroup.id === me.groupId && await callerLeadsGroup(caller.id, myGroup.id))
  }

  // Legacy fallback: same group_name string (pre-backfill rows).
  return Boolean(me.groupName) && Boolean(target?.groupName) && target!.groupName === me.groupName
}

async function callerLeadsGroup(callerId: string, groupId: string): Promise<boolean> {
  if (!db) return false
  const rows = await db
    .select({ leaderOfficerId: schema.fieldGroups.leaderOfficerId })
    .from(schema.fieldGroups)
    .where(eq(schema.fieldGroups.id, groupId))
    .limit(1)
  return rows[0]?.leaderOfficerId === callerId
}
