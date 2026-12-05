'use client'

import React, { useCallback, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  Upload,
  FileJson,
  Play,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  SkipForward,
  RefreshCw,
} from 'lucide-react'
import { geocodeWithFallback, normalizeSchoolQuery, type GeocodeHit } from '@/lib/geocode'

type GeocodeStatus = 'pending' | 'locating' | 'auto-located' | 'needs-pin' | 'duplicate' | 'saved' | 'error' | 'sync'

export interface ImportRow {
  id: string
  name: string
  code: string | null
  district: string
  region: string
  verificationStatus: 'verified' | 'provisional' | 'unverified'
  lat: number | null
  lng: number | null
  status: GeocodeStatus
  existingCenterId: string | null
  message?: string
}

interface BulkImportModalProps {
  isOpen: boolean
  onClose: () => void
  onImported: () => void
  existingCenterNames: Set<string> // lowercased "name|district"
  existingCenterByNameRegion?: Map<string, { id: string; code: string | null }>
}

interface SchoolSuggestion {
  lat: number
  lng: number
  display: string
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function normKey(name: string, district: string) {
  return `${name.trim().toLowerCase()}|${district.trim().toLowerCase()}`
}

function parseImportPayload(raw: unknown): { name: string; code: string | null; district: string; region: string; verificationStatus: 'verified' | 'provisional' | 'unverified' }[] {
  const rows: { name: string; code: string | null; district: string; region: string; verificationStatus: 'verified' | 'provisional' | 'unverified' }[] = []

  const validStatus = (v: unknown): 'verified' | 'provisional' | 'unverified' => {
    if (typeof v === 'string' && ['verified', 'provisional', 'unverified'].includes(v.trim().toLowerCase())) {
      return v.trim().toLowerCase() as 'verified' | 'provisional' | 'unverified'
    }
    return 'unverified'
  }

  const push = (item: any, fallbackRegion?: string) => {
    if (!item || typeof item !== 'object') return
    const name = String(item.name ?? item.school ?? item.centerName ?? '').trim()
    const district = String(item.district ?? item.districtName ?? '').trim()
    const region = String(item.region ?? item.regionName ?? fallbackRegion ?? '').trim()
    const rawCode = item.code ?? item.centre_code ?? item.centerCode ?? item.centreCode
    const code = typeof rawCode === 'string' && rawCode.trim() ? rawCode.trim() : null
    const verificationStatus = validStatus(item.verification_status ?? item.verificationStatus)
    if (!name) return
    rows.push({ name, code, district, region, verificationStatus })
  }

  if (Array.isArray(raw)) {
    for (const item of raw) push(item)
    return rows
  }

  if (raw && typeof raw === 'object') {
    for (const [regionKey, value] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        for (const item of value) push(item, regionKey)
      } else if (value && typeof value === 'object') {
        // maybe { "Ashanti": { schools: [...] } }
        const maybeArr = (value as any).schools ?? (value as any).centers ?? (value as any).items
        if (Array.isArray(maybeArr)) for (const item of maybeArr) push(item, regionKey)
      }
    }
  }

  return rows
}

