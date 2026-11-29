'use client'

import React, { useEffect, useRef } from 'react'
import { AlertTriangle, Check, Loader2, School } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { canSaveRow, type SchoolRowDraft } from '@/lib/field/school-assignment-ui'

interface CenterOption {
  id: string
  name: string
}

interface OfficerSchoolRowProps {
  rowKey: string
  officerName: string
  centers: CenterOption[]
  savedName: string | null
  row: SchoolRowDraft
  onChange: (centerId: string) => void
  onEdit: () => void
  onSave: () => void
  onRemove: () => void
  onTryAgain: () => void
}

/**
 * One officer's school, in one of five honest states: idle, dirty, saving,
 * saved or error. Saved rows are read-only until "Change" is chosen.
 */
export function OfficerSchoolRow({
  rowKey,
  officerName,
  centers,
  savedName,
  row,
  onChange,
  onEdit,
  onSave,
  onRemove,
  onTryAgain,
}: OfficerSchoolRowProps) {
  const saving = row.state === 'saving'
  const dirty = canSaveRow(row)
  const savingRef = useRef(false)

  useEffect(() => {
    savingRef.current = saving
  }, [saving])

  const handleSave = () => {
    // The ref blocks a double-click before React has re-rendered the disabled
    // button; the state check blocks it after the re-render.
    if (saving || savingRef.current || !dirty) return
    savingRef.current = true
    onSave()
  }

  return (
    <li className="rounded-xl border border-[#1E2438] bg-[#0D1019] p-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-300 truncate">{officerName}</p>
        {row.state === 'saved' && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-status-ok">
            <Check className="size-4" aria-hidden="true" />
            Saved
          </span>
        )}
        {row.state === 'dirty' && (
          <span className="shrink-0 text-xs font-semibold text-[#3b57f0]">Unsaved change</span>
        )}
        {row.state === 'error' && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-status-sos">
            <AlertTriangle className="size-4" aria-hidden="true" />
            Not saved
          </span>
        )}
      </div>

      {row.state === 'saved' ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-slate-200" title={savedName || ''}>
            {savedName || 'School on file'}
          </span>
          <Button
            type="button"
            variant="link"
            className="min-h-11 px-2 text-xs text-[#3b57f0]"
            onClick={onEdit}
            aria-label={`Change school for ${officerName}`}
          >
            Change
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 rounded-xl text-xs border-[#2A3048] bg-white/5 text-slate-300 hover:bg-white/10"
            onClick={onRemove}
            aria-label={`Remove school for ${officerName}`}
          >
            Remove school
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              data-school-select={rowKey}
              value={row.chosenId}
              disabled={saving}
              onChange={(e) => onChange(e.target.value)}
              aria-label={`School for ${officerName}`}
              className="w-full h-11 rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 text-sm text-slate-100 focus:outline-hidden focus:border-indigo-400 disabled:opacity-50"
            >
              <option value="">Choose this officer’s school</option>
              {centers.map((centre) => (
                <option key={centre.id} value={centre.id}>
                  {centre.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              data-school-save={rowKey}
              disabled={!dirty || saving}
              onClick={handleSave}
              aria-label={`Save school for ${officerName}`}
              className="min-h-11 rounded-xl bg-[#3b57f0] px-3.5 text-xs font-semibold text-white hover:bg-[#4b65ff]"
            >
              {saving ? (
                <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <School className="size-4" aria-hidden="true" />
              )}
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
          {row.state === 'error' && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-slate-300" role="status">
                Couldn&apos;t save. Check your connection.
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={onTryAgain}
                className="min-h-11 rounded-xl border-[#2A3048] bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10"
              >
                Try again
              </Button>
            </div>
          )}
        </>
      )}
    </li>
  )
}
