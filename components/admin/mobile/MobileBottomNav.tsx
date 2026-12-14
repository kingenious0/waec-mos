'use client'

import React from 'react'
import {
  Map,
  Users,
  Building2,
  AlertTriangle,
  ShieldCheck,
  CalendarDays,
  UsersRound,
  History,
} from 'lucide-react'
import { useFeatureFlags } from '@/components/system/FeatureFlagProvider'
import { ADMIN_TAB_FLAGS } from '@/lib/feature-flags'

interface MobileBottomNavProps {
  activeTab:
    | 'map'
    | 'directory'
    | 'centers'
    | 'incidents'
    | 'settings'
    | 'safety'
    | 'timetable'
    | 'groups'
    | 'history'
  onSelectTab: (
    tab:
      | 'map'
      | 'directory'
      | 'centers'
      | 'incidents'
      | 'settings'
      | 'safety'
      | 'timetable'
      | 'groups'
      | 'history',
  ) => void
  sosCount: number
  /** Tabs to hide entirely (Monitoring Boss restrictions). */
  hiddenTabs?: string[]
}

/**
 * Shared 76px bottom tab bar — same on every admin screen (< lg).
 * Four tabs; active tab gets a soft primary pill behind the icon.
 * Includes the iOS safe-area inset.
 */
export function MobileBottomNav({
  activeTab,
  onSelectTab,
  sosCount,
  hiddenTabs = [],
}: MobileBottomNavProps) {
  const { isEnabled } = useFeatureFlags()
  const tabs = [
    {
      id: 'map' as const,
      label: 'Live map',
      icon: Map,
    },
    {
      id: 'directory' as const,
      label: 'Officers',
      icon: Users,
    },
    {
      id: 'centers' as const,
      label: 'Centres',
      icon: Building2,
    },
    {
      id: 'groups' as const,
      label: 'Groups',
      icon: UsersRound,
    },
    {
      id: 'incidents' as const,
      label: 'Incidents',
      icon: AlertTriangle,
      badge: sosCount > 0 ? sosCount : undefined,
    },
    {
      id: 'timetable' as const,
      label: 'Timetable',
      icon: CalendarDays,
    },
    {
      id: 'safety' as const,
      label: 'Safety',
      icon: ShieldCheck,
    },
    {
      id: 'history' as const,
      label: 'History',
      icon: History,
    },
  ]

  return (
    <nav
      aria-label="Admin sections"
      className="lg:hidden shrink-0 z-30 border-t border-[#22263C] bg-[#0B0D14] flex overflow-x-auto select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs
        .filter((tab) => {
          if (hiddenTabs.includes(tab.id)) return false
          const flagKey = ADMIN_TAB_FLAGS[tab.id]
          return !flagKey || isEnabled(flagKey)
        })
        .map((tab) => {
        const Icon = tab.icon
        const isActive = activeTab === tab.id

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectTab(tab.id)}
            aria-current={isActive ? 'page' : undefined}
            className="flex min-w-[76px] flex-1 flex-col items-center justify-center gap-0.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] min-h-[76px] transition-colors cursor-pointer"
          >
            <span
              className={`relative flex items-center justify-center rounded-full px-5 py-1 transition-colors ${
                isActive ? 'bg-indigo-500/15' : ''
              }`}
            >
              <Icon
                className={`size-5.5 ${isActive ? 'text-indigo-300' : 'text-slate-500'}`}
                strokeWidth={isActive ? 2.4 : 2}
              />
              {tab.badge !== undefined && (
                <span className="absolute top-0 right-1 size-2.5 rounded-full bg-status-sos ring-2 ring-[#0B0D14]" />
              )}
            </span>
            <span
              className={`text-xs tracking-tight ${
                isActive ? 'text-indigo-300 font-semibold' : 'text-slate-500'
              }`}
            >
              {tab.label}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
