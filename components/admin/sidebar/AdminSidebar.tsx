'use client'

import React from 'react'
import {
  Compass,
  Laptop,
  Building2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Settings,
  ShieldCheck,
  CalendarDays,
  UsersRound,
  History,
} from 'lucide-react'
import { useFeatureFlags } from '@/components/system/FeatureFlagProvider'
import { ADMIN_TAB_FLAGS } from '@/lib/feature-flags'

interface AdminSidebarProps {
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
  isCollapsed: boolean
  onToggleCollapse: () => void
  sosCount: number
  adminName?: string
  adminPhoto?: string
  onOpenProfile?: () => void
  /** Tabs to hide entirely (Monitoring Boss restrictions). */
  hiddenTabs?: string[]
}

export function AdminSidebar({
  activeTab,
  onSelectTab,
  isCollapsed,
  onToggleCollapse,
  sosCount,
  adminName = 'Regional Command',
  adminPhoto,
  onOpenProfile,
  hiddenTabs = [],
}: AdminSidebarProps) {
  const initials =
    adminName
      .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.)\s+/i, '')
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'HQ'

  const { isEnabled } = useFeatureFlags()

  const navItems = [
    {
      id: 'map' as const,
      label: 'Live map',
      icon: Compass,
    },
    {
      id: 'directory' as const,
      label: 'Officers',
      icon: Laptop,
    },
    {
      id: 'centers' as const,
      label: 'Exam centres',
      icon: Building2,
    },
    {
      id: 'groups' as const,
      label: 'Field groups',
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
      label: 'Safety centre',
      icon: ShieldCheck,
    },
    {
      id: 'history' as const,
      label: 'History & Audit',
      icon: History,
    },
  ]

  return (
    <aside
      className={`relative hidden lg:flex flex-col border-r border-border bg-[#0B0D14] select-none transition-all duration-200 z-20 ${
        isCollapsed ? 'w-16' : 'w-60'
      }`}
    >
      {/* Sidebar Header */}
      <div className="h-14 border-b border-border/80 px-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5 overflow-hidden">
          {/* Official WAEC starburst */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/waec-logo.png"
            alt="WAEC emblem"
            className="size-8 shrink-0 object-contain"
            width={64}
            height={64}
          />
          {!isCollapsed && (
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-foreground truncate">M.O.S ADMIN</span>
              <span className="text-xs font-sans text-muted-foreground truncate">
                Monitoring system
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="text-muted-foreground hover:text-foreground p-1 rounded-md hover:bg-muted/50 transition-colors cursor-pointer"
        >
          {isCollapsed ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
        </button>
      </div>

      {/* Navigation Section */}
      <div className="flex-1 py-4 px-2.5 space-y-4">
        {!isCollapsed && (
          <div className="px-2 text-xs font-sans font-semibold text-muted-foreground">
            Main navigation
          </div>
        )}

        <nav className="space-y-1">
          {navItems
            .filter((item) => {
              if (hiddenTabs.includes(item.id)) return false
              const flagKey = ADMIN_TAB_FLAGS[item.id]
              return !flagKey || isEnabled(flagKey)
            })
            .map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer relative ${
                  isActive
                    ? 'bg-[#1E2B7B]/30 text-white border border-[#1E2B7B] font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'
                } ${isCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon className={`size-4 shrink-0 ${isActive ? 'text-indigo-300' : ''}`} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}

                {item.badge !== undefined && (
                  <span
                    className={`size-2 rounded-full bg-status-sos shrink-0 ${
                      isCollapsed ? 'absolute top-1.5 right-1.5' : 'ml-auto'
                    }`}
                  />
                )}
              </button>
            )
          })}
        </nav>
      </div>

      {/* Sidebar Footer */}
      <div className="border-t border-border/80 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenProfile}
            title="Open your profile"
            className="flex items-center gap-2.5 overflow-hidden text-left hover:opacity-90 transition cursor-pointer"
          >
            <div className="size-8 rounded-full bg-primary/20 border border-primary/30 text-primary font-semibold text-xs flex items-center justify-center shrink-0 overflow-hidden">
              {adminPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={adminPhoto} alt={adminName} className="size-full object-cover" />
              ) : (
                initials
              )}
            </div>
            {!isCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-medium text-foreground truncate" title={adminName}>
                  {adminName}
                </span>
                <div className="flex items-center gap-1.5 text-xs text-status-ok font-medium">
                  <span className="size-1.5 rounded-full bg-status-ok" />
                  <span>Online</span>
                </div>
              </div>
            )}
          </button>

          {!isCollapsed && (
            <button
              type="button"
              onClick={() => onSelectTab('settings')}
              title="Settings"
              aria-label="Settings"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-[#1E2B7B]/30 text-white ring-1 ring-[#1E2B7B]'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <Settings className="size-3.5" />
            </button>
          )}
        </div>

        {isCollapsed && (
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            title="Settings"
            aria-label="Settings"
            className={`w-full flex items-center justify-center p-1.5 rounded-md transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-[#1E2B7B]/30 text-white ring-1 ring-[#1E2B7B]'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
            }`}
          >
            <Settings className="size-4" />
          </button>
        )}
      </div>
    </aside>
  )
}
