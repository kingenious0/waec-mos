'use client'

import { visitVerificationLabel } from '@/lib/field/visit-verification'
import React, { useCallback, useEffect, useState } from 'react'
import { Camera, History, Loader2 } from 'lucide-react'

interface VisitRow {
  id: string
  schoolName: string
  schoolCode: string | null
  matchedExamPaper: string | null
  geofenceStatus: string
  distanceM: number | null
  hasPhoto: boolean
  photoId: string | null
  visitedAt: string | null
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Accra',
  })
}

/**
 * Read-only record of every school this officer has inspected in the
 * current cycle stretch of records (newest first). No edit or delete.
 */
export function MyHistory() {
  const [visits, setVisits] = useState<VisitRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/field/inspections?limit=100', { credentials: 'include' })
      if (!res.ok) throw new Error('load failed')
      const data = await res.json().catch(() => ({}))
      setVisits(Array.isArray(data.visits) ? data.visits : [])
      setError(null)
    } catch {
      setError('Could not load your history right now.')
      setVisits([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section
      aria-label="My history"
      className="w-full rounded-2xl border border-[#22263C] bg-[#11131F] p-4 font-sans"
    >
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
        <History className="size-4 text-indigo-400" aria-hidden="true" />
        My history
      </h3>

      {visits === null ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading your visits…
        </p>
      ) : error ? (
        <p className="mt-3 text-sm text-rose-300">{error}</p>
      ) : visits.length === 0 ? (
        <p className="mt-3 text-sm leading-relaxed text-slate-400">
          No visits recorded yet. Schools you check in at will appear here.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-[#1E2438]">
          {visits.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-3">
              {v.photoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/field/inspections/photo?id=${encodeURIComponent(v.photoId)}`}
                  alt=""
                  className="size-11 shrink-0 rounded-xl border border-[#2A3048] object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[#2A3048] bg-[#0A0D17] text-slate-500">
                  <Camera className="size-4" aria-hidden="true" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-100">
                  {v.schoolName}
                </span>
                <span className="block truncate text-sm text-slate-500">
                  {[v.matchedExamPaper || 'No paper scheduled', formatWhen(v.visitedAt)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold ${
                  v.geofenceStatus === 'INSIDE'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                {visitVerificationLabel(v.geofenceStatus)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
