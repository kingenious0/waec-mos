'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Menu, Bell, Search, User, Volume2, VolumeX, X } from 'lucide-react'
import type { SessionData } from '@/lib/auth/session'
import {
  NotificationsPopover,
  type NotificationItem,
} from '@/components/admin/notifications/NotificationsPopover'

interface AdminTopNavProps {
  activeTabTitle: string
  searchQuery: string
  onSearchChange: (query: string) => void
  onToggleMobileMenu?: () => void
  onOpenProfile?: () => void
  onFocusOfficer?: (officerId?: string) => void
  onFocusSos?: () => void
  onCallEmergency?: () => void
  onOpenIncidents?: () => void
  onOpenSettings?: () => void
  session?: SessionData | null
  notifications?: NotificationItem[]
  notificationsLoading?: boolean
  onMarkAllRead?: () => Promise<void> | void
  unreadAlertsCount?: number
  sosAlarmArmed?: boolean
  onToggleSosAlarm?: () => void
}

export function AdminTopNav({
  activeTabTitle,
  searchQuery,
  onSearchChange,
  onToggleMobileMenu,
  onOpenProfile,
  onFocusOfficer,
  onFocusSos,
  onCallEmergency,
  onOpenIncidents,
  onOpenSettings,
  session,
  notifications = [],
  notificationsLoading = false,
  onMarkAllRead,
  unreadAlertsCount = 0,
  sosAlarmArmed = false,
  onToggleSosAlarm,
}: AdminTopNavProps) {
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  // The "/" badge promises a shortcut — make it real: pressing "/" anywhere
  // outside a text field jumps straight into search. Typing "/" in a field
  // (or with Ctrl/Cmd held) is left alone.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return
      }
      e.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const displayName = session?.name || 'Regional Command'
  const initials =
    displayName
      .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.)\s+/i, '')
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'HQ'

  return (
    <header className="h-14 border-b border-border bg-[#0B0D14] px-4 flex items-center justify-between shrink-0 select-none z-20 relative">
      {/* MOBILE HEADER VIEW (< 1024px) */}
      <div className="flex lg:hidden items-center justify-between w-full">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            aria-label="Open navigation menu"
            className="p-1.5 -ml-1 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted/50 cursor-pointer"
          >
            <Menu className="size-5" />
          </button>

          <div className="flex flex-col">
            <span className="text-xs font-semibold text-foreground">M.O.S ADMIN</span>
            <span className="text-xs font-sans font-medium text-sky-400 ">
              {activeTabTitle.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-bell-trigger="true"
            onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
            aria-label="Alerts"
            className={`relative p-2 rounded-full cursor-pointer transition-colors ${
              isNotificationsOpen
                ? 'bg-muted/80 text-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'
            }`}
          >
            <Bell className="size-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-status-sos ring-2 ring-[#0B0D14]" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenProfile}
            aria-label="Profile"
            className="size-8 rounded-full bg-sky-500/20 text-sky-400 border border-sky-500/30 flex items-center justify-center font-semibold text-xs hover:border-sky-400 transition-colors cursor-pointer overflow-hidden"
          >
            {session?.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.photo} alt={displayName} className="size-full object-cover" />
            ) : (
              <User className="size-4" />
            )}
          </button>
        </div>
      </div>

      {/* DESKTOP HEADER VIEW (>= 1024px) */}
      <div className="hidden lg:flex items-center justify-between w-full">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold text-foreground tracking-tight">{activeTabTitle}</h1>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-64 xl:w-80 min-w-0">
            <Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              aria-label="Search officers, centres and incidents"
              placeholder="Search officers, centres, incidents"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.blur()
                }
              }}
              className="w-full bg-[#111420] border border-border/80 rounded-lg pl-8.5 pr-11 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:border-brand/50 transition-colors"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            ) : (
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-xs font-sans text-muted-foreground bg-muted/40 rounded border border-border/40 pointer-events-none">
                /
              </kbd>
            )}
          </div>

          {/* SOS alarm arm/silence — chrome control, never over the map. */}
          {onToggleSosAlarm && (
            <button
              type="button"
              onClick={onToggleSosAlarm}
              aria-pressed={sosAlarmArmed}
              aria-label={sosAlarmArmed ? 'Turn off alarm sound' : 'Turn on alarm sound'}
              title={
                sosAlarmArmed
                  ? 'Alarm sound on — click to turn it off'
                  : 'Alarm sound off — click to turn it on'
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition cursor-pointer ${
                sosAlarmArmed
                  ? 'border-rose-500/60 bg-rose-600/90 text-white hover:bg-rose-500'
                  : 'border-border/80 bg-[#111420] text-muted-foreground hover:text-foreground'
              }`}
            >
              {sosAlarmArmed ? (
                <Volume2 className="size-4 shrink-0" />
              ) : (
                <VolumeX className="size-4 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                {sosAlarmArmed ? 'Alarm sound on' : 'Alarm sound off'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-bell-trigger="true"
            onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
            aria-label="Alerts"
            className={`relative p-2 rounded-lg cursor-pointer transition-colors ${
              isNotificationsOpen
                ? 'bg-muted/80 text-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'
            }`}
          >
            <Bell className="size-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-status-sos ring-2 ring-[#0B0D14]" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenProfile}
            title={displayName}
            className="size-8 rounded-full bg-[#1A233A] text-sky-400 border border-sky-500/25 flex items-center justify-center font-semibold text-xs hover:border-sky-400 transition-colors cursor-pointer overflow-hidden"
          >
            {session?.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.photo} alt={displayName} className="size-full object-cover" />
            ) : (
              initials
            )}
          </button>
        </div>
      </div>

      {/* Live Notifications Popover */}
      <NotificationsPopover
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={notifications}
        loading={notificationsLoading}
        onMarkAllRead={onMarkAllRead}
        onFocusOfficer={onFocusOfficer}
        onFocusSos={onFocusSos}
        onCallEmergency={onCallEmergency}
        onOpenIncidents={onOpenIncidents}
        onOpenSettings={onOpenSettings}
      />
    </header>
  )
}
