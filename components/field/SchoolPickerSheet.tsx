'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Search, X } from 'lucide-react'
import { formatRegionLabel, regionKey } from '@/lib/region-name'
import { useDialogFocus } from '@/hooks/use-dialog-focus'

export interface PickerCenter {
  id: string
  name: string
  code?: string | null
  region?: string | null
  lat?: number | null
  lng?: number | null
  radius?: number | null
}

interface SchoolPickerSheetProps {
  open: boolean
  title: string
  subtitle?: string | null
  centers: PickerCenter[]
  /** Region the picker defaults to (the group's deployed region). */
  defaultRegion?: string | null
  busy?: boolean
  /** A roster selection writes immediately; require deliberate confirmation. */
  requireConfirmation?: boolean
  onClose: () => void
  onPick: (centerId: string) => void
}

/**
 * Searchable school picker as a mobile bottom sheet (group-leader control).
 * Defaults to the group's region; "Show all regions" widens the list.
 * Roster selection requires confirmation before saving; check-in selection is local until submit.
 */
export function SchoolPickerSheet({
  open,
  title,
  subtitle,
  centers,
  defaultRegion,
  busy = false,
  requireConfirmation = false,
  onClose,
  onPick,
}: SchoolPickerSheetProps) {
  const [query, setQuery] = useState('')
  const [showAllRegions, setShowAllRegions] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const dialogRef = useDialogFocus(open, () => { if (!busy) onClose() })
  const selected = centers.find((c) => c.id === selectedId)

  useEffect(() => {
    if (open) {
      setQuery('')
      setShowAllRegions(false)
      setSelectedId(null)
    }
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return centers.filter((c) => {
      const inRegion =
        showAllRegions ||
        !defaultRegion ||
        !c.region ||
        regionKey(c.region) === regionKey(defaultRegion)
      if (!inRegion) return false
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        (c.code || '').toLowerCase().includes(q)
      )
    })
  }, [centers, query, showAllRegions, defaultRegion])

  if (!open) return null

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] font-sans"
    >
      <button
        type="button"
        aria-label="Close school picker"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/70 cursor-default animate-in fade-in"
      />
      <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[85vh] w-full max-w-xl flex-col rounded-t-3xl border-t border-[#1E273E] bg-[#0B0E14] shadow-2xl animate-in slide-in-from-bottom duration-300">
        <div className="flex items-start justify-between gap-3 border-b border-[#1E2438] px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-white">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-2.5 px-4 py-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by school name or centre code"
              aria-label="Search schools"
              data-initial-focus
              className="h-11 w-full rounded-xl border border-[#2A3048] bg-[#0A0D17] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-400"
            />
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showAllRegions}
            onClick={() => setShowAllRegions((v) => !v)}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#1E2438] bg-[#0D1019] px-3 py-2.5 cursor-pointer"
          >
            <span className="text-left">
              <span className="block text-xs font-semibold text-slate-200">Show all regions</span>
              <span className="block text-[11px] text-slate-500">
                {showAllRegions
                  ? 'Every registered centre'
                  : defaultRegion
                    ? `Only ${formatRegionLabel(defaultRegion)} centres`
                    : 'Every registered centre'}
              </span>
            </span>
            <span
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                showAllRegions ? 'bg-emerald-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${
                  showAllRegions ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </span>
          </button>
        </div>

        <ul className="min-h-0 flex-1 divide-y divide-[#1E2438] overflow-y-auto px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          {filtered.length === 0 ? (
            <li className="px-3 py-8 text-center text-xs text-slate-500">
              No schools match. Try a different search
              {showAllRegions ? '' : ' or turn on "Show all regions"'}.
            </li>
          ) : (
            filtered.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => requireConfirmation ? setSelectedId(c.id) : onPick(c.id)}
                  aria-pressed={requireConfirmation ? selectedId === c.id : undefined}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-white/5 disabled:opacity-50 cursor-pointer"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-100">
                      {c.name}
                    </span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {[
                        c.code ? `Centre code ${c.code}` : null,
                        c.region ? formatRegionLabel(c.region) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'No centre code'}
                    </span>
                  </span>
                  {busy ? (
                    <Loader2 className="size-4 shrink-0 animate-spin text-slate-400" />
                  ) : (
                    <Check className={`size-4 shrink-0 ${selectedId === c.id ? 'text-emerald-400' : 'text-slate-600'}`} aria-hidden="true" />
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
        {requireConfirmation && (
          <div className="space-y-2 border-t border-[#1E2438] px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            <p className="text-xs text-slate-300" role="status">{selected ? `Selected: ${selected.name}` : 'Choose a school, then confirm to save your assignment.'}</p>
            <button type="button" disabled={!selected || busy} onClick={() => selected && onPick(selected.id)} className="min-h-12 w-full rounded-xl bg-indigo-600 px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Saving…' : 'Confirm school selection'}</button>
          </div>
        )}
      </div>
    </div>
  )
}
