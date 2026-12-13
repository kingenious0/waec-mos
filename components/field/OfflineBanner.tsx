'use client'

import React from 'react'
import { WifiOff, AlertCircle } from 'lucide-react'

interface OfflineBannerProps {
  isOffline: boolean
  queuedCount?: number
}

export function OfflineBanner({ isOffline, queuedCount = 0 }: OfflineBannerProps) {
  if (!isOffline) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 flex items-center justify-between gap-2 text-sm text-amber-200 select-none animate-in fade-in"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="size-4 text-amber-400 shrink-0" />
        <span className="font-medium">
          No signal. We saved it. We&apos;ll send it when you&apos;re back online.
        </span>
      </div>
      {queuedCount > 0 && (
        <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/20 px-2 py-0.5 text-sm font-medium text-amber-300 tabular-nums">
          {queuedCount} queued
        </span>
      )}
    </div>
  )
}
