'use client'

import React from 'react'
import { ClipboardList } from 'lucide-react'

interface ReportButtonProps {
  onOpenReport: () => void
  /**
   * Height class. Defaults to the desktop dock size; the mobile dock passes a
   * taller value so it lines up with the primary action. Passed explicitly
   * (not appended) because two conflicting Tailwind height utilities are
   * resolved by stylesheet order, not class order.
   */
  heightClass?: string
  /**
   * V1 lock: malpractice/daily-report modules ship in V2. When the
   * corresponding feature flags are off, the button renders greyed with a
   * V2 badge and cannot be clicked; pushing the flags live unlocks it.
   */
  locked?: boolean
}

export function ReportButton({
  onOpenReport,
  heightClass = 'h-[52px]',
  locked = false,
}: ReportButtonProps) {
  if (locked) {
    return (
      <button
        type="button"
        disabled
        aria-disabled="true"
        aria-label="Report coming in Version 2"
        title="Reporting arrives in Version 2"
        className={`flex-1 ${heightClass} rounded-xl border border-[#1E273F] bg-[#101422] text-slate-200 font-semibold text-xs sm:text-sm px-4 flex items-center justify-center gap-2 select-none shadow-sm opacity-40 cursor-not-allowed pointer-events-none`}
      >
        <ClipboardList className="size-4 text-slate-300" />
        <span>Report</span>
        <span className="rounded-full border border-slate-500/40 bg-slate-500/15 px-1.5 py-px text-[10px] font-bold text-slate-400">
          V2
        </span>
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onOpenReport}
      aria-label="Report an incident or irregularity"
      className={`flex-1 ${heightClass} rounded-xl border border-[#1E273F] bg-[#101422] hover:bg-[#171E32] text-slate-200 font-semibold text-xs sm:text-sm px-4 flex items-center justify-center gap-2 transition cursor-pointer select-none shadow-sm active:scale-[0.99]`}
    >
      <ClipboardList className="size-4 text-slate-300" />
      <span>Report</span>
    </button>
  )
}
