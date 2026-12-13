'use client'

import React from 'react'
import { FileText, GraduationCap } from 'lucide-react'

interface TodayCardProps {
  schoolName: string
  /** e.g. "Chosen by your leader" / "Chosen by you" / "Assigned by HQ Admin" */
  sourceLabel: string | null
  paperName?: string | null
  paperTimes?: string | null
  onChange?: () => void
}

/**
 * The single "Today" card: the school (named once on the whole screen),
 * who chose it, a Change link, then today's paper and its times.
 * Rendered only when there is a school and/or a paper.
 */
export function TodayCard({
  schoolName,
  sourceLabel,
  paperName,
  paperTimes,
  onChange,
}: TodayCardProps) {
  const hasPaper = Boolean(paperName)
  return (
    <section
      aria-label="Your school today"
      className="w-full rounded-2xl border border-[#22263C] bg-[#131823] p-4 font-sans"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#1E294B] text-sky-300">
          <GraduationCap className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-400">Your school today</p>
          <p className="mt-0.5 text-base font-semibold leading-snug text-white">{schoolName}</p>
          {sourceLabel && <p className="mt-0.5 text-sm text-slate-500">{sourceLabel}</p>}
        </div>
        {onChange && (
          <button
            type="button"
            onClick={onChange}
            className="min-h-11 shrink-0 px-2 text-base font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
          >
            Change
          </button>
        )}
      </div>

      {hasPaper && (
        <>
          <div className="my-3.5 border-t border-[#1E2438]" aria-hidden="true" />
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#1E294B] text-sky-300">
              <FileText className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-400">Paper</p>
              <p className="mt-0.5 text-base font-semibold leading-snug text-white">
                {paperName}
                {paperTimes ? (
                  <span className="font-medium text-slate-300"> · {paperTimes}</span>
                ) : null}
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
