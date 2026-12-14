'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Crown,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserRoundCheck,
  UsersRound,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { ConfirmDialog } from '@/components/admin/modals/ConfirmDialog'
import { announceDataChanged } from '@/lib/client/data-events'
import { formatRegionLabel } from '@/lib/region-name'
import { todayGmt } from '@/lib/field/group-assignment'

interface Member {
  id: string
  name: string
  phone: string
  staffId: string
  groupName: string | null
  regionId: string | null
  regionName: string | null
  isGroupLeader: boolean
  status: string
}

interface Assignment {
  id: string
  groupId: string | null
  officerId: string
  centerId: string
  centerName: string
  centerCode: string
  source: string
}

interface FieldGroup {
  id: string
  name: string
  regionId: string
  regionName: string | null
  leaderOfficerId: string | null
  leaderName: string | null
  members: Member[]
  assignments: Assignment[]
}

interface RegionOption {
  id: string
  name: string
  code: string
}

interface CenterOption {
  id: string
  name: string
  code: string
  regionId: string
  regionName: string
}

interface GroupsPayload {
  success?: boolean
  isLiveDb?: boolean
  date: string
  groups: FieldGroup[]
  regions: RegionOption[]
  officers: Member[]
  centers: CenterOption[]
}

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface FieldGroupsToast {
  message: string
  action?: ToastAction
}

interface FieldGroupsPanelProps {
  onFeedback?: (message: string) => void
  /** Action-capable toast used for Undo. Falls back to onFeedback elsewhere. */
  onToast?: (toast: FieldGroupsToast) => void
}

const emptyPayload = (date: string): GroupsPayload => ({
  date,
  groups: [],
  regions: [],
  officers: [],
  centers: [],
})

const inputClass =
  'w-full h-11 rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-400 disabled:opacity-50'

const buttonClass =
  'inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl px-3.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'

/** Attribute values are IDs from the database; compare them as data, not CSS. */
function elementWithData(selector: string, datasetKey: string, value: string) {
  return (
    Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
      (element) => (element.dataset as Record<string, string>)[datasetKey] === value,
    ) || null
  )
}

function scrollBehavior() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

type PendingChoice =
  | { kind: 'remove-member'; group: FieldGroup; member: Member }
  | { kind: 'transfer'; group: FieldGroup; toRegionId: string }

/**
 * Admin's single screen for the real WAEC workflow:
 * group → region → officers → each officer's school for a chosen day.
 */
