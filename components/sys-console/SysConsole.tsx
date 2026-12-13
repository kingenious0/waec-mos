'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Flag,
  Gauge,
  Loader2,
  Lock,
  MonitorSmartphone,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { BulkImportModal } from '@/components/admin/modals/BulkImportModal'
import {
  exportCentresJSON,
  exportCentresPDF,
  exportCentresTXT,
} from '@/lib/centre-export'
import type { ExamCenter } from '@/components/admin/FleetMap'
import { ConfirmDialog } from '@/components/admin/modals/ConfirmDialog'
import {
  FLAG_CATEGORY_LABELS,
  hasUnpublishedDrafts,
  type FeatureFlag,
  type FlagCategory,
} from '@/lib/feature-flags'
import { cn } from '@/lib/utils'

interface OwnerInfo {
  id: string
  name: string
  role: string
  regionName: string | null
}

interface TelemetryRow {
  id: string
  eventType: string
  route: string | null
  message: string | null
  stackTrace: string | null
  metadata: Record<string, unknown>
  userId: string | null
  userRole: string | null
  createdAt: string | null
}

interface Stats {
  pageLoads24h: number
  pageLoads7d: number
  activeUsers15m: number
  activeAdmins15m: number
  activeOfficers15m: number
  errors24h: number
  archivedCount: number
  checkinRate: number | null
  checkinDue: number
  checkinArrived: number
  traffic: Array<{ route: string; views: number }>
}

type View = 'console' | 'mirror-admin' | 'mirror-officer'
type Tab = 'telemetry' | 'features' | 'guard'

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'api', label: 'API Errors' },
  { key: 'client', label: 'Client Crashes' },
  { key: 'gps_auth', label: 'GPS/Auth Failures' },
  { key: 'actions', label: 'Actions' },
] as const

const CATEGORY_ORDER: FlagCategory[] = [
  'admin_modules',
  'officer_modules',
  'security_gps',
  'system_wide',
]

