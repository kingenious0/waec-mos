'use client'

import React, { useState } from 'react'
import { CheckCircle2, Clock3, Crown, Phone, UsersRound, X } from 'lucide-react'
import { formatRegionLabel } from '@/lib/region-name'

export interface TeamMemberPlan {
  id: string
  name: string
  phone: string
  staffId: string
  isLeader: boolean
  isSelf: boolean
  planned: {
    centerId: string
    centerName: string | null
    source: string
    assignedByRole?: string | null
    assignedByName?: string | null
  } | null
  arrival: { at: string | null; confirmedAt: string | null; accuracyTier: string | null } | null
  departure: { at: string | null; duringPaper: boolean } | null
}

interface MyTeamRowProps {
  members: TeamMemberPlan[]
  groupName?: string | null
  regionName?: string | null
  rosterDate: string
  today: string
  tomorrow: string
  onRosterDateChange: (date: string) => void
}

/** "07:58" in GMT — Ghana keeps GMT year-round. */
function timeOfDay(iso?: string | null): string {
  if (!iso) return '--:--'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return '--:--'
  return new Date(ts).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Accra',
  })
}

function StatusLine({ member, isTodayView }: { member: TeamMemberPlan; isTodayView: boolean }) {
  if (!isTodayView) {
    return (
      <span className="text-slate-500">
        {member.planned ? 'School chosen' : 'No school yet'}
      </span>
    )
  }
  if (member.arrival?.confirmedAt) {
    return (
      <span className="inline-flex items-center gap-1.5 text-emerald-400">
        <CheckCircle2 className="size-3.5 shrink-0" />
        Arrived · {timeOfDay(member.arrival.at)}
      </span>
    )
  }
  if (member.arrival) {
    return (
      <span className="inline-flex items-center gap-1.5 text-amber-300">
        <Clock3 className="size-3.5 shrink-0" />
        Arrived · {timeOfDay(member.arrival.at)} (app opened)
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-slate-500">
      <Clock3 className="size-3.5 shrink-0" />
      Not arrived yet
    </span>
  )
}

function initialsOf(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

/**
 * Slim "My team (n)" row that opens a bottom sheet with the whole group:
 * names, arrival status, each person's school and tap-to-call.
 * Read-only by design — schools are chosen by the officers themselves.
 */
export function MyTeamRow({
  members,
  groupName,
  regionName,
  rosterDate,
  today,
  tomorrow,
  onRosterDateChange,
}: MyTeamRowProps) {
  const [open, setOpen] = useState(false)
  const isTodayView = rosterDate === today

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-[#22263C] bg-[#131823] px-4 py-3 text-left font-sans cursor-pointer hover:border-slate-600/60 transition"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1E294B] text-sky-300">
          <UsersRound className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-white">
            My team ({members.length})
          </span>
          <span className="block truncate text-sm text-slate-500">
            {groupName ? `${groupName} · ` : ''}
            {regionName ? formatRegionLabel(regionName) : 'Your group'}
          </span>
        </span>
        <span className="shrink-0 text-sm font-semibold text-sky-400">View</span>
      </button>

      {open && (
        <div role="dialog" aria-modal="true" aria-label="My team" className="fixed inset-0 z-[70] font-sans">
          <button
            type="button"
            aria-label="Close team list"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/70 cursor-default animate-in fade-in"
          />
          <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[85vh] w-full max-w-xl flex-col rounded-t-3xl border-t border-[#1E273E] bg-[#0B0E14] shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="flex items-start justify-between gap-3 border-b border-[#1E2438] px-4 py-3.5">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">
                  My team ({members.length})
                </h3>
                <p className="mt-0.5 text-sm text-slate-500">
                  {[groupName, regionName ? formatRegionLabel(regionName) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="px-4 pt-3">
              <div
                role="group"
                aria-label="Roster date"
                className="inline-flex items-center rounded-full border border-[#22263C] bg-[#0D1019] p-0.5"
              >
                {(
                  [
                    { label: 'Today', value: today },
                    { label: 'Tomorrow', value: tomorrow },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={rosterDate === option.value}
                    onClick={() => onRosterDateChange(option.value)}
                    className={`min-h-10 rounded-full px-4 text-sm font-semibold transition cursor-pointer ${
                      rosterDate === option.value
                        ? 'bg-[#1E2B7B] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <ul className="min-h-0 flex-1 divide-y divide-[#1E2438] overflow-y-auto px-4 py-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
              {members.length === 0 ? (
                <li className="py-8 text-center text-sm text-slate-500">
                  No team members to show yet.
                </li>
              ) : (
                members.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-3">
                    <span className="relative shrink-0">
                      <span className="flex size-10 items-center justify-center rounded-full bg-[#1E294B] text-xs font-bold text-sky-200 border border-sky-400/20">
                        {initialsOf(m.name) || '—'}
                      </span>
                      {m.isLeader && (
                        <span
                          className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-400 border border-[#0B0E14] shadow"
                          aria-label="Group leader"
                        >
                          <Crown className="size-2.5 text-slate-950" aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-100">
                        <span className="truncate">{m.name}</span>
                        {m.isLeader && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-px text-xs font-bold text-amber-300">
                            <Crown className="size-3.5 text-amber-300" aria-hidden="true" />
                            Leader
                          </span>
                        )}
                        {m.isSelf && (
                          <span className="shrink-0 rounded-full border border-slate-500/40 bg-slate-500/15 px-1.5 py-px text-xs font-bold text-slate-300">
                            You
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-sm leading-snug">
                        <StatusLine member={m} isTodayView={isTodayView} />
                      </span>
                      <span className="block truncate text-sm text-slate-400">
                        {m.planned?.centerName || (
                          <span className="text-amber-300">No school assigned</span>
                        )}
                      </span>
                    </span>
                    {m.phone && (
                      <a
                        href={`tel:${m.phone}`}
                        aria-label={`Call ${m.name}`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      >
                        <Phone className="size-4" aria-hidden="true" />
                      </a>
                    )}
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  )
}
