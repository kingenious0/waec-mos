import { describe, it, expect } from 'vitest'
import {
  resolveEffectiveFlags,
  hasUnpublishedDrafts,
  DEFAULT_FLAG_KEYS,
  type FeatureFlag,
} from '@/lib/feature-flags'
import { buildTelemetryPayload } from '@/lib/telemetry'

function flag(partial: Partial<FeatureFlag>): FeatureFlag {
  return {
    key: 'live_map',
    name: 'Live Command Map',
    description: null,
    category: 'admin_modules',
    previewEnabled: true,
    liveEnabled: true,
    configJson: {},
    ...partial,
  }
}

describe('feature flag resolution', () => {
  it('reads live_enabled for WAEC users', () => {
    const flags = [flag({ previewEnabled: false, liveEnabled: true })]
    expect(resolveEffectiveFlags(flags, 'live').live_map.enabled).toBe(true)
  })

  it('reads preview_enabled in preview mode', () => {
    const flags = [flag({ previewEnabled: false, liveEnabled: true })]
    expect(resolveEffectiveFlags(flags, 'preview').live_map.enabled).toBe(false)
  })

  it('detects unpublished drafts only when channels differ', () => {
    expect(hasUnpublishedDrafts([flag({ previewEnabled: true, liveEnabled: true })])).toBe(false)
    expect(hasUnpublishedDrafts([flag({ previewEnabled: false, liveEnabled: true })])).toBe(true)
    expect(hasUnpublishedDrafts([])).toBe(false)
  })

  it('fail-open defaults keep core modules on and V2/maintenance off', () => {
    expect(DEFAULT_FLAG_KEYS.live_map).toBe(true)
    expect(DEFAULT_FLAG_KEYS.sos_alerts).toBe(true)
    expect(DEFAULT_FLAG_KEYS.maintenance_mode).toBe(false)
    expect(DEFAULT_FLAG_KEYS.daily_summary_reports).toBe(false)
  })
})

describe('telemetry payload builder', () => {
  it('clamps message and stack lengths', () => {
    const payload = buildTelemetryPayload({
      eventType: 'client_error',
      route: '/admin',
      message: 'x'.repeat(5000),
      stackTrace: 'y'.repeat(20000),
    })
    expect(payload.message).toHaveLength(2000)
    expect(payload.stackTrace).toHaveLength(8000)
    expect(payload.route).toBe('/admin')
  })

  it('merges device metadata under event metadata (event wins)', () => {
    const payload = buildTelemetryPayload(
      { eventType: 'page_view', route: '/field', metadata: { source: 'event' } },
      { source: 'device', userAgent: 'UA' },
    )
    expect(payload.metadata.source).toBe('event')
    expect(payload.metadata.userAgent).toBe('UA')
  })
})
