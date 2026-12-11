'use client'

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { usePathname } from 'next/navigation'
import {
  DEFAULT_FLAG_KEYS,
  resolveEffectiveFlags,
  type EffectiveFlag,
  type FlagMode,
  type FeatureFlag,
} from '@/lib/feature-flags'

interface FeatureFlagsContextValue {
  flags: Record<string, EffectiveFlag>
  isEnabled: (key: string) => boolean
  getConfig: <T = Record<string, unknown>>(key: string) => T
  version: number
  mode: FlagMode
  loading: boolean
  refresh: () => Promise<void>
}

const FeatureFlagsContext = createContext<FeatureFlagsContextValue>({
  flags: {},
  isEnabled: (key) => DEFAULT_FLAG_KEYS[key] ?? true,
  getConfig: <T = Record<string, unknown>>(_key: string): T => ({} as T),
  version: 1,
  mode: 'live',
  loading: false,
  refresh: async () => {},
})

interface FlagsResponse {
  mode?: FlagMode
  version?: number
  flags?: Array<FeatureFlag & { effectiveEnabled?: boolean }>
}

/**
 * Reactive flag provider.
 *  - Live mode (every WAEC user): reads live_enabled from /api/feature-flags.
 *  - Preview mode (/sys-console + ?sys_mirror=1 iframes, owner session only):
 *    reads preview_enabled so the developer tests drafts on their own screen.
 * Polls every 30s and on tab focus — when the owner publishes, connected
 * admins/officers pick the new config up without a reload or redeploy.
 */
export function FeatureFlagProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || ''
  const [serverFlags, setServerFlags] = useState<FeatureFlag[]>([])
  const [version, setVersion] = useState(1)
  const [loading, setLoading] = useState(true)
  const [mirrorPreview, setMirrorPreview] = useState(false)
  const inflight = useRef(false)

  useEffect(() => {
    try {
      setMirrorPreview(
        new URLSearchParams(window.location.search).get('sys_mirror') === '1',
      )
    } catch {
      setMirrorPreview(false)
    }
  }, [])

  const isConsolePath = pathname.startsWith('/sys-console')
  const mode: FlagMode = isConsolePath || mirrorPreview ? 'preview' : 'live'

  const refresh = useCallback(async () => {
    if (inflight.current) return
    inflight.current = true
    try {
      const res = await fetch(`/api/feature-flags?mode=${mode}`, { cache: 'no-store' })
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as FlagsResponse
        if (Array.isArray(data.flags)) {
          setServerFlags(
            data.flags.map((f) => ({
              key: f.key,
              name: f.name,
              description: f.description ?? null,
              category: f.category,
              previewEnabled: Boolean(f.previewEnabled),
              liveEnabled: Boolean(f.liveEnabled),
              configJson: f.configJson || {},
            })),
          )
        }
        if (typeof data.version === 'number') setVersion(data.version)
      }
    } catch {
      // Fail-open: defaults keep the product usable if flags are unreachable.
    } finally {
      inflight.current = false
      setLoading(false)
    }
  }, [mode])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  const value = useMemo<FeatureFlagsContextValue>(() => {
    const flags = resolveEffectiveFlags(serverFlags, mode)
    return {
      flags,
      isEnabled: (key: string) => {
        const flag = flags[key]
        if (flag) return flag.enabled
        return DEFAULT_FLAG_KEYS[key] ?? true
      },
      getConfig: <T = Record<string, unknown>>(key: string): T => {
        const cfg = flags[key]?.configJson || {}
        return cfg as T
      },
      version,
      mode,
      loading,
      refresh,
    }
  }, [serverFlags, mode, version, loading, refresh])

  return (
    <FeatureFlagsContext.Provider value={value}>{children}</FeatureFlagsContext.Provider>
  )
}

export function useFeatureFlags(): FeatureFlagsContextValue {
  return useContext(FeatureFlagsContext)
}
