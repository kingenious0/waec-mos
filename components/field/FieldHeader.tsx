'use client'

import React from 'react'
import { Crown, LogOut, User } from 'lucide-react'
import type { SessionData } from '@/lib/auth/session'

interface FieldHeaderProps {
  session: SessionData | null
  zoneName?: string
  batteryLevel?: number | null
  isGpsActive?: boolean
  onOpenProfile: () => void
  onLogout: () => void
}

export function FieldHeader({
  session,
  zoneName,
  batteryLevel = null,
  isGpsActive = true,
  onOpenProfile,
  onLogout,
}: FieldHeaderProps) {
  const officerName = session?.name || 'Field Officer'
  const isLeader = Boolean(session?.isGroupLeader)
  const groupLabel = session?.group || 'Field Officer'
  const staffId = session?.staffId || ''

  const initials = officerName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const batteryDisplay = typeof batteryLevel === 'number' ? `${batteryLevel}%` : '--%'
  const isLowBattery = typeof batteryLevel === 'number' && batteryLevel < 25

  return (
    <header className="w-full shrink-0 z-30 px-4 py-3 bg-[#0A0D18]/95 border-b border-[#1A2035] flex items-center justify-between font-sans select-none">
      {/* --- MOBILE HEADER (< 1024px) --- */}
      <div className="flex lg:hidden items-center justify-between w-full">
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative shrink-0">
            <div className="size-10 rounded-full bg-[#F6D300] flex items-center justify-center font-semibold text-black text-base shadow-sm">
              {initials}
            </div>
            {isLeader && (
              <span
                className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-400 border border-[#0A0D18] shadow"
                aria-label="Group leader"
              >
                <Crown className="size-2.5 text-slate-950" aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="min-w-0 flex flex-col">
            <span title={officerName} className="truncate text-sm font-semibold text-white tracking-tight leading-snug">
              {officerName}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-400 font-medium leading-none mt-0.5">
              {groupLabel}
              {isLeader && (
                <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-px text-[10px] font-bold text-amber-300">
                  <Crown className="size-3 text-amber-300" aria-hidden="true" />
                  Leader
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] tabular-nums border ${
              isLowBattery
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                : 'bg-[#12192A] border-[#1E2942] text-slate-200'
            }`}
          >
            <span
              className={`size-2 rounded-full ${isGpsActive ? 'bg-emerald-400' : 'bg-rose-400'}`}
            />
            <span className="flex flex-col font-medium leading-tight"><span>{isGpsActive ? 'GPS active' : 'GPS offline'}</span><span>Battery {batteryDisplay}</span></span>
          </div>

          <button
            type="button"
            onClick={onOpenProfile}
            title={`View profile for ${officerName}`}
            aria-label={`Open profile for ${officerName}`}
            className="size-11 rounded-full bg-[#1E294B] text-sky-300 flex items-center justify-center border border-sky-400/25 hover:border-sky-400 transition cursor-pointer overflow-hidden shrink-0"
          >
            {session?.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.photo} alt={officerName} className="size-full object-cover" />
            ) : (
              <User className="size-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* --- DESKTOP HEADER (>= 1024px) --- */}
      <div className="hidden lg:flex items-center justify-between w-full">
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <div className="size-10 rounded-full bg-[#F6D300] flex items-center justify-center font-semibold text-black text-base shadow-sm">
              {initials}
            </div>
            {isLeader && (
              <span
                className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-400 border border-[#0A0D18] shadow"
                aria-label="Group leader"
              >
                <Crown className="size-2.5 text-slate-950" aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-white tracking-tight">WAEC MOS Field</span>
            <span className="text-xs text-slate-400 font-medium">{zoneName || ''}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#12192A] border border-[#1E2942] text-xs text-slate-200">
            <span
              className={`size-2 rounded-full ${isGpsActive ? 'bg-emerald-400' : 'bg-rose-400'}`}
            />
            <span className="font-medium">{isGpsActive ? 'GPS active' : 'GPS offline'}</span>
          </div>

          <div
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs tabular-nums border ${
              isLowBattery
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                : 'bg-[#12192A] border-[#1E2942] text-slate-200'
            }`}
          >
            <span className="font-medium">Battery {batteryDisplay}</span>
          </div>

          <div className="flex flex-col text-right">
            <span className="text-xs font-semibold text-white">{officerName}</span>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              {staffId ? `${staffId} · ` : ''}
              {groupLabel}
              {isLeader && (
                <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-px text-[10px] font-bold text-amber-300">
                  <Crown className="size-3 text-amber-300" aria-hidden="true" />
                  Leader
                </span>
              )}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenProfile}
            title={`View profile for ${officerName}`}
            aria-label="Officer Profile"
            className="size-10 rounded-full bg-[#1E294B] text-sky-300 font-semibold text-xs flex items-center justify-center border border-sky-400/25 hover:border-sky-400 transition cursor-pointer overflow-hidden"
          >
            {session?.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.photo} alt={officerName} className="size-full object-cover" />
            ) : (
              initials || 'FO'
            )}
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="Sign out of field session"
            aria-label="Sign Out"
            className="p-2 text-slate-400 hover:text-red-400 rounded-lg hover:bg-red-500/10 transition cursor-pointer ml-1"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </header>
  )
}