/** Console session idle-expired (401) — stop polling dead APIs, go sign in. */
function redirectToLoginIfUnauthorized(res: Response) {
  if (res.status === 401 && typeof window !== 'undefined') {
    window.location.href = '/login'
  }
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function SysConsole({ owner }: { owner: OwnerInfo }) {
  const [view, setView] = useState<View>('console')
  const [tab, setTab] = useState<Tab>('telemetry')
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 4500)
  }, [])

  return (
    <div className="min-h-screen bg-[#07080D] font-sans text-slate-200">
      {/* ── Persistent top bar ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 border-b border-[#22263C] bg-[#0B0D14]/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-3 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10">
              <Lock className="size-4 text-indigo-300" />
            </span>
            <div>
              <p className="text-sm font-semibold text-white leading-tight">System Console</p>
              <p className="text-[11px] text-slate-500 leading-tight">
                Developer control plane · invisible to WAEC
              </p>
            </div>
          </div>

          <HealthBadge onToast={showToast} />

          <nav
            aria-label="Console context"
            className="ml-auto flex items-center gap-1 rounded-full border border-[#22263C] bg-[#11131F] p-1"
          >
            {(
              [
                { key: 'console', label: 'System Console', icon: Gauge },
                { key: 'mirror-admin', label: 'Mirror: Admin Side', icon: MonitorSmartphone },
                { key: 'mirror-officer', label: 'Mirror: Officer Side', icon: Eye },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = view === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setView(item.key)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition cursor-pointer',
                    active
                      ? 'bg-[#1E2B7B] text-white shadow'
                      : 'text-slate-400 hover:text-white',
                  )}
                >
                  <Icon className="size-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                  <span className="sm:hidden">{item.label.replace('Mirror: ', '')}</span>
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      {view === 'console' ? (
        <main className="mx-auto w-full max-w-7xl px-4 py-5 lg:px-6">
          <CentresImportExportCard onToast={showToast} />
          <div role="tablist" aria-label="Console sections" className="mt-5 flex flex-wrap gap-1.5">
            {(
              [
                { key: 'telemetry', label: 'Telemetry & Live Errors', icon: Activity },
                { key: 'features', label: 'Feature Control & Push to Live', icon: SlidersHorizontal },
                { key: 'guard', label: 'Developer & Access Guard', icon: ShieldCheck },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.key)}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition cursor-pointer',
                    active
                      ? 'border-indigo-500/40 bg-[#1E2B7B]/40 text-white'
                      : 'border-[#22263C] bg-[#11131F] text-slate-400 hover:text-white',
                  )}
                >
                  <Icon className="size-4" />
                  {item.label}
                </button>
              )
            })}
          </div>

          <div className="mt-5">
            {tab === 'telemetry' && <TelemetryTab onToast={showToast} />}
            {tab === 'features' && <FeaturesTab onToast={showToast} />}
            {tab === 'guard' && <GuardTab owner={owner} onToast={showToast} />}
          </div>
        </main>
      ) : (
        <div className="relative h-[calc(100vh-65px)]">
          <iframe
            key={view}
            title={view === 'mirror-admin' ? 'Admin mirror (preview flags)' : 'Officer mirror (preview flags)'}
            src={view === 'mirror-admin' ? '/admin?sys_mirror=1' : '/field?sys_mirror=1'}
            className="size-full border-0 bg-[#090A0F]"
          />
          <button
            type="button"
            onClick={() => setView('console')}
            className="fixed bottom-5 right-5 z-50 inline-flex min-h-11 items-center gap-2 rounded-full border border-indigo-400/40 bg-[#1E2B7B] px-4 text-xs font-semibold text-white shadow-2xl hover:bg-[#28389E] cursor-pointer"
          >
            <ArrowLeft className="size-4" />
            Developer Preview · Return to Console
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-5 z-[60] flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-[#0D1F16] px-4 py-3 text-xs font-semibold text-emerald-200 shadow-2xl"
        >
          <Check className="size-4 shrink-0" />
          {toast}
        </div>
      )}
    </div>
  )
}

/* ── Health badge (live config version + draft indicator) ─────────────────── */
function HealthBadge({ onToast }: { onToast: (m: string) => void }) {
  const [version, setVersion] = useState<number | null>(null)
  const [drafts, setDrafts] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/feature-flags?mode=preview', { cache: 'no-store' })
      redirectToLoginIfUnauthorized(res)
      if (!res.ok) return
      const data = await res.json().catch(() => ({}))
      if (typeof data.version === 'number') setVersion(data.version)
      setDrafts(Boolean(data.hasDrafts))
    } catch {
      // badge simply stays quiet
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 30_000)
    return () => clearInterval(t)
  }, [load])

  return (
    <div className="flex items-center gap-2">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
        <span className="size-1.5 rounded-full bg-emerald-400" />
        Live Config v{version ?? '…'}
      </span>
      {drafts && (
        <button
          type="button"
          onClick={() => onToast('Unpublished drafts exist — open Feature Control to publish or discard.')}
          className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
        >
          <Flag className="size-3" />
          Unpublished drafts
        </button>
      )}
    </div>
  )
}

