import { NextRequest, NextResponse } from 'next/server'
import { db, isLiveDatabase } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { getServerUser, requireSystemOwner } from '@/lib/auth/guard'
import { hasUnpublishedDrafts, type FeatureFlag } from '@/lib/feature-flags'

type FlagRow = typeof schema.appFeatureFlags.$inferSelect

function toFlag(row: FlagRow): FeatureFlag {
  return {
    key: row.key,
    name: row.name,
    description: row.description,
    category: row.category as FeatureFlag['category'],
    previewEnabled: Boolean(row.previewEnabled),
    liveEnabled: Boolean(row.liveEnabled),
    configJson: (row.configJson as Record<string, unknown>) || {},
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  }
}

async function loadFlags(): Promise<FeatureFlag[]> {
  if (!isLiveDatabase || !db) return []
  const rows = await db.select().from(schema.appFeatureFlags)
  return rows.map(toFlag)
}

async function loadVersion(): Promise<number> {
  if (!isLiveDatabase || !db) return 1
  const rows = await db
    .select({ configVersion: schema.systemConfigState.configVersion })
    .from(schema.systemConfigState)
    .where(eq(schema.systemConfigState.id, 1))
    .limit(1)
  return rows[0]?.configVersion ?? 1
}

/**
 * GET — effective flags for the caller.
 *  - Default (every WAEC user): live channel.
 *  - ?mode=preview: only honored for the system owner (mirror/console).
 */
export async function GET(request: NextRequest) {
  try {
    const flags = await loadFlags()
    const version = await loadVersion()
    const wantsPreview = request.nextUrl.searchParams.get('mode') === 'preview'
    const user = wantsPreview ? await getServerUser(request).catch(() => null) : null
    const preview = Boolean(wantsPreview && user?.isSystemOwner)

    return NextResponse.json({
      success: true,
      mode: preview ? 'preview' : 'live',
      version,
      hasDrafts: hasUnpublishedDrafts(flags),
      flags: flags.map((f) => ({
        ...f,
        effectiveEnabled: preview ? f.previewEnabled : f.liveEnabled,
      })),
    })
  } catch {
    return NextResponse.json(
      { success: false, mode: 'live', version: 1, hasDrafts: false, flags: [] },
      { status: 200 },
    )
  }
}

/** PATCH — owner only: update preview_enabled and/or config_json for one flag. */
export async function PATCH(request: NextRequest) {
  const gate = await requireSystemOwner(request)
  if (gate.error) return gate.error
  if (!isLiveDatabase || !db) {
    return NextResponse.json({ error: 'Database unavailable' }, { status: 503 })
  }
  try {
    const body = await request.json().catch(() => ({}))
    const key = String(body?.key || '')
    if (!key) return NextResponse.json({ error: 'Flag key is required' }, { status: 400 })

    const patch: Partial<FlagRow> = { updatedAt: new Date() }
    if (typeof body.previewEnabled === 'boolean') patch.previewEnabled = body.previewEnabled
    if (body.configJson !== undefined) {
      if (!body.configJson || typeof body.configJson !== 'object' || Array.isArray(body.configJson)) {
        return NextResponse.json({ error: 'config_json must be a JSON object' }, { status: 400 })
      }
      patch.configJson = body.configJson
    }
    if (patch.previewEnabled === undefined && patch.configJson === undefined) {
      return NextResponse.json(
        { error: 'Nothing to update — send previewEnabled and/or configJson' },
        { status: 400 },
      )
    }

    const updated = await db
      .update(schema.appFeatureFlags)
      .set(patch)
      .where(eq(schema.appFeatureFlags.key, key))
      .returning()
    if (updated.length === 0) {
      return NextResponse.json({ error: 'Unknown flag' }, { status: 404 })
    }

    const flags = await loadFlags()
    return NextResponse.json({
      success: true,
      version: await loadVersion(),
      hasDrafts: hasUnpublishedDrafts(flags),
      flags: flags.map((f) => ({ ...f, effectiveEnabled: f.previewEnabled })),
    })
  } catch {
    return NextResponse.json({ error: 'Could not update the flag' }, { status: 500 })
  }
}
