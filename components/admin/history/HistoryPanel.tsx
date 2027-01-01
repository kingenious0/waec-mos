'use client'

import { visitVerificationLabel } from '@/lib/field/visit-verification'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, FileJson, FileText, History, Loader2 } from 'lucide-react'
import { formatRegionLabel } from '@/lib/region-name'

interface Visit {
  id: string
  officerId: string
  officerName: string
  groupName: string | null
  leaderName: string | null
  region: string | null
  district: string | null
  centerId: string
  schoolName: string
  schoolCode: string | null
  matchedExamPaper: string | null
  sessionSlot: string | null
  gpsAccuracyM?: number | null
  distanceM: number | null
  geofenceStatus: string
  photoId: string | null
  hasPhoto: boolean
  visitedAt: string | null
}

interface Meta {
  operations: Array<{ id: string; name: string; cycleType: string; status: string }>
  regions: Array<{ id: string; name: string }>
  districts: Array<{ id: string; name: string; regionId: string }>
  groups: Array<{ id: string; name: string; regionId: string }>
  officers: Array<{ id: string; name: string }>
}

interface MovementRow {
  id: string
  actorName: string
  action: string
  details: Record<string, unknown>
  createdAt: string | null
}

const MOVEMENT_ACTIONS = [
  'GROUP_TRANSFERRED',
  'OFFICER_SWAPPED',
  'FIELD_GROUP_MEMBER_ADDED',
  'FIELD_GROUP_MEMBER_REMOVED',
  'FIELD_GROUP_LEADER_SET',
  'FIELD_GROUP_CREATED',
  'CYCLE_RESET',
]

const inputClass =
  'h-11 rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 text-sm text-slate-100 focus:outline-hidden focus:border-indigo-400'

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Accra',
  })
}

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * History & Audit Trail — immutable inspection archive (filter + export)
 * plus the group/officer movement log. Past records keep their snapshots
 * even after transfers, swaps or cycle resets.
 */