/* ── Centres Import & Export (moved from the normal admin, owner-only) ────── */
function CentresImportExportCard({ onToast }: { onToast: (m: string) => void }) {
  const [centres, setCentres] = useState<ExamCenter[]>([])
  const [importOpen, setImportOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/centers', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json().catch(() => ({}))
      setCentres(Array.isArray(data.centers) ? data.centers : [])
    } catch {
      // count stays at last known value
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const existingCenterNames = useMemo(
    () =>
      new Set(
        centres.map(
          (c) => `${c.name.trim().toLowerCase()}|${(c.districtName || '').trim().toLowerCase()}`,
        ),
      ),
    [centres],
  )
  const existingCenterByNameRegion = useMemo(
    () =>
      new Map(
        centres
          .filter((c) => c.name && c.regionName)
          .map((c) => [
            `${c.name.trim().toLowerCase()}|${c.regionName!.trim().toLowerCase()}`,
            { id: c.id || '', code: c.code },
          ]),
      ),
    [centres],
  )

  const exportBtn =
    'inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#2A3048] bg-white/5 px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer'

  return (
    <section className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Building2 className="size-4 text-indigo-400" aria-hidden="true" />
            Exam Centres — Import &amp; Export
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Owner-only bulk tools (moved out of the normal admin side).{' '}
            <span className="font-semibold text-slate-300">{centres.length} centres</span> loaded.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#3b57f0] px-3.5 text-xs font-semibold text-white hover:bg-[#4b65ff] cursor-pointer"
          >
            <Upload className="size-4" aria-hidden="true" />
            Import JSON
          </button>
          <button
            type="button"
            disabled={centres.length === 0}
            onClick={() => {
              exportCentresJSON(centres)
              onToast('Centres exported as JSON.')
            }}
            className={exportBtn}
          >
            <Download className="size-4" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={centres.length === 0}
            onClick={() => {
              exportCentresTXT(centres)
              onToast('Centres exported as TXT.')
            }}
            className={exportBtn}
          >
            <Download className="size-4" aria-hidden="true" />
            Export TXT
          </button>
          <button
            type="button"
            disabled={centres.length === 0 || busy}
            onClick={() => {
              setBusy(true)
              void exportCentresPDF(centres)
                .then(() => onToast('Centres exported as PDF.'))
                .catch(() => onToast('PDF export failed.'))
                .finally(() => setBusy(false))
            }}
            className={exportBtn}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
            Export PDF
          </button>
        </div>
      </div>

      <BulkImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void load()
          onToast('Centres imported and refreshed.')
        }}
        existingCenterNames={existingCenterNames}
        existingCenterByNameRegion={existingCenterByNameRegion}
      />
    </section>
  )
}

