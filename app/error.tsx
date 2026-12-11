'use client'

import React, { useEffect } from 'react'
import { logTelemetry } from '@/lib/telemetry'

/**
 * Route-segment error boundary: reports the crash to silent telemetry, then
 * offers a plain-language recovery instead of a blank screen.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    logTelemetry({
      eventType: 'client_error',
      route: typeof window !== 'undefined' ? window.location.pathname : null,
      message: error?.message || 'Render error',
      stackTrace: error?.stack || null,
      metadata: { digest: error?.digest || null, source: 'app/error.tsx' },
    })
  }, [error])

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md rounded-2xl border border-[#22263C] bg-[#11131F] p-6 text-center space-y-3">
        <h2 className="text-base font-semibold text-white">Something went wrong</h2>
        <p className="text-xs leading-relaxed text-slate-400">
          This screen hit an error. Your work so far is safe — try loading it again.
        </p>
        <button
          type="button"
          onClick={reset}
          className="min-h-11 rounded-xl bg-[#3b57f0] px-5 text-xs font-semibold text-white hover:bg-[#4b65ff] cursor-pointer"
        >
          Try again
        </button>
      </div>
    </div>
  )
}
