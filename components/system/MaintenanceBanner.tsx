'use client'

import React from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle } from 'lucide-react'
import { useFeatureFlags } from '@/components/system/FeatureFlagProvider'

/**
 * Global maintenance banner, driven by the maintenance_mode flag.
 * Text comes from the flag's config_json.message (developer-editable in
 * /sys-console). Hidden inside the console itself; shown in mirror previews
 * when the draft turns it on.
 */
export function MaintenanceBanner() {
  const pathname = usePathname() || ''
  const { isEnabled, getConfig } = useFeatureFlags()

  const inConsole = pathname.startsWith('/sys-console')
  if (!isEnabled('maintenance_mode')) return null
  if (inConsole) return null

  const config = getConfig<{ message?: string }>('maintenance_mode')
  const message =
    config?.message && String(config.message).trim()
      ? String(config.message)
      : 'WAEC M.O.S is under scheduled maintenance. Some features may be unavailable.'

  return (
    <div
      role="status"
      className="relative z-40 flex items-center justify-center gap-2 bg-amber-500 px-4 py-2 text-center text-xs font-semibold text-slate-950"
    >
      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}
