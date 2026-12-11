/**
 * Remote feature flags — shared types, seed defaults and pure resolution logic.
 *
 * Two channels per flag:
 *  - live_enabled:    what every WAEC admin/officer receives.
 *  - preview_enabled: the developer's draft in /sys-console (mirror views).
 * `publish_feature_flags()` copies preview -> live atomically in Postgres.
 */
export type FlagCategory = 'admin_modules' | 'officer_modules' | 'security_gps' | 'system_wide'

export const FLAG_CATEGORY_LABELS: Record<FlagCategory, string> = {
  admin_modules: 'Admin Modules',
  officer_modules: 'Officer Modules',
  security_gps: 'Security & GPS',
  system_wide: 'System-Wide',
}

export interface FeatureFlag {
  key: string
  name: string
  description: string | null
  category: FlagCategory
  previewEnabled: boolean
  liveEnabled: boolean
  configJson: Record<string, unknown>
  updatedAt?: string | null
}

/** Effective value of a flag for a viewer mode. */
export interface EffectiveFlag extends FeatureFlag {
  enabled: boolean
}

export type FlagMode = 'live' | 'preview'

/**
 * Fail-open defaults used before the first server fetch lands (and if the
 * flags API is unreachable): core modules stay on, opt-in V2 modules and the
 * maintenance banner stay off — matching the seeded DB values.
 */
export const DEFAULT_FLAG_KEYS: Record<string, boolean> = {
  live_map: true,
  field_groups: true,
  exam_centres: true,
  sos_alerts: true,
  gps_auto_shutoff: true,
  strict_geofence_checkin: true,
  daily_summary_reports: false,
  malpractice_vault: false,
  maintenance_mode: false,
}

/** Resolve the effective enabled/config for each flag under a mode. Pure. */
export function resolveEffectiveFlags(
  flags: FeatureFlag[],
  mode: FlagMode,
): Record<string, EffectiveFlag> {
  const out: Record<string, EffectiveFlag> = {}
  for (const flag of flags) {
    out[flag.key] = {
      ...flag,
      enabled: mode === 'preview' ? flag.previewEnabled : flag.liveEnabled,
    }
  }
  return out
}

/** True when any draft differs from live (the "unpublished changes" badge). */
export function hasUnpublishedDrafts(flags: FeatureFlag[]): boolean {
  return flags.some((f) => f.previewEnabled !== f.liveEnabled)
}

/** Map admin tab ids to the flag that gates them. */
export const ADMIN_TAB_FLAGS: Record<string, string> = {
  map: 'live_map',
  centers: 'exam_centres',
  groups: 'field_groups',
}
