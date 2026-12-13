'use client'

import React, { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Crown,
  Phone,
  TriangleAlert,
  UsersRound,
} from 'lucide-react'
import { PRESENT_REASONS } from '@/lib/field/present-reasons'
import { PROOF_REQUEST_REASONS } from '@/lib/field/proof-reasons'
import { formatRegionLabel } from '@/lib/region-name'
import {
  SchoolPickerSheet,
  type PickerCenter,
} from '@/components/field/SchoolPickerSheet'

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

export interface TodaySchoolCardProps {
  /** The signed-in officer's own plan for today (used when no team board). */
  selfOfficerId?: string | null
  selfName?: string
  selfPlan: { centerId: string; centerName: string | null; source: string } | null
  centerOptions: PickerCenter[]
  /** Group board — present only when the caller may see their group. */
  members?: TeamMemberPlan[] | null
  isLeader?: boolean
  groupName?: string | null
  regionName?: string | null
  /** Roster date being viewed (YYYY-MM-DD, GMT). Defaults to today. */
  rosterDate?: string
  onRosterDateChange?: (date: string) => void
  onSetSchool: (officerId: string, centerId: string, date?: string) => void
  onAssignAll?: (centerId: string, date: string) => void
  onMarkPresent: (officerId: string, reason: string) => void
  /** Group leader only — ask one teammate for a single watermarked photo. */
  onRequestPhoto?: (officerId: string, reason: string) => void
  busy?: boolean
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

function todayGmtString(): string {
  return new Date().toISOString().slice(0, 10)
}

function tomorrowGmtString(): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function StatusLine({ member }: { member: TeamMemberPlan }) {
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

const COMMAND_ROLES = ['ADMIN', 'SUPER_ADMIN', 'REGIONAL_COORD', 'SUPERVISOR']

/** Plain-language tag for who set this officer's school. */
function sourceTag(member: TeamMemberPlan): string | null {
  if (!member.planned) return null
  const role = (member.planned.assignedByRole || '').toUpperCase()
  if (COMMAND_ROLES.includes(role)) return 'Assigned by HQ Admin'
  if (member.planned.source === 'leader') return 'Assigned by Group Leader'
  if (member.isSelf) return 'Chosen by you'
  return 'Assigned by Group Leader'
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
 * My Group roster — every officer in the group, their school for the viewed
 * date, and (for the group leader) Assign/Change controls opening the
 * searchable school-picker sheet. Regular members see a read-only roster
 * with tap-to-call; nobody can reassign anybody else's school.
 */
export function TodaySchoolCard({
  selfOfficerId,
  selfName,
  selfPlan,
  centerOptions,
  members = null,
  isLeader = false,
  groupName,
  regionName,
  rosterDate,
  onRosterDateChange,
  onSetSchool,
  onAssignAll,
  onMarkPresent,
  onRequestPhoto,
  busy = false,
}: TodaySchoolCardProps) {
  const [reasonByOfficer, setReasonByOfficer] = useState<Record<string, string>>({})
  const [proofReasonByOfficer, setProofReasonByOfficer] = useState<Record<string, string>>({})
  const [picker, setPicker] = useState<
    { kind: 'officer'; officerId: string; officerName: string } | { kind: 'all' } | null
  >(null)

  const today = todayGmtString()
  const tomorrow = tomorrowGmtString()
  const viewedDate = rosterDate && /^\d{4}-\d{2}-\d{2}$/.test(rosterDate) ? rosterDate : today
  const isTodayView = viewedDate === today

  const rows: TeamMemberPlan[] =
    members && members.length > 0
      ? members
      : [
          {
            id: selfOfficerId || '',
            name: selfName || 'You',
            phone: '',
            staffId: '',
            isLeader: false,
            isSelf: true,
            planned: selfPlan,
            arrival: null,
            departure: null,
          },
        ]

  if (centerOptions.length === 0) return null

  const selfRow = rows.find((m) => m.isSelf)
  const othersAssigned = rows.some((m) => !m.isSelf && Boolean(m.planned))
  const showSelfReminder = isLeader && Boolean(selfRow && !selfRow.planned) && othersAssigned
  const canToggleDate = Boolean(onRosterDateChange) && members !== null

  const closePicker = () => setPicker(null)
  const handlePick = (centerId: string) => {
    if (!picker) return
    if (picker.kind === 'all') {
      onAssignAll?.(centerId, viewedDate)
    } else {
      onSetSchool(picker.officerId, centerId, viewedDate)
    }
    closePicker()
  }

  return (
    <section
      aria-label="My group"
      className="w-full rounded-2xl border border-[#22263C] bg-[#11131F] p-4 space-y-3 font-sans"
    >
      {/* Header: title/subtitle left, date toggle + Assign all right */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
            <UsersRound className="size-4 text-indigo-400 shrink-0" />
            My Group · {groupName || 'Group 1'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {regionName ? `${formatRegionLabel(regionName)} · ` : ''}
            {rows.length} {rows.length === 1 ? 'member' : 'members'}
            {!isTodayView ? ' · tomorrow' : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {canToggleDate && (
            <div
              role="group"
              aria-label="Roster date"
              className="flex items-center rounded-full border border-[#22263C] bg-[#0D1019] p-0.5"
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
                  aria-pressed={viewedDate === option.value}
                  onClick={() => onRosterDateChange?.(option.value)}
                  className={`min-h-8 rounded-full px-3 text-[11px] font-semibold transition cursor-pointer ${
                    viewedDate === option.value
                      ? 'bg-[#1E2B7B] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          {isLeader && members && members.length > 1 && onAssignAll && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPicker({ kind: 'all' })}
              className="min-h-9 px-2 text-xs font-semibold text-sky-400 hover:text-sky-300 disabled:opacity-50 cursor-pointer"
            >
              Assign all
            </button>
          )}
        </div>
      </div>

      {showSelfReminder && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200"
        >
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          Remember to assign a school to yourself.
        </p>
      )}

      <ul className="divide-y divide-[#1E2438]">
        {rows.map((m) => {
          const tag = sourceTag(m)
          const initial = initialsOf(m.name)
          return (
            <li key={m.id} className="py-3 first:pt-1 last:pb-1">
              <div className="flex items-start gap-3">
                <span className="relative shrink-0">
                  <span className="flex size-9 items-center justify-center rounded-full bg-[#1E294B] text-[11px] font-bold text-sky-200 border border-sky-400/20">
                    {initial || '—'}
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

                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <span className="truncate">{m.name}</span>
                    {m.isLeader && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-px text-[10px] font-bold text-amber-300">
                        <Crown className="size-3 text-amber-300" aria-hidden="true" />
                        Leader
                      </span>
                    )}
                    {m.isSelf && (
                      <span className="shrink-0 rounded-full border border-slate-500/40 bg-slate-500/15 px-1.5 py-px text-[10px] font-bold text-slate-300">
                        You
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug">
                    <StatusLine member={m} />
                  </p>
                </div>

                <div className="shrink-0 text-right max-w-[46%]">
                  {m.planned ? (
                    <>
                      <p
                        className="text-xs font-semibold leading-snug text-slate-100 line-clamp-2"
                        title={m.planned.centerName || undefined}
                      >
                        {m.planned.centerName || 'School assigned'}
                      </p>
                      {tag && <p className="mt-0.5 text-[10px] text-slate-500">{tag}</p>}
                    </>
                  ) : (
                    <p className="text-xs font-medium text-amber-300">No school assigned</p>
                  )}
                  {isLeader ? (
                    <button
                      type="button"
                      disabled={busy || !m.id}
                      onClick={() =>
                        setPicker({ kind: 'officer', officerId: m.id, officerName: m.name })
                      }
                      aria-label={`${m.planned ? 'Change' : 'Assign'} school for ${m.name}`}
                      className="mt-0.5 min-h-9 px-1 text-xs font-semibold text-sky-400 hover:text-sky-300 disabled:opacity-50 cursor-pointer"
                    >
                      {m.planned ? 'Change' : 'Assign'}
                    </button>
                  ) : (
                    m.phone && (
                      <a
                        href={`tel:${m.phone}`}
                        aria-label={`Call ${m.name}`}
                        className="mt-1 inline-flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      >
                        <Phone className="size-4" aria-hidden="true" />
                      </a>
                    )
                  )}
                </div>
              </div>

              {isLeader && !m.isSelf && !m.arrival && isTodayView && (
                <div className="flex items-center gap-1.5 pt-2">
                  <select
                    value={reasonByOfficer[m.id] || PRESENT_REASONS[0]}
                    onChange={(e) =>
                      setReasonByOfficer((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                    aria-label={`Reason ${m.name} has no GPS proof`}
                    className="h-11 flex-1 min-w-0 rounded-lg border border-[#2A3048] bg-[#0A0D17] px-2 text-xs text-slate-300 focus:outline-hidden focus:border-indigo-400 cursor-pointer"
                  >
                    {PRESENT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onMarkPresent(m.id, reasonByOfficer[m.id] || PRESENT_REASONS[0])}
                    className="h-11 shrink-0 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 transition cursor-pointer disabled:opacity-50"
                  >
                    Mark present
                  </button>
                </div>
              )}

              {isLeader && onRequestPhoto && rows.length > 1 && !m.isSelf && isTodayView && (
                <div className="flex items-center gap-1.5 pt-2 mt-1 border-t border-[#1E2438]">
                  <select
                    value={proofReasonByOfficer[m.id] || PROOF_REQUEST_REASONS[0]}
                    onChange={(e) =>
                      setProofReasonByOfficer((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                    aria-label={`Why ${m.name} should send a photo`}
                    className="h-11 flex-1 min-w-0 rounded-lg border border-[#2A3048] bg-[#0A0D17] px-2 text-xs text-slate-300 focus:outline-hidden focus:border-sky-400 cursor-pointer"
                  >
                    {PROOF_REQUEST_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onRequestPhoto(m.id, proofReasonByOfficer[m.id] || PROOF_REQUEST_REASONS[0])
                    }
                    className="h-11 shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 transition cursor-pointer disabled:opacity-50"
                  >
                    Ask for photo
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <p className="flex items-start gap-1.5 text-xs leading-snug text-slate-500">
        <TriangleAlert className="size-3 shrink-0 mt-px text-slate-600" />
        {isLeader
          ? 'Schools you set here update your team’s screens right away. Marking someone present by hand records your name and the reason — HQ sees it as unconfirmed until the officer taps “I’m here” or sends a photo.'
          : 'Your school is set by your group leader or HQ. If it looks wrong, call your leader from the list above.'}
      </p>

      <SchoolPickerSheet
        open={picker !== null}
        title={
          picker?.kind === 'all'
            ? 'Assign all to one school'
            : `Assign School — ${picker?.kind === 'officer' ? picker.officerName : ''}`
        }
        subtitle={
          isTodayView
            ? (regionName ? `${formatRegionLabel(regionName)} · today` : 'Today')
            : (regionName ? `${formatRegionLabel(regionName)} · tomorrow` : 'Tomorrow')
        }
        centers={centerOptions}
        defaultRegion={regionName || undefined}
        busy={busy}
        onClose={closePicker}
        onPick={handlePick}
      />

    </section>
  )
}
