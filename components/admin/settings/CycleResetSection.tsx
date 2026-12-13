'use client'

import React, { useState } from 'react'
import { Archive, Loader2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/admin/modals/ConfirmDialog'

type CycleType = 'BECE' | 'WASSCE' | 'NOVDEC' | 'OTHER'

/**
 * Exam Cycle Archive & General System Reset (Admin + Super Admin).
 * Archives the active cycle, wipes live groups/plans/deployments/shift
 * assignments, clears every officer's group — inspection history, audit
 * trail, accounts and centres are preserved.
 */
export function CycleResetSection({
  onFeedback,
  onReset,
}: {
  onFeedback?: (msg: string) => void
  onReset?: () => void
}) {
  const [nextCycleType, setNextCycleType] = useState<CycleType>('WASSCE')
  const [openNext, setOpenNext] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const runReset = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/cycle-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(openNext ? { nextCycleType } : {}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Cycle reset failed.')
      onFeedback?.(
        `Cycle archived${data.archivedOperation ? ` (${data.archivedOperation})` : ''} and live operations reset. History is preserved.`,
      )
      onReset?.()
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Cycle reset failed.')
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-6 lg:px-10 pb-28 lg:pb-10 -mt-4">
      <div className="space-y-3">
        <div className="text-xs font-sans font-semibold text-muted-foreground">EXAM CYCLE</div>
        <div className="rounded-2xl border border-rose-500/30 bg-[#140B10] p-4 sm:px-5 space-y-3">
          <div className="flex items-start gap-3">
            <Archive className="mt-0.5 size-5 shrink-0 text-rose-300" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white">Archive cycle &amp; reset for a new exam run</p>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                Closes the active exam cycle into the read-only archive and clears live groups,
                daily plans, deployments and shift assignments. Officer accounts, centres,
                inspection history and the audit trail are kept.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={openNext}
              onChange={(e) => setOpenNext(e.target.checked)}
              className="size-4 accent-[#3b57f0]"
            />
            Open the next cycle straight away
          </label>

          {openNext && (
            <label className="block max-w-xs">
              <span className="mb-1 block text-xs font-semibold text-slate-400">Next cycle type</span>
              <select
                value={nextCycleType}
                onChange={(e) => setNextCycleType(e.target.value as CycleType)}
                className="h-11 w-full rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 text-sm text-slate-100 focus:outline-hidden focus:border-indigo-400 cursor-pointer"
                aria-label="Next exam cycle type"
              >
                <option value="BECE">BECE</option>
                <option value="WASSCE">WASSCE</option>
                <option value="NOVDEC">NOVDEC (weekend papers allowed)</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-500/50 bg-rose-600/20 px-4 text-sm font-semibold text-rose-100 hover:bg-rose-600/30 disabled:opacity-50 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Archive className="size-4" aria-hidden="true" />
            )}
            Archive cycle &amp; reset…
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Archive this cycle and reset?"
        description="The active exam cycle will be archived, and live groups, daily plans, deployments and shift assignments will be cleared for the next run. Inspection history and the audit trail stay intact."
        confirmLabel="Archive & reset"
        cancelLabel="Cancel"
        tone="danger"
        busy={busy}
        onConfirm={() => void runReset()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  )
}
