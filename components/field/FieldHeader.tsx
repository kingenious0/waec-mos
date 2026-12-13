'use client'

import React from 'react'
import { Crown } from 'lucide-react'
import type { SessionData } from '@/lib/auth/session'
import { regionBaseName } from '@/lib/region-name'

export type GpsChipState = 'good' | 'searching' | 'off' | 'denied'

interface FieldHeaderProps {
  session: SessionData | null
  /** GPS chip state: good (emerald) / searching (amber) / off+denied (red). */
  gpsState?: GpsChipState
  onOpenProfile: () => void
}

/** "Sat 29 Nov" in GMT — Ghana keeps GMT year-round. */
function todayLabel(): string {
  return new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Accra',
  })
}

const GPS_CHIP: Record<
  GpsChipState,
  { label: string; dotClass: string; wrapClass: string }
> = {
  good: {
    label: 'GPS good',
    dotClass: 'bg-emerald-400',
    wrapClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  searching: {
    label: 'Finding your location',
    dotClass: 'bg-amber-400',
    wrapClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  off: {
    label: 'Location off',
    dotClass: 'bg-rose-400',
    wrapClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
  denied: {
    label: 'Location off',
    dotClass: 'bg-rose-400',
    wrapClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
}

/**
 * Field home header (64px): "Today" + date · region · group on the left,
 * GPS chip + initials account button on the right. No wrapped name, no photo.
 */
export function FieldHeader({ session, gpsState = 'searching', onOpenProfile }: FieldHeaderProps) {
  const officerName = session?.name || 'Field Officer'
  const isLeader = Boolean(session?.isGroupLeader)
  const regionBase = regionBaseName(session?.region)
  const subParts = [todayLabel(), regionBase || null, session?.group || null].filter(Boolean)

  const initials = officerName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const chip = GPS_CHIP[gpsState]

  return (
    <header className="flex h-16 w-full shrink-0 items-center justify-between gap-3 border-b border-[#1A2035] bg-[#0A0D18] px-4 font-sans select-none">
      <div className="min-w-0">
        <p className="text-xl font-semibold leading-tight text-white">Today</p>
        <p className="flex items-center gap-1.5 truncate text-xs leading-tight text-slate-400">
          <span className="truncate">{subParts.join(' · ')}</span>
          {isLeader && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-px text-xs font-bold text-amber-300">
              <Crown className="size-3.5 text-amber-300" aria-hidden="true" />
              Leader
            </span>
          )}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium ${chip.wrapClass}`}
          role="status"
          aria-label={`Location: ${chip.label}`}
        >
          <span className={`size-2 shrink-0 rounded-full ${chip.dotClass}`} aria-hidden="true" />
          <span>{chip.label}</span>
        </span>

        <button
          type="button"
          onClick={onOpenProfile}
          aria-label={`Open profile for ${officerName}`}
          title={officerName}
          className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#1E294B] text-sm font-bold text-sky-200 border border-sky-400/25 transition hover:border-sky-400"
        >
          {initials || 'FO'}
          {isLeader && (
            <span
              className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-400 border border-[#0A0D18] shadow"
              aria-label="Group leader"
            >
              <Crown className="size-2.5 text-slate-950" aria-hidden="true" />
            </span>
          )}
        </button>
      </div>
    </header>
  )
}