export function FieldGroupsPanel({ onFeedback, onToast }: FieldGroupsPanelProps) {
  const notify = useCallback(
    (message: string) => {
      if (onFeedback) onFeedback(message)
    },
    [onFeedback],
  )

  const showToast = useCallback(
    (message: string, action?: ToastAction) => {
      if (onToast) onToast({ message, action })
      else notify(message)
    },
    [onToast, notify],
  )

  const [today] = useState(() => todayGmt())
  const [date, setDate] = useState(() => todayGmt())
  const [data, setData] = useState<GroupsPayload>(() => emptyPayload(todayGmt()))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const [showCreate, setShowCreate] = useState(false)
  const [draft, setDraft] = useState({ name: '', regionId: '', leaderOfficerId: '' })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState({ name: '', regionId: '', leaderOfficerId: '' })

  const [addByGroup, setAddByGroup] = useState<Record<string, string>>({})
  const [showGuide, setShowGuide] = useState(false)
  const [pendingChoice, setPendingChoice] = useState<PendingChoice | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const latestPayload = useRef<GroupsPayload>(emptyPayload(todayGmt()))
  const openerRefs = useRef<Record<string, HTMLElement | null>>({})

  // The card that just changed — outlined for a moment so the admin can see
  // exactly where the save landed instead of hunting for it.
  const [flashId, setFlashId] = useState<string | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flashCard = useCallback((groupId: string) => {
    setFlashId(groupId)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlashId(null), 2600)
    setTimeout(() => {
      elementWithData('[data-group-card]', 'groupCard', groupId)?.scrollIntoView({
        block: 'nearest',
        behavior: scrollBehavior(),
      })
    }, 60)
  }, [])
  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/field/groups?date=${encodeURIComponent(date)}`, {
        cache: 'no-store',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json?.error || 'Could not load groups.')
      const payload = { ...emptyPayload(date), ...json, date } as GroupsPayload
      setData(payload)
      latestPayload.current = payload
      return payload
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load groups.'
      setError(message)
      notify(message)
      return null
    } finally {
      setLoading(false)
    }
  }, [date, notify])

  useEffect(() => {
    void load()
  }, [load])

  const regions = useMemo(() => data.regions || [], [data.regions])
  // Ascending by name, natural order (Group 2 before Group 10).
  const groups = useMemo(
    () =>
      [...(data.groups || [])].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      ),
    [data.groups],
  )
  const officers = useMemo(() => data.officers || [], [data.officers])
  const centers = useMemo(() => data.centers || [], [data.centers])

  const [drawerGroupId, setDrawerGroupId] = useState<string | null>(null)
  const [drawerOpenerKey, setDrawerOpenerKey] = useState<string | null>(null)
  const [transferRegion, setTransferRegion] = useState('')
  const [moveByOfficer, setMoveByOfficer] = useState<Record<string, string>>({})

  const closePanel = useCallback(() => {
    if (drawerGroupId === null) return
    const opener = drawerOpenerKey
    setDrawerGroupId(null)
    setDrawerOpenerKey(null)
    requestAnimationFrame(() => openerRefs.current[opener || '']?.focus())
  }, [drawerGroupId, drawerOpenerKey])

  const openPanel = useCallback((group: FieldGroup, openerKey: string) => {
    openerRefs.current[openerKey] = elementWithData(
      '[data-panel-opener]',
      'panelOpener',
      openerKey,
    )
    setDrawerGroupId(group.id)
    setDrawerOpenerKey(openerKey)
    setTransferRegion('')
  }, [])

  // Esc closes the drawer — unless a confirm dialog owns the key.
  useEffect(() => {
    if (drawerGroupId === null || pendingChoice) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closePanel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [drawerGroupId, pendingChoice, closePanel])

  /**
   * Runs one write and refreshes the database view. Assignment calls ask for
   * quiet messaging: their result is shown inline on the row, not as a toast.
   */
  const runMutation = async (
    key: string,
    url: string,
    init: RequestInit,
    successMessage?: string,
    opts?: { quiet?: boolean },
  ): Promise<Record<string, any> | null> => {
    setBusy(key)
    setError('')
    try {
      const res = await fetch(url, { ...init, cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'That change could not be saved.')
      if (successMessage && !opts?.quiet) notify(successMessage)
      await load()
      announceDataChanged()
      return json && typeof json === 'object' ? json : {}
    } catch (err) {
      const message = err instanceof Error ? err.message : 'That change could not be saved.'
      if (!opts?.quiet) {
        setError(message)
        notify(message)
      }
      return null
    } finally {
      setBusy(null)
    }
  }

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.name.trim() || !draft.regionId) {
      notify('Enter a group name and choose its region.')
      return
    }
    const created = await runMutation(
      'create',
      '/api/field/groups',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draft.name.trim(),
          regionId: draft.regionId,
          leaderOfficerId: draft.leaderOfficerId || null,
        }),
      },
      `${draft.name.trim()} created.`,
    )
    if (created) {
      setDraft({ name: '', regionId: '', leaderOfficerId: '' })
      setShowCreate(false)
      const createdId = typeof created.group?.id === 'string' ? created.group.id : ''
      if (createdId) flashCard(createdId)
    }
  }

  const saveGroup = async (group: FieldGroup) => {
    if (!editDraft.name.trim() || !editDraft.regionId) {
      notify('Enter a group name and choose its region.')
      return
    }
    const updated = await runMutation(
      `edit-${group.id}`,
      '/api/field/groups',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: group.id,
          name: editDraft.name.trim(),
          regionId: editDraft.regionId,
          leaderOfficerId: editDraft.leaderOfficerId || null,
        }),
      },
      `${group.name} updated.`,
    )
    if (updated) {
      setEditingId(null)
      flashCard(group.id)
    }
  }

  const deleteGroup = async (group: FieldGroup) => {
    if (
      !window.confirm(
        `Remove ${group.name}? Its officers will be released and this group's school plan will be cleared.`,
      )
    ) {
      return
    }
    await runMutation(
      `delete-${group.id}`,
      `/api/field/groups?id=${encodeURIComponent(group.id)}`,
      { method: 'DELETE' },
      `${group.name} removed.`,
    )
  }

  const changeMember = async (
    group: FieldGroup,
    officerId: string,
    action: 'add' | 'remove' | 'make-leader' | 'move',
    toGroupId?: string,
  ) => {
    const result = await runMutation(
      `member-${officerId}`,
      '/api/field/groups/members',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groupId: group.id,
          officerId,
          action,
          ...(toGroupId ? { toGroupId } : {}),
        }),
      },
      action === 'make-leader'
        ? 'Group leader updated.'
        : action === 'remove'
        ? 'Officer removed from the group.'
        : action === 'move'
        ? 'Officer moved to the other group.'
        : 'Officer added to the group.',
    )
    if (result) flashCard(group.id)
    if (action === 'add') {
      setAddByGroup((prev) => ({ ...prev, [group.id]: '' }))
    }
    return result
  }

  const confirmRemoveMember = async () => {
    if (!pendingChoice || pendingChoice.kind !== 'remove-member') return
    const { group, member } = pendingChoice
    setPendingChoice(null)
    const ok = await changeMember(group, member.id, 'remove')
    if (!ok) return
    const message = `${member.name} removed from ${group.name}`
    setAnnouncement(message)
    showToast(`${message} · Undo`, {
      label: 'Undo',
      onClick: () => void changeMember(group, member.id, 'add'),
    })
  }

  const confirmPendingChoice = () => {
    if (!pendingChoice) return
    if (pendingChoice.kind === 'transfer') {
      const { group, toRegionId } = pendingChoice
      setPendingChoice(null)
      void (async () => {
        const res = await runMutation(
          `transfer-${group.id}`,
          '/api/field/groups/transfer',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ groupId: group.id, toRegionId }),
          },
          `${group.name} transferred.`,
        )
        if (res) {
          setTransferRegion('')
          flashCard(group.id)
        }
      })()
      return
    }
    void confirmRemoveMember()
  }

  const renderGroupForm = (mode: 'create' | 'edit', group?: FieldGroup) => {
    const value = mode === 'create' ? draft : editDraft
    const setValue = mode === 'create' ? setDraft : setEditDraft
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (mode === 'create') void createGroup(e)
          else if (group) void saveGroup(group)
        }}
        className="rounded-xl border border-[#2A3048] bg-[#0D1019] p-3 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Group name</span>
            <input
              required
              value={value.name}
              onChange={(e) => setValue({ ...value, name: e.target.value })}
              placeholder="e.g. Group 1"
              maxLength={60}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Region</span>
            <select
              required
              value={value.regionId}
              onChange={(e) => setValue({ ...value, regionId: e.target.value })}
              className={inputClass}
            >
              <option value="">Choose a region</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-400">
            Group leader <span className="font-normal text-slate-500">(optional)</span>
          </span>
          <select
            value={value.leaderOfficerId}
            onChange={(e) => setValue({ ...value, leaderOfficerId: e.target.value })}
            className={inputClass}
          >
            <option value="">No leader yet</option>
            {officers
              .filter((o) => !o.regionId || o.regionId === value.regionId)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.staffId ? ` · ${o.staffId}` : ''}
                </option>
              ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <Button
            type="submit"
            disabled={busy !== null}
            className="min-h-11 rounded-xl bg-[#3b57f0] px-3.5 text-xs font-semibold text-white hover:bg-[#4b65ff]"
          >
            {busy !== null ? (
              <Loader2 className="size-4 motion-safe:animate-spin" />
            ) : (
              <Check className="size-4" />
            )}
            {mode === 'create' ? 'Create group' : 'Save changes'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (mode === 'create') setShowCreate(false)
              else setEditingId(null)
            }}
            className="min-h-11 rounded-xl border-[#2A3048] bg-white/5 px-3.5 text-xs text-slate-300 hover:bg-white/10"
          >
            <X className="size-4" />
            Cancel
          </Button>
        </div>
      </form>
    )
  }

  // The group currently open in the slide-over drawer, plus its scoped data.
  const drawerGroup = groups.find((g) => g.id === drawerGroupId) || null
  const drawerAvailableOfficers = drawerGroup
    ? officers.filter(
        (o) =>
          !drawerGroup.members.some((m) => m.id === o.id) &&
          (!o.regionId || o.regionId === drawerGroup.regionId),
      )
    : []
  const drawerRegionLabel = drawerGroup
    ? drawerGroup.regionName ||
      regions.find((r) => r.id === drawerGroup.regionId)?.name ||
      null
    : null

  return (
    <div className="flex-1 min-w-0 overflow-y-auto bg-[#090A0F] font-sans">
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
      <div className="mx-auto w-full max-w-7xl p-4 lg:p-6 pb-28 lg:pb-8 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Field groups</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400 max-w-2xl">
              Set up the way teams work in the field: one group covers one region, a leader looks
              after the group, dispatches schools verbally each morning, and every officer
              records each school they visit.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {groups.length > 0 && (
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                aria-expanded={showGuide}
                className={`${buttonClass} border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10`}
              >
                How groups work
                <ChevronDown
                  className={`size-4 transition-transform ${showGuide ? 'rotate-180' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh groups"
              className={`${buttonClass} border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10`}
            >
              <RefreshCw className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`} />
              Refresh
            </button>
            <Button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="min-h-11 rounded-xl bg-[#3b57f0] px-3.5 text-xs font-semibold text-white hover:bg-[#4b65ff]"
            >
              {showCreate ? <X className="size-4" /> : <Plus className="size-4" />}
              {showCreate ? 'Close' : 'New group'}
            </Button>
          </div>
        </div>

        {((!loading && groups.length === 0) || showGuide) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            ['1', 'Create the group', 'Give it a name and choose its region.'],
            ['2', 'Add the officers', 'Choose who is in the group and who leads it.'],
            ['3', 'Record every visit', 'Officers choose their school on arrival and log it with a live photo.'],
          ].map(([step, title, detail]) => (
            <div
              key={step}
              className="rounded-xl border border-[#22263C] bg-[#11131F] p-3 flex gap-3"
            >
              <span className="size-6 shrink-0 rounded-full bg-[#1E2B7B]/60 text-indigo-200 text-xs font-semibold flex items-center justify-center">
                {step}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-200">{title}</p>
                <p className="mt-0.5 text-xs leading-snug text-slate-500">{detail}</p>
              </div>
            </div>
          ))}
        </div>
        )}

        {showCreate && renderGroupForm('create')}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-200">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loading && groups.length === 0 ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-10 text-xs text-slate-400">
            <Loader2 className="size-4 motion-safe:animate-spin" />
            Loading groups…
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-10 text-center space-y-2">
            <UsersRound className="size-7 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-300">No field groups yet</p>
            <p className="text-xs text-slate-500">
              Create the first group and link it to a region to start assigning schools.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {groups.map((group) => {
              const assignedCount = group.members.filter((m) =>
                group.assignments.some((a) => a.officerId === m.id),
              ).length
              const openerKey = `assign-${group.id}`
              const rawRegionName = group.regionName || regions.find((r) => r.id === group.regionId)?.name
              const allAssigned = group.members.length > 0 && assignedCount === group.members.length
              return (
                <section
                  key={group.id}
                  data-group-card={group.id}
                  onClick={(e) => {
                    // Card click opens the drawer — except on its own controls.
                    if (
                      (e.target as HTMLElement).closest(
                        'button, input, select, textarea, form, a, label',
                      )
                    ) {
                      return
                    }
                    openPanel(group, openerKey)
                  }}
                  className={`rounded-2xl border bg-[#11131F] p-4 space-y-3.5 min-w-0 cursor-pointer hover:border-slate-600/70 motion-safe:transition-colors motion-safe:duration-500 ${
                    flashId === group.id
                      ? 'border-status-ok/70 ring-1 ring-status-ok/40'
                      : 'border-[#22263C]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-white truncate">{group.name}</h3>
                        <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-xs font-semibold text-indigo-200">
                          <MapPin className="size-3.5" aria-hidden="true" />
                          {rawRegionName ? formatRegionLabel(rawRegionName) : 'Region not set'}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <UsersRound className="size-3.5 text-slate-500" aria-hidden="true" />
                          <span className="font-semibold text-slate-200">{group.members.length}</span>
                          {group.members.length === 1 ? 'officer' : 'officers'}
                        </span>
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <Crown className="size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                          <span className="truncate">
                            {group.leaderName ? (
                              <>
                                Leader:{' '}
                                <span className="font-semibold text-slate-200">
                                  {group.leaderName}
                                </span>
                              </>
                            ) : (
                              'Leader not chosen'
                            )}
                          </span>
                        </span>
                      </div>
                      <div className="mt-2">
                        {group.members.length === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#22263C] bg-[#11131F] px-2 py-0.5 text-xs font-semibold text-slate-400">
                            No officers yet
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${
                              allAssigned
                                ? 'border-status-ok/30 bg-status-ok/10 text-status-ok'
                                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            }`}
                          >
                            {allAssigned && <Check className="size-3.5" aria-hidden="true" />}
                            {assignedCount}/{group.members.length} assigned
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(editingId === group.id ? null : group.id)
                          setEditDraft({
                            name: group.name,
                            regionId: group.regionId,
                            leaderOfficerId: group.leaderOfficerId || '',
                          })
                        }}
                        aria-label={`Edit ${group.name}`}
                        className="size-11 rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteGroup(group)}
                        aria-label={`Remove ${group.name}`}
                        className="size-11 rounded-xl border border-rose-500/25 bg-rose-500/5 text-rose-300 hover:bg-rose-500/15 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>

                  {editingId === group.id && renderGroupForm('edit', group)}

                                    <Button
                    type="button"
                    data-panel-opener={openerKey}
                    onClick={() => openPanel(group, openerKey)}
                    aria-haspopup="dialog"
                    className="w-full min-h-11 rounded-xl bg-[#1E2B7B] px-3.5 text-xs font-semibold text-white hover:bg-[#28389E]"
                  >
                    <UsersRound className="size-4" aria-hidden="true" />
                    Manage Team &amp; Schools
                  </Button>
</section>
              )
            })}
          </div>
        )}
      </div>

      {/* ── Slide-over drawer: team & schools for one group ────────────── */}
      {drawerGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${drawerGroup.name} — manage team and schools`}
          className="fixed inset-0 z-50"
        >
          <button
            type="button"
            aria-label="Close"
            onClick={closePanel}
            className="absolute inset-0 bg-black/70 cursor-default animate-in fade-in"
          />
          <div className="absolute right-0 top-0 flex h-full w-full max-w-xl flex-col border-l border-[#22263C] bg-[#0D1019] shadow-2xl animate-in slide-in-from-right duration-300">
            <div className="flex items-start justify-between gap-3 border-b border-[#22263C] px-4 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-white truncate">
                    {drawerGroup.name}
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-xs font-semibold text-indigo-200">
                    <MapPin className="size-3.5" aria-hidden="true" />
                    {drawerRegionLabel ? formatRegionLabel(drawerRegionLabel) : 'Region not set'}
                  </span>
                  {drawerGroup.members.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-status-ok/30 bg-status-ok/10 px-2 py-0.5 text-xs font-semibold text-status-ok">
                      {drawerGroup.members.length} officers
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {drawerGroup.members.length}{' '}
                  {drawerGroup.members.length === 1 ? 'officer' : 'officers'} · Leader:{' '}
                  <span className="font-semibold text-slate-200">
                    {drawerGroup.leaderName || 'Not chosen'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={closePanel}
                aria-label={`Close ${drawerGroup.name}`}
                className="size-11 shrink-0 rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="border-b border-[#22263C] px-4 py-3 space-y-2">
              <p className="text-xs font-semibold text-slate-300">Transfer whole group</p>
              <p className="text-xs text-slate-500">
                Move {drawerGroup.name} and all its officers to another region in one action.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={transferRegion}
                  onChange={(e) => setTransferRegion(e.target.value)}
                  aria-label="Destination region for group transfer"
                  className={`${inputClass} sm:flex-1`}
                >
                  <option value="">Choose destination region</option>
                  {regions
                    .filter((r) => r.id !== drawerGroup.regionId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
                <Button
                  type="button"
                  disabled={busy !== null || !transferRegion}
                  onClick={() =>
                    setPendingChoice({
                      kind: 'transfer',
                      group: drawerGroup,
                      toRegionId: transferRegion,
                    })
                  }
                  variant="outline"
                  className="min-h-11 rounded-xl border-amber-500/30 bg-amber-500/10 px-3.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                >
                  Transfer group
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500">Officers in this group</p>
                    {drawerGroup.members.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-[#22263C] px-3 py-3 text-xs text-slate-500">
                        No officers added yet. Choose one below to add them to {drawerGroup.name}.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {drawerGroup.members.map((member) => (
                          <li
                            key={member.id}
                            className="flex flex-wrap items-center gap-2 rounded-xl border border-[#1E2438] bg-[#0D1019] px-3 py-2"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold text-slate-200 truncate">
                                {member.name}
                                {member.id === drawerGroup.leaderOfficerId && (
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span
                                          tabIndex={0}
                                          aria-label={`Leader: ${member.name}`}
                                          className="inline-flex size-5 items-center justify-center rounded-full"
                                        >
                                          <Crown className="size-4 text-amber-300" />
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent>Leader</TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                )}
                              </span>
                              <span className="block text-xs text-slate-500 truncate">
                                {member.phone || member.staffId || 'No contact on file'}
                              </span>
                            </span>
                            {member.id !== drawerGroup.leaderOfficerId && (
                              <Button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                  void changeMember(drawerGroup, member.id, 'make-leader')
                                }
                                variant="outline"
                                className="min-h-11 rounded-xl border-amber-500/25 bg-amber-500/5 px-3 text-xs text-amber-200 hover:bg-amber-500/15"
                              >
                                Make leader
                              </Button>
                            )}
                            <Button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                setPendingChoice({
                                  kind: 'remove-member',
                                  group: drawerGroup,
                                  member,
                                })
                              }
                              variant="outline"
                              aria-label={`Remove ${member.name} from ${drawerGroup.name}`}
                              className="min-h-11 rounded-xl border-[#2A3048] bg-white/5 px-3 text-xs text-slate-300 hover:bg-white/10"
                            >
                              <X className="size-4" aria-hidden="true" />
                              Remove
                            </Button>
                            {groups.length > 1 && (
                              <>
                                <select
                                  value={moveByOfficer[member.id] || ''}
                                  onChange={(e) =>
                                    setMoveByOfficer((prev) => ({
                                      ...prev,
                                      [member.id]: e.target.value,
                                    }))
                                  }
                                  aria-label={`Move ${member.name} to another group`}
                                  className="h-11 rounded-xl border border-[#2A3048] bg-[#0A0D17] px-2 text-xs text-slate-300 focus:outline-hidden focus:border-indigo-400 cursor-pointer"
                                >
                                  <option value="">Move to…</option>
                                  {groups
                                    .filter((g) => g.id !== drawerGroup.id)
                                    .map((g) => (
                                      <option key={g.id} value={g.id}>
                                        {g.name}
                                        {g.regionName ? ` · ${g.regionName}` : ''}
                                      </option>
                                    ))}
                                </select>
                                <Button
                                  type="button"
                                  disabled={busy !== null || !moveByOfficer[member.id]}
                                  onClick={() =>
                                    void changeMember(
                                      drawerGroup,
                                      member.id,
                                      'move',
                                      moveByOfficer[member.id],
                                    )
                                  }
                                  variant="outline"
                                  className="min-h-11 rounded-xl border-[#2A3048] bg-white/5 px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
                                >
                                  Move
                                </Button>
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500">Add an officer</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={addByGroup[drawerGroup.id] || ''}
                        onChange={(e) =>
                          setAddByGroup((prev) => ({
                            ...prev,
                            [drawerGroup.id]: e.target.value,
                          }))
                        }
                        aria-label={`Choose an officer to add to ${drawerGroup.name}`}
                        className={`${inputClass} sm:flex-1`}
                      >
                        <option value="">Choose an officer to add</option>
                        {drawerAvailableOfficers.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                            {o.groupName ? ` · ${o.groupName}` : ''}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        disabled={busy !== null || !addByGroup[drawerGroup.id]}
                        title={
                          !addByGroup[drawerGroup.id] ? 'Choose an officer first' : undefined
                        }
                        onClick={() =>
                          void changeMember(drawerGroup, addByGroup[drawerGroup.id], 'add')
                        }
                        variant={addByGroup[drawerGroup.id] ? 'default' : 'outline'}
                        className={`min-h-11 rounded-xl px-3.5 text-xs ${
                          addByGroup[drawerGroup.id]
                            ? 'border-transparent bg-[#3b57f0] text-white hover:bg-[#4b65ff]'
                            : 'border-[#2A3048] bg-white/5 text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <UserRoundCheck className="size-4" aria-hidden="true" />
                        Add officer
                      </Button>
                    </div>
                    {!addByGroup[drawerGroup.id] && (
                      <p className="px-1 text-xs text-slate-500">Choose an officer first.</p>
                    )}
                    {drawerAvailableOfficers.length === 0 && (
                      <p className="px-1 text-xs text-slate-500">
                        No more officers available in this region.
                      </p>
                    )}
                  </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingChoice !== null}
        title={
          pendingChoice?.kind === 'remove-member'
            ? `Remove ${pendingChoice.member.name} from ${pendingChoice.group.name}?`
            : `Transfer ${pendingChoice?.group.name || 'this group'} to another region?`
        }
        description={
          pendingChoice?.kind === 'remove-member'
            ? 'They will no longer be part of this group. You can undo this straight away.'
            : 'The group and all its officers move to the new region. Past inspection records keep their original region.'
        }
        confirmLabel={
          pendingChoice?.kind === 'remove-member' ? 'Remove from group' : 'Transfer group'
        }
        cancelLabel="Cancel"
        tone={pendingChoice?.kind === 'remove-member' ? 'danger' : 'primary'}
        onConfirm={confirmPendingChoice}
        onCancel={() => setPendingChoice(null)}
      />
    </div>
  )
}
