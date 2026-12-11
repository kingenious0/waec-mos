'use client'

import React, { useEffect } from 'react'

/**
 * Last-resort boundary (root layout itself failed). Best-effort telemetry via
 * sendBeacon — the page chrome is replaced here, so keep it fully self-contained.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    try {
      const body = JSON.stringify({
        eventType: 'client_error',
        route: typeof window !== 'undefined' ? window.location.pathname : null,
        message: error?.message || 'Global render error',
        stackTrace: (error?.stack || '').slice(0, 8000) || null,
        metadata: { digest: error?.digest || null, source: 'app/global-error.tsx' },
      })
      if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        navigator.sendBeacon('/api/telemetry', new Blob([body], { type: 'application/json' }))
      }
    } catch {
      // Nothing else can be done from a dead layout.
    }
  }, [error])

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#090A0F',
          color: '#E2E8F0',
          fontFamily: 'system-ui, sans-serif',
          padding: 24,
        }}
      >
        <div style={{ textAlign: 'center', maxWidth: 420 }}>
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>Something went wrong</h2>
          <p style={{ fontSize: 13, color: '#94A3B8', lineHeight: 1.6 }}>
            The app hit an error. Please try loading it again.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              minHeight: 44,
              padding: '0 20px',
              borderRadius: 12,
              border: 'none',
              background: '#3b57f0',
              color: '#fff',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  )
}
