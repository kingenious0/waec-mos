'use client'

import React, { useState } from 'react'
import { MoreVertical, MapPin, Pencil, Trash2 } from 'lucide-react'
import type { ExamCenter } from '@/components/admin/FleetMap'

interface MobileCenterCardProps {
  index: number
  center: ExamCenter
  /** Officers with a FRESH update inside the check-in area (shared rule). */
  atCentreCount?: number
  selected?: boolean
  onToggleSelect?: (center: ExamCenter) => void
  onFocus: (center: ExamCenter) => void
  onEdit: (center: ExamCenter) => void
  onDelete: (center: ExamCenter) => void
}

/**
 * Compact examination-centre card for the mobile Centres tab:
 * index tile, name + code/district, status tag, one line of facts
 * (assigned · at the centre · check-in area), one primary action and a
 * ⋯ menu.
 */
export function MobileCenterCard({
  index,
  center,
  atCentreCount = 0,
  selected = false,
  onToggleSelect,
  onFocus,
  onEdit,
  onDelete,
}: MobileCenterCardProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const openIncidents = center.openIncidentsCount || 0
  const district = center.districtName || ''
  const assigned = center.totalMonitors || 0
  const radius =
    typeof center.radius === 'number' && Number.isFinite(center.radius)
      ? Math.round(center.radius)
      : 150
  const needsPin = Number(center.lat) === 0 && Number(center.lng) === 0

  return (
    <div className={`relative rounded-2xl border bg-[#0E111D] p-4 space-y-3.5 ${selected ? 'border-indigo-400/60 ring-1 ring-indigo-400/30' : 'border-[#22263C]'}`}>
      <div className="flex items-start gap-3">
        {onToggleSelect && (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(center)}
            aria-label={`Select ${center.name}`}
            className="mt-1 size-4 accent-indigo-500 cursor-pointer shrink-0"
          />
        )}
        <div className="size-12 shrink-0 rounded-xl bg-[#1E2B7B] border border-white/10 flex items-center justify-center text-lg font-semibold tabular-nums text-white">
          {String(index).padStart(2, '0')}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-base font-semibold text-white leading-snug line-clamp-2 min-w-0">
              {center.name}
            </h3>
            <div className="shrink-0 flex flex-col items-end gap-1">
              {needsPin && (
                <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap border-amber-500/35 bg-amber-500/10 text-amber-300">
                  <MapPin className="size-3" /> Needs pin
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
                  openIncidents > 0
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    openIncidents > 0 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
                {openIncidents > 0 ? 'Needs attention' : 'All clear'}
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {center.code ? (
              <>Centre code <span className="font-semibold text-slate-300 tabular-nums">{center.code}</span></>
            ) : (
              <span className="text-amber-400/85 font-medium">No centre code — click Edit to add</span>
            )}
            {district ? <> · {district}</> : ''}
          </p>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              center.verificationStatus === 'verified'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : center.verificationStatus === 'provisional'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                : 'border-slate-500/30 bg-slate-500/10 text-slate-300'
            }`}
          >
            {center.verificationStatus === 'verified'
              ? 'Verified'
              : center.verificationStatus === 'provisional'
              ? 'Provisional'
              : 'Unverified'}
          </span>
        </div>
      </div>

      {/* One line of facts — no inner tiles */}
      <p className="text-xs text-slate-400 border-t border-[#1E243A] pt-3">
        <span className="font-semibold text-white tabular-nums">{assigned}</span>{' '}
        {assigned === 1 ? 'officer' : 'officers'} assigned ·{' '}
        <span className="font-semibold text-white tabular-nums">{atCentreCount}</span> at the centre
        · <span className="font-semibold text-white tabular-nums">{radius}&nbsp;m</span> check-in
        area
      </p>

      {/* Actions */}
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={() => onFocus(center)}
          className="flex-1 h-12 flex items-center justify-center gap-2 rounded-2xl border border-[#22263C] bg-[#11131F] hover:bg-[#181D2E] hover:text-white text-slate-200 text-xs font-semibold transition cursor-pointer"
        >
          <MapPin className="size-4 shrink-0" />
          Show on map
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Centre actions"
          aria-expanded={menuOpen}
          className="size-12 shrink-0 flex items-center justify-center rounded-2xl border border-[#22263C] bg-[#11131F] hover:bg-[#181D2E] text-slate-400 hover:text-white transition cursor-pointer"
        >
          <MoreVertical className="size-5" />
        </button>
      </div>

      {menuOpen && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setMenuOpen(false)}
          />
          <div className="absolute right-3 bottom-16 z-40 w-48 overflow-hidden rounded-2xl border border-[#22263C] bg-[#121629] shadow-2xl py-1.5">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                onEdit(center)
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-white/5 hover:text-white transition cursor-pointer"
            >
              <Pencil className="size-4 shrink-0 text-slate-400" />
              Edit check-in area
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                onEdit(center)
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-amber-300 hover:bg-amber-500/10 transition cursor-pointer"
            >
              <MapPin className="size-4 shrink-0 text-amber-400" />
              Verify on Map
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                onDelete(center)
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
            >
              <Trash2 className="size-4 shrink-0" />
              Delete
            </button>
          </div>
        </>
      )}
    </div>
  )
}
