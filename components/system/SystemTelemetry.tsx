'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import {
  detectTelemetryOwnerSkip,
  logTelemetry,
  setTelemetryOwnerSkip,
} from '@/lib/telemetry'

/**
 * Global silent telemetry wiring:
 *  - page_view on every route change
 *  - window.onerror + unhandledrejection -> client_error with stack
 *  - failed same-origin /api calls -> api_error (fetch wrapper, passthrough)
 * Owner sessions are detected once via /api/auth/me and skipped entirely.
 */
export function SystemTelemetry() {
  const pathname = usePathname() || ''
  const firstRouteRef = useRef(true)
  const ownerRef = useRef<boolean | null>(null)

  // Owner detection (once) — developer testing never pollutes WAEC metrics.
  useEffect(() => {
    let cancelled = false
    void detectTelemetryOwnerSkip().then((isOwner) => {
      if (cancelled) return
      ownerRef.current = isOwner
      setTelemetryOwnerSkip(isOwner)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Page views (including the first landing route).
  useEffect(() => {
    const run = () => {
      if (ownerRef.current) return
      logTelemetry({ eventType: 'page_view', route: pathname })
    }
    void detectTelemetryOwnerSkip().then((isOwner) => {
      ownerRef.current = isOwner
      if (!isOwner) run()
    })
    firstRouteRef.current = false
  }, [pathname])

  // Global error capture.
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      if (ownerRef.current) return
      logTelemetry({
        eventType: 'client_error',
        route: window.location.pathname,
        message: event.message || 'Unhandled client error',
        stackTrace: event.error?.stack || null,
        metadata: { source: event.filename || null, line: event.lineno || null },
      })
    }
    const onRejection = (event: PromiseRejectionEvent) => {
      if (ownerRef.current) return
      const reason = event.reason as { message?: string; stack?: string } | string | undefined
      logTelemetry({
        eventType: 'client_error',
        route: window.location.pathname,
        message:
          typeof reason === 'string'
            ? reason
            : reason?.message || 'Unhandled promise rejection',
        stackTrace: typeof reason === 'object' ? (reason?.stack ?? null) : null,
        metadata: { source: 'unhandledrejection' },
      })
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  // Failed API calls (passthrough wrapper — responses returned untouched).
  useEffect(() => {
    const original = window.fetch
    const wrapped: typeof window.fetch = async (...args) => {
      const res = await original(...args)
      try {
        if (ownerRef.current) return res
        const url = typeof args[0] === 'string' ? args[0] : (args[0] as Request)?.url || ''
        const isApi = url.includes('/api/')
        // Telemetry intake, the anonymous /me probe, and the console's OWN
        // APIs are expected to answer 401/204 in normal use (e.g. after the
        // 30-minute idle session expiry) — logging them only spams the feed.
        const isTelemetry =
          url.includes('/api/telemetry') ||
          url.includes('/api/auth/me') ||
          url.includes('/api/sys-console/') ||
          url.includes('/api/feature-flags')
        if (isApi && !isTelemetry && !res.ok) {
          let path = url
          try {
            path = new URL(url, window.location.origin).pathname
          } catch {
            // keep raw url
          }
          logTelemetry({
            eventType: 'api_error',
            route: window.location.pathname,
            message: `${res.status} ${res.statusText || ''} ${path}`.trim(),
            metadata: {
              status: res.status,
              url: path.slice(0, 300),
              method: (args[1]?.method as string) || (args[0] instanceof Request ? args[0].method : 'GET'),
            },
          })
        }
      } catch {
        // never let telemetry break a request
      }
      return res
    }
    window.fetch = wrapped
    return () => {
      if (window.fetch === wrapped) window.fetch = original
    }
  }, [])

  return null
}
