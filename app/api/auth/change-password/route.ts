import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { hashPassword, verifyPassword } from '@/lib/auth/password'
import { recordAuditLog } from '@/lib/db/audit'
import { getSessionFromCookie } from '@/lib/auth/server-session'
import { hitRateLimit, requestIp } from '@/lib/auth/rate-limit'
import { eq } from 'drizzle-orm'

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromCookie(request)
    if (!session) {
      return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    }

    const ip = requestIp(request)
    const limit = await hitRateLimit(`change-password:${ip}:${session.userId}`, 5)
    if (limit.limited) {
      return NextResponse.json(
        { error: 'Too many attempts. Try again in a few minutes.' },
        { status: 429 }
      )
    }

    const { newPassword, currentPassword } = await request.json()

    if (!newPassword || String(newPassword).length < 8) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters long' },
        { status: 400 }
      )
    }

    if (!isLiveDatabase || !db) {
      return NextResponse.json(
        { error: 'Something went wrong on our side. Try again.' },
        { status: 503 }
      )
    }

    const existing = await db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        role: schema.user.role,
        passwordHash: schema.user.passwordHash,
        isSystemOwner: schema.user.isSystemOwner,
      })
      .from(schema.user)
      .where(eq(schema.user.id, session.userId))
      .limit(1)

    if (existing.length === 0) {
      return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    }

    // If a current password is set, require it — but never for first-time sets
    if (existing[0].passwordHash && currentPassword) {
      if (!verifyPassword(currentPassword, existing[0].passwordHash)) {
        return NextResponse.json(
          { error: 'Current password is not right.' },
          { status: 401 }
        )
      }
    }

    const hashed = hashPassword(String(newPassword))
    const isOwner = Boolean(existing[0].isSystemOwner)

    if (isOwner) {
      // The anti-lockout trigger blocks sensitive changes to the owner row
      // unless the transaction declares itself the owner. A dedicated Pool
      // connection guarantees one backend for BEGIN/set_config/UPDATE/COMMIT.
      const { neonConfig, Pool } = await import('@neondatabase/serverless')
      try {
        // `ws` ships with the Neon driver install but without type declarations.
        // @ts-expect-error -- runtime-only WebSocket constructor for the Pool
        const wsModule = await import('ws')
        neonConfig.webSocketConstructor = wsModule.default || wsModule
      } catch {
        // Node's global WebSocket is used as a fallback by the driver.
      }
      const { env } = await import('@/lib/env')
      const pool = new Pool({ connectionString: env.DATABASE_URL })
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`SELECT set_config('app.is_system_owner', 'true', true)`)
        await client.query(
          'UPDATE "user" SET password_hash = $1, must_change_password = false, "updatedAt" = now() WHERE id = $2',
          [hashed, session.userId],
        )
        await client.query('COMMIT')
      } catch (err) {
        try {
          await client.query('ROLLBACK')
        } catch {}
        throw err
      } finally {
        client.release()
        await pool.end().catch(() => {})
      }
    } else {
      await db
        .update(schema.user)
        .set({
          passwordHash: hashed,
          mustChangePassword: false,
          updatedAt: new Date(),
        })
        .where(eq(schema.user.id, session.userId))
    }

    // Keep Better Auth credential hash updated if present
    await db
      .update(schema.account)
      .set({ password: hashed, updatedAt: new Date() })
      .where(eq(schema.account.userId, session.userId))

    if (!isOwner) {
      await recordAuditLog({
        actorId: existing[0].id,
        actorName: existing[0].name,
        actorRole: existing[0].role,
        action: 'PASSWORD_ROTATED',
        entityType: 'users',
        entityId: existing[0].id,
        details: {
          message: `${existing[0].name} updated their account password`,
        },
      })
    }

    return NextResponse.json({ success: true, message: 'Password updated' })
  } catch (error) {
    console.error('Failed to change password:', error)
    return NextResponse.json(
      { error: 'Something went wrong on our side. Try again.' },
      { status: 500 }
    )
  }
}