async function geocodeViaProxy(query: string): Promise<GeocodeHit[]> {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&limit=1`, {
    headers: { Accept: 'application/json' },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(data?.error || `Geocode ${res.status}`))
  const results = Array.isArray(data?.results) ? data.results : []
  return results
    .map((r: any) => ({
      lat: Number(r.lat),
      lng: Number(r.lng),
      display: String(r.display || ''),
      name: String(r.name || ''),
      address: r.address || {},
    }))
    .filter((r: GeocodeHit) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
}

function statusLabel(status: GeocodeStatus | 'sync') {
  switch (status) {
    case 'pending':
      return 'Pending'
    case 'locating':
      return 'Locating…'
    case 'auto-located':
      return 'Auto-Located'
    case 'needs-pin':
      return 'Needs Pin'
    case 'sync':
      return 'Sync Code'
    case 'duplicate':
      return 'Duplicate (skipped)'
    case 'saved':
      return 'Saved'
    case 'error':
      return 'Error'
  }
}

function statusClass(status: GeocodeStatus | 'sync') {
  switch (status) {
    case 'pending':
      return 'bg-slate-500/10 text-slate-300 border-slate-500/25'
    case 'locating':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/25'
    case 'auto-located':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
    case 'needs-pin':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/25'
    case 'sync':
      return 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25'
    case 'duplicate':
      return 'bg-slate-500/10 text-slate-400 border-slate-500/20'
    case 'saved':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
    case 'error':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/25'
  }
}

export function BulkImportModal({
  isOpen,
  onClose,
  onImported,
  existingCenterNames,
  existingCenterByNameRegion,
}: BulkImportModalProps) {
  const [rows, setRows] = useState<ImportRow[]>([])
  const [parseError, setParseError] = useState('')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [syncMode, setSyncMode] = useState(false)
  const stopRef = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const summary = useMemo(() => {
    const s = { pending: 0, located: 0, needsPin: 0, duplicate: 0, saved: 0, error: 0, sync: 0 }
    for (const r of rows) {
      if (r.status === 'pending' || r.status === 'locating') s.pending++
      else if (r.status === 'auto-located' || r.status === 'saved') s.located++
      else if (r.status === 'needs-pin') s.needsPin++
      else if (r.status === 'duplicate') s.duplicate++
      else if (r.status === 'sync') s.sync++
      else if (r.status === 'error') s.error++
    }
    return s
  }, [rows])

  const loadPayload = useCallback(
    (text: string) => {
      setParseError('')
      try {
        const raw = JSON.parse(text)
        const parsed = parseImportPayload(raw)
        if (parsed.length === 0) {
          setParseError('No schools found. Use a region-grouped object or a flat array with name, district, region.')
          setRows([])
          return
        }
        const seen = new Set<string>()
        const mapped: ImportRow[] = []
        for (const item of parsed) {
          const key = normKey(item.name, item.district)
          const isDupInFile = seen.has(key)
          seen.add(key)
          const isDupExisting = existingCenterNames.has(key)
          const existingMatch = existingCenterByNameRegion?.get(normKey(item.name, item.region))
          const isSyncCandidate = syncMode && existingMatch && !isDupInFile

          mapped.push({
            id: existingMatch?.id || `${key}-${mapped.length}`,
            name: item.name,
            code: item.code,
            district: item.district,
            region: item.region,
            verificationStatus: item.verificationStatus,
            lat: null,
            lng: null,
            status: isSyncCandidate ? 'sync' : isDupInFile || isDupExisting ? 'duplicate' : 'pending',
            message: isSyncCandidate
              ? 'Will replace code from JSON'
              : isDupExisting
              ? 'Already exists'
              : isDupInFile
              ? 'Duplicate in file'
              : undefined,
            existingCenterId: existingMatch?.id || null,
          })
        }
        setRows(mapped)
        setProgress({ done: 0, total: mapped.filter((r) => r.status === 'pending').length })
      } catch (err: any) {
        setParseError(err?.message || 'Could not read that JSON file.')
        setRows([])
      }
    },
    [existingCenterNames],
  )

  const handleFile = async (file: File | null) => {
    if (!file) return
    const text = await file.text()
    loadPayload(text)
  }

  const updateRow = (id: string, patch: Partial<ImportRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  const runImport = async () => {
    if (running) return
    stopRef.current = false
    setRunning(true)
    const queue = rows.filter(
      (r) => r.status === 'pending' || r.status === 'needs-pin' || r.status === 'error' || r.status === 'sync',
    )
    setProgress({ done: 0, total: queue.length })

    let done = 0
    for (const row of queue) {
      if (stopRef.current) break
      updateRow(row.id, { status: 'locating', message: undefined })

      let lat: number | null = null
      let lng: number | null = null
      let geoStatus: GeocodeStatus = 'needs-pin'
      let message: string | undefined

      try {
        const geo = await geocodeWithFallback(geocodeViaProxy, row.name, row.district, row.region)
        if (geo.hit) {
          lat = geo.hit.lat
          lng = geo.hit.lng
          geoStatus = geo.fallback === 'district' ? 'needs-pin' : 'auto-located'
          message = geo.warning || (geo.fallback === 'district' ? 'Centered on district — drag pin to exact location.' : undefined)
        } else {
          geoStatus = 'needs-pin'
          message = 'No geocode result — needs map pin'
        }
      } catch (err: any) {
        geoStatus = 'needs-pin'
        message = 'Geocode failed — needs map pin'
      }

      // Save to database. Failed geocodes are saved with 0,0 so they can be
      // found by the "Needs Pin Verification" filter and fixed on the map.
      const saveLat = lat ?? 0
      const saveLng = lng ?? 0
      const isSync = Boolean(row.existingCenterId)
      try {
        const res = await fetch('/api/centers', {
          method: isSync ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(isSync ? { id: row.existingCenterId } : {}),
            name: row.name,
            code: row.code || null,
            lat: saveLat,
            lng: saveLng,
            radius: 150,
            districtName: row.district,
            regionName: row.region,
            verificationStatus: row.verificationStatus,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          const errMsg = String(data?.error || 'Could not save')
          if (res.status === 409 || /already exists/i.test(errMsg)) {
            updateRow(row.id, { status: 'duplicate', lat, lng, message: 'Already exists' })
          } else {
            updateRow(row.id, { status: 'error', lat, lng, message: errMsg })
          }
        } else {
          updateRow(row.id, {
            status: geoStatus === 'auto-located' ? 'saved' : 'needs-pin',
            lat: saveLat,
            lng: saveLng,
            message: geoStatus === 'needs-pin' ? message : 'Saved',
          })
        }
      } catch (err: any) {
        updateRow(row.id, { status: 'error', lat, lng, message: err?.message || 'Save failed' })
      }

      done += 1
      setProgress({ done, total: queue.length })
      if (done < queue.length) await sleep(1100) // ~1 req/sec Nominatim
    }

    setRunning(false)
    onImported()
  }

  if (!isOpen) return null

  const content = (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-5xl max-h-[92vh] overflow-hidden rounded-2xl border border-[#22263C] bg-[#111422] shadow-2xl flex flex-col">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#22263C]">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <FileJson className="size-4.5 text-[#F6D300]" />
              Import schools from JSON
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Upload a region-grouped JSON file. We&apos;ll locate each school, create missing districts, and save it as an exam centre.
            </p>
          </div>
          <button
            type="button"
            onClick={() => { if (!running) onClose() }}
            className="size-9 rounded-xl border border-[#22263C] bg-[#161B2E] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={running}
              className="inline-flex items-center gap-2 rounded-xl border border-[#22263C] bg-[#161B2E] hover:bg-[#1C2340] px-4 py-2.5 text-xs font-semibold text-slate-200 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="size-4" />
              Choose JSON file
            </button>
            <button
              type="button"
              onClick={runImport}
              disabled={
                running ||
                rows.every(
                  (r) =>
                    !['pending', 'needs-pin', 'error', 'sync'].includes(r.status),
                )
              }
              className="inline-flex items-center gap-2 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              {running ? `Locating ${progress.done}/${progress.total}…` : 'Start Auto-Locate & Upload'}
            </button>

            {/* Sync / Replace Codes toggle */}
            <button
              type="button"
              onClick={() => setSyncMode((v) => !v)}
              disabled={running}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                syncMode
                  ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                  : 'border-[#22263C] bg-[#161B2E] text-slate-300 hover:text-white'
              }`}
              title="When on, re-importing matches centres by name + region and replaces their Index Code from the JSON (overwrites IMP-… codes)."
            >
              <RefreshCw className="size-4" />
              <span>{syncMode ? 'Sync On' : 'Sync Off'}</span>
            </button>
            {running && (
              <button
                type="button"
                onClick={() => { stopRef.current = true }}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-300 cursor-pointer"
              >
                Stop
              </button>
            )}
          </div>

          {parseError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" /> {parseError}
            </div>
          )}

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full border border-[#22263C] bg-[#161B2E] px-2.5 py-1 text-slate-300">{rows.length} rows</span>
                <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">{summary.located} located/saved</span>
                <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-amber-300">{summary.needsPin} needs pin</span>
                <span className="rounded-full border border-slate-500/25 bg-slate-500/10 px-2.5 py-1 text-slate-300">{summary.duplicate} duplicates</span>
                {summary.error > 0 && <span className="rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-rose-300">{summary.error} errors</span>}
              </div>

              <div className="overflow-auto rounded-xl border border-[#22263C]">
                <table className="w-full min-w-[760px] text-xs">
                  <thead className="bg-[#0D1020] text-slate-400">
                    <tr>
                      <th className="text-left font-semibold px-3 py-2.5">School name</th>
                      <th className="text-left font-semibold px-3 py-2.5">Code</th>
                      <th className="text-left font-semibold px-3 py-2.5">District</th>
                      <th className="text-left font-semibold px-3 py-2.5">Region</th>
                      <th className="text-left font-semibold px-3 py-2.5">Geocode status</th>
                      <th className="text-left font-semibold px-3 py-2.5">Coordinates</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-t border-[#1C2237] align-top">
                        <td className="px-3 py-2.5 text-slate-200 font-medium">{r.name}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {r.code ? r.code : <span className="text-amber-400/80 text-[11px]">No code</span>}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{r.district || <span className="text-slate-500">—</span>}</td>
                        <td className="px-3 py-2.5 text-slate-300">{r.region || <span className="text-slate-500">—</span>}</td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 font-semibold ${statusClass(r.status)}`}>
                            {r.status === 'locating' && <Loader2 className="size-3 animate-spin" />}
                            {r.status === 'saved' || r.status === 'auto-located' ? <CheckCircle2 className="size-3" /> : null}
                            {r.status === 'needs-pin' ? <MapPin className="size-3" /> : null}
                            {r.status === 'duplicate' ? <SkipForward className="size-3" /> : null}
                            {r.status === 'error' ? <AlertTriangle className="size-3" /> : null}
                            {statusLabel(r.status)}
                          </span>
                          {r.message && <div className="text-[11px] text-slate-500 mt-1 max-w-[240px]">{r.message}</div>}
                        </td>
                        <td className="px-3 py-2.5 text-slate-400 tabular-nums">
                          {r.lat != null && r.lng != null && !(r.lat === 0 && r.lng === 0)
                            ? `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`
                            : <span className="text-slate-500">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {rows.length === 0 && !parseError && (
            <div className="rounded-xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-8 text-center text-sm text-slate-400">
              Choose a JSON file to preview schools before importing. No hardcoded schools — everything comes from your file.
            </div>
          )}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(content, document.body) : null
}