/* ── Tab 1: Telemetry & Live Errors ───────────────────────────────────────── */
function TelemetryTab({ onToast }: { onToast: (m: string) => void }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [rows, setRows] = useState<TelemetryRow[]>([])
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all')
  const [loading, setLoading] = useState(true)
  const [confirmClear, setConfirmClear] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [statsRes, rowsRes] = await Promise.all([
        fetch('/api/sys-console/stats', { cache: 'no-store' }),
        fetch(`/api/sys-console/telemetry?filter=${filter}&limit=120`, { cache: 'no-store' }),
      ])
      redirectToLoginIfUnauthorized(statsRes)
      redirectToLoginIfUnauthorized(rowsRes)
      if (statsRes.ok) setStats((await statsRes.json().catch(() => null)) as Stats | null)
      if (rowsRes.ok) {
        const data = await rowsRes.json().catch(() => ({}))
        setRows(Array.isArray(data.rows) ? data.rows : [])
      }
    } catch {
      // keep last good data
    } finally {
      setLoading(false)
    }
  }, [filter])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 15_000)
    return () => clearInterval(t)
  }, [load])

  const clearLogs = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/sys-console/telemetry', { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not clear logs')
      onToast(`Logs archived (${data.archived ?? 0} rows) — restorable anytime.`)
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not clear logs.')
    } finally {
      setBusy(false)
      setConfirmClear(false)
    }
  }

  const restoreLogs = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/sys-console/telemetry/restore', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not restore logs')
      onToast(`Restored ${data.restored ?? 0} archived log rows.`)
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not restore logs.')
    } finally {
      setBusy(false)
    }
  }

  const kpis = [
    {
      label: 'Page loads · 24h',
      value: stats ? String(stats.pageLoads24h) : '—',
      sub: stats ? `${stats.pageLoads7d} in 7 days` : undefined,
    },
    {
      label: 'Active now (15 min)',
      value: stats ? String(stats.activeUsers15m) : '—',
      sub: stats
        ? `${stats.activeAdmins15m} admins · ${stats.activeOfficers15m} officers`
        : undefined,
    },
    {
      label: 'Unresolved errors · 24h',
      value: stats ? String(stats.errors24h) : '—',
      sub: 'API + client crashes',
      alert: (stats?.errors24h ?? 0) > 0,
    },
    {
      label: 'Check-in success today',
      value: stats?.checkinRate === null || !stats ? '—' : `${stats.checkinRate}%`,
      sub: stats ? `${stats.checkinArrived} arrived of ${stats.checkinDue} due` : undefined,
    },
  ]

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {kpi.label}
            </p>
            <p
              className={cn(
                'mt-1.5 text-2xl font-bold tabular-nums',
                kpi.alert ? 'text-rose-300' : 'text-white',
              )}
            >
              {kpi.value}
            </p>
            {kpi.sub && <p className="mt-0.5 text-xs text-slate-500">{kpi.sub}</p>}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_1fr]">
        <section className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Traffic by route
          </h3>
          {stats && stats.traffic.length > 0 ? (
            <ListTraffic traffic={stats.traffic} />
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              {loading ? 'Loading…' : 'No page views recorded yet.'}
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Live error &amp; incident feed
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void restoreLogs()}
                disabled={busy || !stats || stats.archivedCount === 0}
                title={
                  stats && stats.archivedCount > 0
                    ? `${stats.archivedCount} archived rows can be restored`
                    : 'No archived logs to restore'
                }
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="size-3.5" />
                Restore cleared logs
                {stats && stats.archivedCount > 0 ? ` (${stats.archivedCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={busy}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                Clear Logs
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Log filter">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  'min-h-9 rounded-full px-3 text-xs font-semibold transition cursor-pointer',
                  filter === f.key
                    ? 'bg-[#1E2B7B] text-white'
                    : 'border border-[#22263C] bg-[#0D1019] text-slate-400 hover:text-white',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-1.5">
            {loading && rows.length === 0 ? (
              <p className="flex items-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 className="size-4 motion-safe:animate-spin" /> Loading logs…
              </p>
            ) : rows.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No events in this view yet.
              </p>
            ) : (
              rows.map((row) => <TelemetryRowItem key={row.id} row={row} />)
            )}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear all telemetry logs?"
        description="Every page view, error and event record will be moved to the archive — nothing is deleted, and you can restore them anytime with Restore cleared logs. Live users are not affected."
        confirmLabel="Archive all logs"
        cancelLabel="Cancel"
        tone="danger"
        busy={busy}
        onConfirm={() => void clearLogs()}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  )
}

function ListTraffic({ traffic }: { traffic: Stats['traffic'] }) {
  const max = Math.max(1, ...traffic.map((t) => t.views))
  return (
    <ul className="mt-3 space-y-2">
      {traffic.map((t) => (
        <li key={t.route}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-slate-300">{t.route}</span>
            <span className="tabular-nums text-slate-500">{t.views}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full rounded-full bg-indigo-400/80"
              style={{ width: `${Math.max(4, Math.round((t.views / max) * 100))}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

function TelemetryRowItem({ row }: { row: TelemetryRow }) {
  const [open, setOpen] = useState(false)
  const tone =
    row.eventType === 'api_error' || row.eventType === 'client_error'
      ? 'border-rose-500/25 bg-rose-500/5 text-rose-200'
      : row.eventType === 'auth_event'
        ? 'border-amber-500/25 bg-amber-500/5 text-amber-200'
        : 'border-[#22263C] bg-[#0D1019] text-slate-300'
  return (
    <div className={cn('rounded-xl border px-3 py-2', tone)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left cursor-pointer"
      >
        <span className="shrink-0 rounded-full border border-white/10 bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
          {row.eventType.replace('_', ' ')}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium">
          {row.message || row.route || '—'}
        </span>
        <span className="hidden shrink-0 text-[11px] text-slate-500 sm:inline">
          {row.userRole || 'anon'} · {row.route || ''}
        </span>
        <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
          {formatWhen(row.createdAt)}
        </span>
        <ChevronDown
          className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed">
          {row.stackTrace && (
            <pre className="max-h-40 overflow-auto rounded-lg bg-black/40 p-2 text-slate-400 whitespace-pre-wrap">
              {row.stackTrace}
            </pre>
          )}
          {row.metadata && Object.keys(row.metadata).length > 0 && (
            <pre className="max-h-32 overflow-auto rounded-lg bg-black/40 p-2 text-slate-400 whitespace-pre-wrap">
              {JSON.stringify(row.metadata, null, 2)}
            </pre>
          )}
          {!row.stackTrace && (
            <p className="text-slate-500">No stack trace recorded for this event.</p>
          )}
        </div>
      )}
    </div>
  )
}

/* ── Tab 2: Feature Control & Push to Live ────────────────────────────────── */
function FeaturesTab({ onToast }: { onToast: (m: string) => void }) {
  const [flags, setFlags] = useState<FeatureFlag[]>([])
  const [version, setVersion] = useState(1)
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [configDrafts, setConfigDrafts] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/feature-flags?mode=preview', { cache: 'no-store' })
      redirectToLoginIfUnauthorized(res)
      if (!res.ok) return
      const data = await res.json().catch(() => ({}))
      const list = (Array.isArray(data.flags) ? data.flags : []) as FeatureFlag[]
      setFlags(list)
      if (typeof data.version === 'number') setVersion(data.version)
      setConfigDrafts((prev) => {
        const next = { ...prev }
        for (const f of list) {
          if (next[f.key] === undefined) next[f.key] = JSON.stringify(f.configJson || {}, null, 2)
        }
        return next
      })
    } catch {
      // keep last good state
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const drafts = hasUnpublishedDrafts(flags)
  const grouped = useMemo(() => {
    const map = new Map<FlagCategory, FeatureFlag[]>()
    for (const f of flags) {
      const list = map.get(f.category) || []
      list.push(f)
      map.set(f.category, list)
    }
    return CATEGORY_ORDER.map((c) => ({ category: c, items: map.get(c) || [] })).filter(
      (g) => g.items.length > 0,
    )
  }, [flags])

  const patchFlag = async (
    key: string,
    patch: { previewEnabled?: boolean; configJson?: Record<string, unknown> },
  ) => {
    setBusyKey(key)
    // Optimistic preview flip (this screen only — WAEC users unaffected).
    setFlags((prev) =>
      prev.map((f) =>
        f.key === key
          ? {
              ...f,
              previewEnabled: patch.previewEnabled ?? f.previewEnabled,
              configJson: patch.configJson ?? f.configJson,
            }
          : f,
      ),
    )
    try {
      const res = await fetch('/api/feature-flags', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, ...patch }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not save the flag draft')
      if (Array.isArray(data.flags)) {
        setFlags(
          data.flags.map((f: FeatureFlag) => ({
            key: f.key,
            name: f.name,
            description: f.description,
            category: f.category,
            previewEnabled: Boolean(f.previewEnabled),
            liveEnabled: Boolean(f.liveEnabled),
            configJson: f.configJson || {},
          })),
        )
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save the flag draft')
      void load()
    } finally {
      setBusyKey(null)
    }
  }

  const saveConfig = (flag: FeatureFlag) => {
    const raw = configDrafts[flag.key] ?? ''
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad')
    } catch {
      onToast(`Config for ${flag.name} is not valid JSON object. Nothing saved.`)
      return
    }
    void patchFlag(flag.key, { configJson: parsed })
  }

  const publish = async () => {
    setPublishing(true)
    try {
      const res = await fetch('/api/sys-console/publish', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Publish failed')
      const v = typeof data.version === 'number' ? data.version : null
      onToast(
        v ? `Changes pushed live · Live Config v${v} is now active for everyone.` : 'Changes pushed live.',
      )
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Publish failed')
    } finally {
      setPublishing(false)
      setConfirmPublish(false)
    }
  }

  const discard = async () => {
    setPublishing(true)
    try {
      const res = await fetch('/api/sys-console/discard', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not discard drafts')
      onToast('Drafts discarded — previews reset to the live configuration.')
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not discard drafts')
    } finally {
      setPublishing(false)
      setConfirmDiscard(false)
    }
  }

  if (loading && flags.length === 0) {
    return (
      <p className="flex items-center gap-2 py-10 text-xs text-slate-500">
        <Loader2 className="size-4 motion-safe:animate-spin" /> Loading feature flags…
      </p>
    )
  }
  if (flags.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-8 text-center text-xs text-slate-500">
        No feature flags found. Run the sys-console migration to seed them.
      </p>
    )
  }

  return (
    <div className="space-y-6 pb-24">
      <p className="max-w-3xl text-xs leading-relaxed text-slate-400">
        Flipping a switch changes only the <span className="font-semibold text-slate-200">preview</span>{' '}
        — your Mirror views. WAEC admins and officers keep seeing the live configuration (v{version})
        until you <span className="font-semibold text-slate-200">Push Changes to Live</span>.
      </p>

      {grouped.map((group) => (
        <section key={group.category}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            {FLAG_CATEGORY_LABELS[group.category]}
          </h3>
          <div className="mt-2.5 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {group.items.map((flag) => (
              <article
                key={flag.key}
                className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">{flag.name}</p>
                    <p className="mt-0.5 text-[11px] font-mono text-slate-500">{flag.key}</p>
                    {flag.description && (
                      <p className="mt-1 text-xs leading-snug text-slate-400">{flag.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={flag.previewEnabled}
                    aria-label={`${flag.name} preview`}
                    disabled={busyKey === flag.key}
                    onClick={() =>
                      void patchFlag(flag.key, { previewEnabled: !flag.previewEnabled })
                    }
                    className={cn(
                      'relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-50',
                      flag.previewEnabled ? 'bg-emerald-500' : 'bg-slate-700',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 size-6 rounded-full bg-white shadow transition-all',
                        flag.previewEnabled ? 'left-[22px]' : 'left-0.5',
                      )}
                    />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                  <span
                    className={cn(
                      'rounded-full border px-2 py-0.5',
                      flag.liveEnabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-500/30 bg-slate-500/10 text-slate-400',
                    )}
                  >
                    Live: {flag.liveEnabled ? 'ON' : 'OFF'}
                  </span>
                  {flag.previewEnabled !== flag.liveEnabled && (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-200">
                      Draft {flag.previewEnabled ? 'ON' : 'OFF'} — not published
                    </span>
                  )}
                  {busyKey === flag.key && (
                    <Loader2 className="size-3.5 motion-safe:animate-spin text-slate-400" />
                  )}
                </div>

                <div className="mt-3">
                  <label
                    htmlFor={`cfg-${flag.key}`}
                    className="mb-1 block text-[11px] font-semibold text-slate-500"
                  >
                    Config (JSON)
                  </label>
                  <textarea
                    id={`cfg-${flag.key}`}
                    value={configDrafts[flag.key] ?? ''}
                    onChange={(e) =>
                      setConfigDrafts((prev) => ({ ...prev, [flag.key]: e.target.value }))
                    }
                    rows={2}
                    spellCheck={false}
                    className="w-full rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-200 focus:outline-hidden focus:border-indigo-400"
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <ConfigHint flagKey={flag.key} />
                    <button
                      type="button"
                      disabled={busyKey === flag.key}
                      onClick={() => saveConfig(flag)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#2A3048] bg-white/5 px-3 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="size-3.5" />
                      Save config draft
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}

      {/* Sticky action bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#22263C] bg-[#0B0D14]/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-2 px-4 py-3 lg:px-6">
          <span className="text-xs text-slate-400">
            {drafts ? (
              <span className="font-semibold text-amber-300">Unpublished drafts waiting</span>
            ) : (
              'Preview matches live — nothing to publish'
            )}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              disabled={!drafts || publishing}
              onClick={() => setConfirmDiscard(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#2A3048] bg-white/5 px-4 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="size-4" />
              Discard Drafts
            </button>
            <button
              type="button"
              disabled={!drafts || publishing}
              onClick={() => setConfirmPublish(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#3b57f0] px-4 text-xs font-semibold text-white hover:bg-[#4b65ff] disabled:opacity-40 cursor-pointer"
            >
              {publishing ? (
                <Loader2 className="size-4 motion-safe:animate-spin" />
              ) : (
                <Rocket className="size-4" />
              )}
              Push Changes to Live
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmPublish}
        title="Push changes to live?"
        description="Every draft switch and config value becomes the live configuration for all WAEC admins and officers immediately. This cannot be undone except by publishing again."
        confirmLabel="Push to Live"
        cancelLabel="Not yet"
        tone="primary"
        busy={publishing}
        onConfirm={() => void publish()}
        onCancel={() => setConfirmPublish(false)}
      />
      <ConfirmDialog
        open={confirmDiscard}
        title="Discard all drafts?"
        description="Every preview switch resets to the live value. Published configuration does not change."
        confirmLabel="Discard drafts"
        cancelLabel="Keep drafts"
        tone="danger"
        busy={publishing}
        onConfirm={() => void discard()}
        onCancel={() => setConfirmDiscard(false)}
      />
    </div>
  )
}

function ConfigHint({ flagKey }: { flagKey: string }) {
  const hints: Record<string, string> = {
    maintenance_mode: 'e.g. {"message":"…" }',
    strict_geofence_checkin: 'e.g. {"radiusMeters":150}',
    gps_auto_shutoff: 'e.g. {"batteryThresholdPct":15}',
  }
  return <span className="text-[11px] text-slate-600">{hints[flagKey] || '{}'}</span>
}

/* ── Password field with show/hide eye toggle ─────────────────────────────── */
function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  minLength,
  required,
  inputClass,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete?: string
  minLength?: number
  required?: boolean
  inputClass: string
}) {
  const [show, setShow] = useState(false)
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-400">{label}</span>
      <span className="relative block">
        <input
          type={show ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={show}
          className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </span>
    </label>
  )
}

/* ── Tab 3: Developer & Access Guard ──────────────────────────────────────── */
function GuardTab({
  owner,
  onToast,
}: {
  owner: OwnerInfo
  onToast: (m: string) => void
}) {
  const [antiLockout, setAntiLockout] = useState<boolean | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/sys-console/guard', { cache: 'no-store' })
      .then(async (res) => {
        redirectToLoginIfUnauthorized(res)
        const data = await res.json().catch(() => ({}))
        if (!cancelled) setAntiLockout(Boolean(data.antiLockoutActive))
      })
      .catch(() => {
        if (!cancelled) setAntiLockout(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 8) {
      onToast('New password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      onToast('New password and confirmation do not match.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Password update failed')
      onToast('Console password updated.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Password update failed')
    } finally {
      setBusy(false)
    }
  }

  const inputClass =
    'w-full h-11 rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-400 pr-11'

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <section className="rounded-2xl border border-[#22263C] bg-[#11131F] p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-emerald-300" />
          <h3 className="text-sm font-semibold text-white">Protected system account</h3>
        </div>
        <dl className="mt-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Signed in as</dt>
            <dd className="font-semibold text-slate-100">{owner.name}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Account ID</dt>
            <dd className="font-mono text-slate-300">{owner.id}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Role</dt>
            <dd className="font-semibold text-slate-100">{owner.role}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">is_system_owner</dt>
            <dd>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-300">
                <Lock className="size-3" /> true
              </span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Anti-lockout trigger</dt>
            <dd>
              {antiLockout === null ? (
                <span className="font-semibold text-slate-400">Checking…</span>
              ) : antiLockout ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-300">
                  <ShieldCheck className="size-3" /> Anti-Lockout Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-300">
                  <AlertTriangle className="size-3" /> Trigger not found
                </span>
              )}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs leading-relaxed text-slate-500">
          Database trigger <span className="font-mono text-slate-300">protect_system_owner</span>{' '}
          rejects any edit, deactivation, PIN reset, downgrade or deletion of this account unless
          the transaction declares itself the system owner. This account is also filtered out of the
          Officers directory, Field Groups, live map pins, audit feeds and search — WAEC staff
          cannot see it exists.
        </p>
      </section>

      <section className="rounded-2xl border border-[#22263C] bg-[#11131F] p-5">
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-indigo-300" />
          <h3 className="text-sm font-semibold text-white">Update console password</h3>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">
          Only this account can reach the console. The change is applied through a
          trigger-safe transaction and is never written to the WAEC audit trail.
        </p>
        <form onSubmit={submitPassword} className="mt-4 space-y-3">
          <PasswordField
            label="Current password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrentPassword}
            inputClass={inputClass}
          />
          <PasswordField
            label="New password"
            required
            minLength={8}
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
            inputClass={inputClass}
          />
          <PasswordField
            label="Confirm new password"
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            inputClass={inputClass}
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#3b57f0] px-4 text-xs font-semibold text-white hover:bg-[#4b65ff] disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Check className="size-4" />}
            Update password
          </button>
        </form>
      </section>
    </div>
  )
}
