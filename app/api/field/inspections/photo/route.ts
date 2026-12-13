import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { getServerUser, roleKind } from '@/lib/auth/guard'

export const dynamic = 'force-dynamic'

/** GET /api/field/inspections/photo?id=<photoId> — stream a visit photo.
 *  Officers may view their own photos; command roles may view any. */
export async function GET(request: NextRequest) {
  try {
    const caller = await getServerUser(request)
    if (!caller) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    if (!isLiveDatabase || !db) return new NextResponse(null, { status: 404 })

    const id = request.nextUrl.searchParams.get('id') || ''
    if (!id) return new NextResponse(null, { status: 404 })

    const rows = await db
      .select({
        officerId: schema.evidencePhotos.officerId,
        mimeType: schema.evidencePhotos.mimeType,
        photo: schema.evidencePhotos.photo,
      })
      .from(schema.evidencePhotos)
      .where(eq(schema.evidencePhotos.id, id))
      .limit(1)
    const row = rows[0]
    if (!row?.photo) return new NextResponse(null, { status: 404 })

    const isOwner = row.officerId === caller.id
    const isCommand = roleKind(caller.role) !== 'officer'
    if (!isOwner && !isCommand) return new NextResponse(null, { status: 404 })

    return new NextResponse(row.photo as unknown as BodyInit, {
      headers: {
        'Content-Type': row.mimeType || 'image/jpeg',
        'Cache-Control': 'private, max-age=300',
      },
    })
  } catch {
    return new NextResponse(null, { status: 404 })
  }
}