export function HistoryPanel() {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [visits, setVisits] = useState<Visit[]>([])
  const [movements, setMovements] = useState<MovementRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [operationId, setOperationId] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [region, setRegion] = useState('')
  const [district, setDistrict] = useState('')
  const [groupId, setGroupId] = useState('')
  const [officerId, setOfficerId] = useState('')
  const [reviewOnly, setReviewOnly] = useState(false)

  // Region filter works on visit snapshot names; resolve selected id → name.
  const regionNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of meta?.regions || []) map.set(r.id, r.name)
    return map
  }, [meta])
  const effectiveRegionName = region ? regionNameById.get(region) || '' : ''

  const query = useMemo(() => {
    const params = new URLSearchParams()
    if (operationId) params.set('operationId', operationId)
    if (dateFrom) params.set('dateFrom', dateFrom)
    if (dateTo) params.set('dateTo', dateTo)
    if (effectiveRegionName) params.set('region', effectiveRegionName)
    if (district) params.set('district', district)
    if (groupId) params.set('groupId', groupId)
    if (officerId) params.set('officerId', officerId)
    if (reviewOnly) params.set('reviewOnly', '1')
    return params.toString()
  }, [operationId, dateFrom, dateTo, effectiveRegionName, district, groupId, officerId, reviewOnly])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [metaRes, visitsRes, incidentsRes] = await Promise.all([
        fetch('/api/field/inspections?meta=1', { cache: 'no-store' }),
        fetch(`/api/field/inspections?${query}`, { cache: 'no-store' }),
        fetch('/api/incidents', { cache: 'no-store' }),
      ])
      if (metaRes.ok) setMeta((await metaRes.json().catch(() => null)) as Meta | null)
      if (visitsRes.ok) {
        const data = await visitsRes.json().catch(() => ({}))
        setVisits(Array.isArray(data.visits) ? data.visits : [])
      } else {
        setError('Could not load inspection history.')
      }
      if (incidentsRes.ok) {
        const data = await incidentsRes.json().catch(() => ({}))
        const logs = (Array.isArray(data.auditLogs) ? data.auditLogs : []) as MovementRow[]
        setMovements(logs.filter((l) => MOVEMENT_ACTIONS.includes(l.action)))
      }
    } catch {
      setError('Could not load history.')
    } finally {
      setLoading(false)
    }
  }, [query])

  useEffect(() => {
    void load()
  }, [load])

  const exportAs = async (format: 'csv' | 'json') => {
    try {
      const res = await fetch(`/api/field/inspections?format=${format}&${query}`, {
        cache: 'no-store',
      })
      if (!res.ok) throw new Error('export failed')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = format === 'csv' ? 'inspection-history.csv' : 'inspection-history.json'
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setError('Export failed. Please try again.')
    }
  }

  const exportPdf = async () => {
    try {
      const [jspdfModule, autoTableModule] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ])
      const jsPDF = jspdfModule.default
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(14)
      doc.setTextColor(59, 87, 240)
      doc.text('WAEC M.O.S — Inspection History', 40, 36)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.setTextColor(90, 90, 90)
      doc.text(
        `Exported ${new Date().toLocaleString('en-GB')} GMT · ${visits.length} visit(s)`,
        40,
        54,
      )
      const autoTable = (autoTableModule as { default?: unknown }).default || autoTableModule
      ;(autoTable as (d: unknown, o: unknown) => void)(doc, {
        startY: 66,
        head: [['Date', 'Officer', 'Group', 'Leader', 'Region', 'District', 'School', 'Paper', 'Geofence']],
        body: visits.map((v) => [
          formatWhen(v.visitedAt),
          v.officerName,
          v.groupName || '—',
          v.leaderName || '—',
          v.region || '—',
          v.district || '—',
          v.schoolName,
          v.matchedExamPaper || 'No paper scheduled',
          v.geofenceStatus,
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [30, 43, 123] },
      })
      const pages = doc.internal.pages?.length || 1
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i)
        doc.setFontSize(9)
        doc.setTextColor(120, 120, 120)
        doc.text(`Page ${i} of ${pages}`, 40, 570)
      }
      doc.save('inspection-history.pdf')
    } catch {
      setError('PDF export failed. Please try again.')
    }
  }

  const districtsForRegion = useMemo(() => {
    if (!meta) return []
    return region ? meta.districts.filter((d) => d.regionId === region) : meta.districts
  }, [meta, region])

  return (
    <div className="flex-1 overflow-y-auto bg-[#090A0F] p-4 lg:p-6 font-sans">
      <div className="mx-auto w-full max-w-7xl space-y-5 pb-24 lg:pb-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <History className="size-5 text-indigo-400" aria-hidden="true" />
              History &amp; Audit Trail
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
              Every recorded visit with its original names and places — transfers and new cycles
              never rewrite past records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void exportAs('csv')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#2A3048] bg-white/5 px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <Download className="size-4" /> CSV
            </button>
            <button
              type="button"
              onClick={() => void exportAs('json')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#2A3048] bg-white/5 px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <FileJson className="size-4" /> JSON
            </button>
            <button
              type="button"
              onClick={() => void exportPdf()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#3b57f0] px-3.5 text-xs font-semibold text-white hover:bg-[#4b65ff] cursor-pointer"
            >
              <FileText className="size-4" /> PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-7">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Exam cycle</span>
            <select value={operationId} onChange={(e) => setOperationId(e.target.value)} className={`${inputClass} w-full`} aria-label="Filter by exam cycle">
              <option value="">All cycles</option>
              {(meta?.operations || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.cycleType})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">From</span>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={`${inputClass} w-full`} aria-label="From date" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">To</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={`${inputClass} w-full`} aria-label="To date" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Region</span>
            <select
              value={region}
              onChange={(e) => {
                setRegion(e.target.value)
                setDistrict('')
              }}
              className={`${inputClass} w-full`}
              aria-label="Filter by region"
            >
              <option value="">All regions</option>
              {(meta?.regions || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRegionLabel(r.name)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">District</span>
            <select value={district} onChange={(e) => setDistrict(e.target.value)} className={`${inputClass} w-full`} aria-label="Filter by district">
              <option value="">All districts</option>
              {districtsForRegion.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Group</span>
            <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={`${inputClass} w-full`} aria-label="Filter by group">
              <option value="">All groups</option>
              {(meta?.groups || []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Officer</span>
            <select value={officerId} onChange={(e) => setOfficerId(e.target.value)} className={`${inputClass} w-full`} aria-label="Filter by officer">
              <option value="">All officers</option>
              {(meta?.officers || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-amber-200">
          <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
          Show only visits requiring command review
        </label>
        {effectiveRegionName && (
          <p className="text-xs text-slate-500">
            Filtering visits in {formatRegionLabel(effectiveRegionName)}.
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-sm text-rose-200">
            {error}
          </p>
        )}

        <section className="overflow-hidden rounded-2xl border border-[#22263C] bg-[#11131F]">
          <div className="flex items-center justify-between px-4 py-3">
            <h3 className="text-sm font-semibold text-white">
              Inspection archive ({visits.length})
            </h3>
            {loading && <Loader2 className="size-4 animate-spin text-slate-400" aria-hidden="true" />}
          </div>
          {loading && visits.length === 0 ? (
            <p className="px-4 pb-6 text-sm text-slate-500">Loading visits…</p>
          ) : visits.length === 0 ? (
            <p className="px-4 pb-6 text-sm text-slate-500">
              No visits match these filters yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-t border-[#1E2438] text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-2.5 font-semibold">Photo</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Officer</th>
                    <th className="px-4 py-2.5 font-semibold">Group · Leader</th>
                    <th className="px-4 py-2.5 font-semibold">Region · District</th>
                    <th className="px-4 py-2.5 font-semibold">School</th>
                    <th className="px-4 py-2.5 font-semibold">Paper</th>
                    <th className="px-4 py-2.5 font-semibold">Geofence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2438]">
                  {visits.map((v) => (
                    <tr key={v.id} className="text-slate-300 hover:bg-white/[0.03]">
                      <td className="px-4 py-2.5">
                        {v.photoId ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`/api/field/inspections/photo?id=${encodeURIComponent(v.photoId)}`}
                            alt=""
                            className="size-10 rounded-lg border border-[#2A3048] object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="text-xs text-slate-600">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{formatWhen(v.visitedAt)}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-100">{v.officerName}</td>
                      <td className="px-4 py-2.5">
                        {v.groupName || '—'}
                        {v.leaderName ? (
                          <span className="block text-xs text-slate-500">Leader: {v.leaderName}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        {v.region || '—'}
                        {v.district ? (
                          <span className="block text-xs text-slate-500">{v.district}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-100">
                        {v.schoolName}
                        {v.schoolCode ? (
                          <span className="block text-xs tabular-nums text-slate-500">{v.schoolCode}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        {v.matchedExamPaper || (
                          <span className="text-slate-500">No paper scheduled</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${
                            v.geofenceStatus === 'INSIDE'
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {visitVerificationLabel(v.geofenceStatus)}
                          {v.distanceM !== null ? ` · ${v.distanceM} m` : ''}
                        </span>
                        {v.gpsAccuracyM != null && <span className="block text-xs text-slate-400">GPS ±{v.gpsAccuracyM} m</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4">
          <h3 className="text-sm font-semibold text-white">Group &amp; officer movement log</h3>
          {movements.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No transfers, swaps or leadership changes recorded yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-[#1E2438]">
              {movements.map((m) => (
                <li key={m.id} className="flex items-start gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-200">
                      {String(m.details?.message || movementLabel(m.action))}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {m.action.replace(/_/g, ' ')} · by {m.actorName} · {formatWhen(m.createdAt)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function movementLabel(action: string): string {
  switch (action) {
    case 'GROUP_TRANSFERRED':
      return 'Group transferred to another region'
    case 'OFFICER_SWAPPED':
      return 'Officer moved between groups'
    case 'FIELD_GROUP_LEADER_SET':
      return 'Group leader changed'
    case 'FIELD_GROUP_MEMBER_ADDED':
      return 'Officer added to a group'
    case 'FIELD_GROUP_MEMBER_REMOVED':
      return 'Officer removed from a group'
    case 'FIELD_GROUP_CREATED':
      return 'Group created'
    case 'CYCLE_RESET':
      return 'Exam cycle archived and reset'
    default:
      return action.replace(/_/g, ' ')
  }
}
