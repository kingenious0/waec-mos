'use client'

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { getClientSession, signOutEverywhere, SessionData } from '@/lib/auth/session'
import { ProfileModal } from '@/components/profile/ProfileModal'
import {
  PreProvisionOfficerModal,
  PreProvisionData,
} from '@/components/admin/modals/PreProvisionOfficerModal'
import { ResetPinModal } from '@/components/admin/modals/ResetPinModal'
import {
  ExamCenterModal,
  type DistrictOption,
  type ExamCenterFormPayload,
} from '@/components/admin/modals/ExamCenterModal'
import { BulkImportModal } from '@/components/admin/modals/BulkImportModal'
import {
  LogIncidentModal,
  type LogIncidentPayload,
} from '@/components/admin/modals/LogIncidentModal'
import { ConfirmDialog } from '@/components/admin/modals/ConfirmDialog'
import {
  Users,
  ShieldCheck,
  UserPlus,
  Search,
  CheckCircle2,
  X,
  Building2,
  ShieldAlert,
  Star,
  MapPin,
  Phone,
  AlertTriangle,
  Upload,
  Download,
  Battery,
  Compass,
  Shield,
  Siren,
  KeyRound,
  User,
  Settings,
  Plus,
  Pencil,
  Trash2,
  Filter,
  RefreshCw,
  MoreVertical,
  ChevronDown,
} from 'lucide-react'
import type { UserAccount } from '@/lib/db'
import type {
  FleetOfficer,
  ExamCenter,
  FleetException,
  ArrivalsSummary,
} from '@/components/admin/FleetMap'
import { officerArrivalConfirmed } from '@/components/admin/FleetMap'
import { formatRegionLabel, regionBaseName, regionKey } from '@/lib/region-name'
import { AdminSidebar } from '@/components/admin/sidebar/AdminSidebar'
import { useFeatureFlags } from '@/components/system/FeatureFlagProvider'
import { ADMIN_TAB_FLAGS } from '@/lib/feature-flags'
import { AdminTopNav } from '@/components/admin/header/AdminTopNav'
import { OfficerTelematicsDrawer } from '@/components/admin/inspector/OfficerTelematicsDrawer'
import { MobileBottomNav } from '@/components/admin/mobile/MobileBottomNav'
import { MobileTopBar } from '@/components/admin/mobile/MobileTopBar'
import { MobileOfficerCard } from '@/components/admin/directory/MobileOfficerCard'
import { RequestsPanel } from '@/components/admin/directory/RequestsPanel'
import { MobileOfficerSheet } from '@/components/admin/inspector/MobileOfficerSheet'
import { MobileCenterCard } from '@/components/admin/centers/MobileCenterCard'
import { formatGhanaPhone } from '@/lib/phone'
import { isOfficerAtCentre, effectiveRadius } from '@/lib/presence'
import {
  exportCentresJSON,
  exportCentresTXT,
  exportCentresPDF,
  normaliseCenter,
  groupByRegion,
} from '@/lib/centre-export'
import { displayName } from '@/lib/name-utils'
import {
  formatDayTime,
  formatTimeOnly,
  dayGroupLabel,
  formatDurationBetween,
  formatWaitingSince,
} from '@/lib/day-time'
import { SystemSettingsTab } from '@/components/admin/settings/SystemSettingsTab'
import { CycleResetSection } from '@/components/admin/settings/CycleResetSection'
import { HistoryPanel } from '@/components/admin/history/HistoryPanel'
import { SafetyCenter } from '@/components/admin/safety/SafetyCenter'
import { TimetablePanel } from '@/components/admin/timetable/TimetablePanel'
import {
  FieldGroupsPanel,
  type FieldGroupsToast,
} from '@/components/admin/groups/FieldGroupsPanel'
import type { NotificationItem } from '@/components/admin/notifications/NotificationsPopover'
import { subscribeToDataChanges } from '@/lib/client/data-events'
import {
  DEFAULT_SYSTEM_SETTINGS,
  parseGeofenceRadiusMeters,
  parseRefreshIntervalMs,
  parseSessionTimeoutMs,
  type SystemSettingsConfig,
} from '@/lib/settings-utils'

const FleetMap = dynamic(() => import('@/components/admin/FleetMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#090A0F] text-slate-400">
      <div className="size-8 animate-spin rounded-full border-2 border-[#1E2B7B] border-t-[#F6D300] mb-3" />
      <span className="text-xs font-mono font-semibold text-slate-400">
        INITIALIZING ASHANTI REGIONAL TELEMATICS GRID...
      </span>
    </div>
  ),
})

interface LiveIncidentRecord {
  id: string
  incidentNumber: string
  title: string
  category: string
  severity: string
  status: string
  description: string
  resolutionNotes: string
  reportedAt: string | null
  reportedTimeFormatted: string
  resolvedAt: string | null
  reportedBy: string
  reporterName: string
  reporterPhone: string
  reporterStaffId: string
  reporterBattery: number | null
  reporterLat: number | null
  reporterLng: number | null
  reporterDistance: number | null
  centerId: string | null
  centerName: string
  centerCode: string
}

interface LiveAuditLogRecord {
  id: string
  actorId: string
  actorName: string
  actorRole: string
  action: string
  entityType: string
  entityId: string
  details: Record<string, any>
  createdAt: string | null
  timeFormatted: string
  isRead?: boolean
}

/** Tag colour means something: red = act, amber = look, green = good, grey = routine. */
type AuditTone = 'crit' | 'warn' | 'ok' | 'muted'
const AUDIT_ACTION_META: Record<string, { label: string; tone: AuditTone }> = {
  SOS_TRIGGERED: { label: 'SOS', tone: 'crit' },
  GEOFENCE_BREACH: { label: 'Breach', tone: 'crit' },
  USER_REVOKED: { label: 'Access blocked', tone: 'crit' },
  NEW_DEVICE_SIGNIN: { label: 'New device sign-in', tone: 'warn' },
  LOW_BATTERY_ALERT: { label: 'Low battery', tone: 'warn' },
  CHECK_IN_LOGGED: { label: 'Check-in', tone: 'ok' },
  CHECK_OUT_LOGGED: { label: 'Check-out', tone: 'muted' },
  SOS_STAND_DOWN: { label: 'SOS stood down', tone: 'ok' },
  INCIDENT_RESOLVED: { label: 'Incident fixed', tone: 'ok' },
  INCIDENT_UPDATED: { label: 'Incident updated', tone: 'muted' },
  USER_RESTORED: { label: 'Access restored', tone: 'ok' },
  ADMIN_LOGIN: { label: 'Dashboard sign-in', tone: 'muted' },
  OFFICER_LOGIN: { label: 'Field app sign-in', tone: 'muted' },
  PASSWORD_ROTATED: { label: 'PIN changed', tone: 'muted' },
  PROFILE_UPDATED: { label: 'Profile updated', tone: 'muted' },
}
function auditActionMeta(action: string): { label: string; tone: AuditTone } {
  if (AUDIT_ACTION_META[action]) return AUDIT_ACTION_META[action]
  const label = action.toLowerCase().replace(/_/g, ' ')
  return { label: label.charAt(0).toUpperCase() + label.slice(1), tone: 'muted' }
}
const ATTENTION_ACTIONS = new Set([
  'SOS_TRIGGERED',
  'GEOFENCE_BREACH',
  'USER_REVOKED',
  'NEW_DEVICE_SIGNIN',
  'LOW_BATTERY_ALERT',
])
const CHECKIN_ACTIONS = new Set(['CHECK_IN_LOGGED', 'CHECK_OUT_LOGGED'])
const SIGNIN_ACTIONS = new Set(['ADMIN_LOGIN', 'OFFICER_LOGIN', 'NEW_DEVICE_SIGNIN'])
type ActivityFilter = 'attention' | 'all' | 'checkins' | 'signins'

/** Renders the one-line summary for an audit row. */
function auditMessage(log: LiveAuditLogRecord): string {
  const actor = displayName(log.actorName)
  if (log.action === 'CHECK_IN_LOGGED' && typeof log.details?.distanceMeters === 'number') {
    const center = log.details?.centerName || 'the assigned centre'
    return `${actor} checked in at ${center} · ${Math.round(log.details.distanceMeters)} m`
  }
  const raw = typeof log.details?.message === 'string' ? (log.details.message as string) : ''
  if (raw) {
    let msg = raw
      .replace(/Command Console/g, 'the dashboard')
      .replace(/field portal/gi, 'the field app')
    if (log.actorName && msg.startsWith(log.actorName)) {
      msg = actor + msg.slice(log.actorName.length)
    }
    return msg
  }
  return `${actor} — ${auditActionMeta(log.action).label}`
}

export default function AdminPage() {
  const router = useRouter()
  const { isEnabled: flagEnabled } = useFeatureFlags()
  const [session, setSession] = useState<SessionData | null>(null)

  const [activeTab, setActiveTab] = useState<
    | 'map'
    | 'directory'
    | 'centers'
    | 'incidents'
    | 'settings'
    | 'safety'
    | 'timetable'
    | 'groups'
    | 'history'
  >('map')

  // If the developer publishes a module off while an admin is sitting on its
  // tab, move them to Officers (always available) instead of a dead screen.
  useEffect(() => {
    const flagKey = ADMIN_TAB_FLAGS[activeTab]
    if (flagKey && !flagEnabled(flagKey)) {
      setActiveTab('directory')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, flagEnabled])

  // Live dashboard state
  const [examCenters, setExamCenters] = useState<ExamCenter[]>([])
  const [districts, setDistricts] = useState<DistrictOption[]>([])
  const [fleetOfficers, setFleetOfficers] = useState<FleetOfficer[]>([])
  const [fleetSummary, setFleetSummary] = useState<ArrivalsSummary | null>(null)
  const [fleetExceptions, setFleetExceptions] = useState<FleetException[]>([])
  const [sosAlarmArmed, setSosAlarmArmed] = useState(false)

  useEffect(() => {
    // Set by the explicit sign-in checkbox; never auto-armed by default.
    try {
      setSosAlarmArmed(window.localStorage.getItem('waec-sos-alarm') === 'on')
    } catch {
      // No storage — the top-bar toggle still works for this session.
    }
  }, [])
  const [selectedOfficer, setSelectedOfficer] = useState<FleetOfficer | null>(null)
  const [officers, setOfficers] = useState<UserAccount[]>([])
  const [incidents, setIncidents] = useState<LiveIncidentRecord[]>([])
  const [auditLogs, setAuditLogs] = useState<LiveAuditLogRecord[]>([])
  const [incidentSummary, setIncidentSummary] = useState({
    activeSosCount: 0,
    openIncidentsCount: 0,
    totalIncidents: 0,
    breachCount: 0,
  })
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [notificationsUnreadCount, setNotificationsUnreadCount] = useState(0)
  const [systemSettings, setSystemSettings] =
    useState<SystemSettingsConfig>(DEFAULT_SYSTEM_SETTINGS)
  const [isLoadingLive, setIsLoadingLive] = useState<boolean>(true)

  // Map, Search & Filter States
  const [focusTarget, setFocusTarget] = useState<{
    lat: number
    lng: number
    zoom?: number
  } | null>(null)
  const [rosterSearch, setRosterSearch] = useState('')
  const [directorySearch, setDirectorySearch] = useState('')
  const [directoryFilter, setDirectoryFilter] = useState<'all' | 'active' | 'revoked' | 'nocentre'>(
    'all',
  )
  const [incidentFilter, setIncidentFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL')
  const [showAllActivity, setShowAllActivity] = useState(false)
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('attention')
  const [incidentsExpanded, setIncidentsExpanded] = useState(false)
  const [auditOfficerFilterId, setAuditOfficerFilterId] = useState<string | null>(null)

  // Responsive Layout & Feedback
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
  const [mapStatusFilter, setMapStatusFilter] = useState<'all' | 'onsite' | 'enroute' | 'sos'>(
    'all',
  )
  // Map region switcher: 'ALL' (nationwide) or a region base name ("Ashanti").
  const [selectedMapRegion, setSelectedMapRegion] = useState<string>('ALL')
  const [sheetSnap, setSheetSnap] = useState<'peek' | 'half' | 'full'>('peek')
  const [feedback, setFeedback] = useState('')
  const [feedbackAction, setFeedbackAction] = useState<FieldGroupsToast['action'] | null>(null)
  const [feedbackStamp, setFeedbackStamp] = useState(0)

  const showToast = useCallback((toast: FieldGroupsToast) => {
    setFeedback(toast.message)
    setFeedbackAction(toast.action || null)
    // A repeated message must still restart its timer.
    setFeedbackStamp((stamp) => stamp + 1)
  }, [])

  // One clear gesture to arm or silence the SOS alarm tone. It lives in the
  // top bar (with the alerts bell), never floating over the live map.
  const toggleSosAlarm = useCallback(() => {
    const next = !sosAlarmArmed
    setSosAlarmArmed(next)
    try {
      window.localStorage.setItem('waec-sos-alarm', next ? 'on' : 'off')
    } catch {
      // Session-only is fine.
    }
    setFeedback(
      next
        ? 'SOS alarm on. You will hear a loud tone when an officer calls for help.'
        : 'SOS alarm silenced. New SOS alerts stay visual only.',
    )
  }, [sosAlarmArmed])

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showResetPinModal, setShowResetPinModal] = useState<UserAccount | null>(null)
  const [inspectedOfficer, setInspectedOfficer] = useState<UserAccount | null>(null)
  const [centerModalState, setCenterModalState] = useState<{
    mode: 'create' | 'edit'
    center?: ExamCenter
  } | null>(null)
  const [showLogIncidentModal, setShowLogIncidentModal] = useState(false)
  const [centerToDelete, setCenterToDelete] = useState<ExamCenter | null>(null)
  const [officerToDelete, setOfficerToDelete] = useState<UserAccount | null>(null)
  const [openActionsOfficerId, setOpenActionsOfficerId] = useState<string | null>(null)
  const [openCentreMenuId, setOpenCentreMenuId] = useState<string | null>(null)
  const [revokingOfficer, setRevokingOfficer] = useState<UserAccount | null>(null)
  const [undoBlock, setUndoBlock] = useState<UserAccount | null>(null)
  const [isDeletingRecord, setIsDeletingRecord] = useState(false)
  const [centerSearchQuery, setCenterSearchQuery] = useState('')
  const [centerRegionFilter, setCenterRegionFilter] = useState('ALL')
  const [centerDistrictFilter, setCenterDistrictFilter] = useState('ALL')
  const [centerStatusFilter, setCenterStatusFilter] = useState<'ALL' | 'NEEDS_PIN'>('ALL')
  const [showImportModal, setShowImportModal] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exportMode, setExportMode] = useState<'ALL' | 'FILTERED'>('FILTERED')
  const [selectedCenterIds, setSelectedCenterIds] = useState<Set<string>>(new Set())
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)

  // Close the export dropdown when clicking anywhere outside it.
  useEffect(() => {
    if (!exportMenuOpen) return
    const close = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('[data-export-menu]')) setExportMenuOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [exportMenuOpen])

  const prevSosCountRef = useRef(0)
  const seenExceptionsRef = useRef<Set<string> | null>(null)

  const activeTabTitle = useMemo(() => {
    switch (activeTab) {
      case 'map':
        return 'Live map'
      case 'directory':
        return 'Officers'
      case 'centers':
        return 'Exam Centres'
      case 'incidents':
        return 'Incidents'
      case 'settings':
        return 'Settings'
      case 'safety':
        return 'Safety centre'
      case 'timetable':
        return 'Examination timetable'
      case 'groups':
        return 'Field groups'
      case 'history':
        return 'History & Audit Trail'
      default:
        return 'Live map'
    }
  }, [activeTab])

  const playCommandSosTone = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(780, ctx.currentTime)
      osc.frequency.setValueAtTime(540, ctx.currentTime + 0.18)
      osc.frequency.setValueAtTime(780, ctx.currentTime + 0.36)
      gain.gain.setValueAtTime(0.12, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.6)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.6)
    } catch {
      // Autoplay blocked until user gesture
    }
  }, [])

  const loadDashboardData = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoadingLive(true)
      try {
        const [centersRes, fleetRes, officersRes, incidentsRes, notifRes, settingsRes] =
          await Promise.all([
            fetch('/api/centers'),
            fetch('/api/fleet'),
            fetch('/api/officers'),
            fetch('/api/incidents'),
            fetch('/api/notifications'),
            fetch('/api/settings'),
          ])

        const [centersData, fleetData, officersData, incidentsData, notifData, settingsData] =
          await Promise.all([
            centersRes.json(),
            fleetRes.json(),
            officersRes.json(),
            incidentsRes.json(),
            notifRes.json(),
            settingsRes.json(),
          ])

        if (centersData.centers) {
          setExamCenters(centersData.centers)
        }
        if (centersData.districts) {
          setDistricts(centersData.districts)
        }

        if (fleetData.officers) {
          const nextFleet: FleetOfficer[] = fleetData.officers
          setFleetOfficers(nextFleet)
          setFleetSummary(fleetData.summary || null)
          const nextExceptions: FleetException[] = Array.isArray(fleetData.exceptions)
            ? fleetData.exceptions
            : []
          const exceptionKeys = new Set(
            nextExceptions.map((ex) => `${ex.officerId}|${ex.kind}|${ex.message}`),
          )
          const seen = seenExceptionsRef.current
          if (seen === null) {
            // First load is the baseline — don't shout about history.
            seenExceptionsRef.current = exceptionKeys
          } else {
            const fresh = nextExceptions.find(
              (ex) => !seen.has(`${ex.officerId}|${ex.kind}|${ex.message}`),
            )
            // Quiet, exception-only notice. No sound here; only SOS uses the alarm.
            if (fresh) setFeedback(`Needs attention: ${fresh.message}`)
            seenExceptionsRef.current = exceptionKeys
          }
          setFleetExceptions(nextExceptions)
          setSelectedOfficer((prev) => {
            if (prev) {
              return nextFleet.find((o) => o.id === prev.id) || null
            }
            // Do NOT auto-open the officer card — the map is the primary surface.
            // It opens only when the user taps an officer marker or picks one from a list.
            return null
          })
        }

        if (officersData.officers) {
          setOfficers(officersData.officers)
        }

        if (incidentsData.incidents) {
          setIncidents(incidentsData.incidents)
        }
        if (incidentsData.auditLogs) {
          setAuditLogs(incidentsData.auditLogs)
        }
        if (incidentsData.summary) {
          setIncidentSummary(incidentsData.summary)
          const nextSos = incidentsData.summary.activeSosCount || 0
          // Loud alarm only after this controller explicitly turns it on.
          // Browser autoplay rules require a real gesture anyway.
          if (nextSos > prevSosCountRef.current && sosAlarmArmed) {
            playCommandSosTone()
          }
          prevSosCountRef.current = nextSos
        }

        if (notifData.notifications) {
          setNotifications(notifData.notifications)
          setNotificationsUnreadCount(notifData.unreadCount || 0)
        }

        if (settingsData.settings) {
          setSystemSettings(settingsData.settings)
        }
      } catch (err) {
        console.error('Failed to load live dashboard data from Neon:', err)
      } finally {
        if (!silent) setIsLoadingLive(false)
      }
    },
    [playCommandSosTone, sosAlarmArmed],
  )

  // Check auth session & perform initial fetch
  useEffect(() => {
    getClientSession().then((s) => {
      if (!s) {
        router.push('/login')
        return
      }
      if (
        !['ADMIN', 'SUPER_ADMIN', 'REGIONAL_COORD', 'SUPERVISOR'].includes(
          String(s.role || '').toUpperCase(),
        )
      ) {
        router.push('/field')
        return
      }
      if ((s as any).mustChangePassword) {
        router.replace('/choose-pin')
        return
      }
      setSession(s)
      loadDashboardData(false)
    })
  }, [router, loadDashboardData])

  // Background polling interval driven by DB locationRefreshInterval
  const pollIntervalMs = useMemo(
    () => parseRefreshIntervalMs(systemSettings.locationRefreshInterval),
    [systemSettings.locationRefreshInterval],
  )

  useEffect(() => {
    if (!session) return
    const timer = setInterval(() => {
      loadDashboardData(true)
    }, pollIntervalMs)
    return () => clearInterval(timer)
  }, [session, pollIntervalMs, loadDashboardData])

  // A school-assignment toast with Undo stays for 6s; ordinary feedback for 5s.
  useEffect(() => {
    if (!feedback) return
    const t = setTimeout(() => {
      setFeedback('')
      setFeedbackAction(null)
    }, feedbackAction ? 6000 : 5000)
    return () => clearTimeout(t)
  }, [feedback, feedbackAction, feedbackStamp])

  // A completed school change touches the group, live map and officer plan.
  // Every data owner refetches from the database on this one quiet signal.
  useEffect(() => {
    if (!session) return
    return subscribeToDataChanges(() => {
      void loadDashboardData(true)
    })
  }, [session, loadDashboardData])

  const handleSignOut = useCallback(() => {
    signOutEverywhere().finally(() => {
      router.push('/login')
    })
  }, [router])

  // Inactivity timeout enforcement from DB sessionTimeout setting
  useEffect(() => {
    if (!session) return
    const timeoutMs = parseSessionTimeoutMs(systemSettings.sessionTimeout)
    if (!timeoutMs) return

    let timeoutId: NodeJS.Timeout
    const resetTimer = () => {
      clearTimeout(timeoutId)
      timeoutId = setTimeout(() => {
        signOutEverywhere().finally(() => {
          router.push('/login')
        })
      }, timeoutMs)
    }

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll']
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }))
    resetTimer()

    return () => {
      clearTimeout(timeoutId)
      events.forEach((ev) => window.removeEventListener(ev, resetTimer))
    }
  }, [session, systemSettings.sessionTimeout, router])

  // Computed live metrics
  const deployedMonitorsCount = fleetOfficers.length
  const activeSosCount = fleetOfficers.filter((o) => o.status === 'SOS').length
  const centresNeedingAttention = useMemo(
    () => examCenters.filter((c) => (c.openIncidentsCount || 0) > 0).length,
    [examCenters],
  )
  const assignedOfficerCount = useMemo(
    () => examCenters.reduce((acc, c) => acc + (c.totalMonitors || 0), 0),
    [examCenters],
  )
  const officersAtCentreByCode = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const o of fleetOfficers) {
      if (!isOfficerAtCentre(o)) continue
      const code = o.centerCode || ''
      if (!code) continue
      counts[code] = (counts[code] || 0) + 1
    }
    return counts
  }, [fleetOfficers])
  // "At the centre" counts only officers with a fresh update (<5 min) inside
  // the check-in area — the same rule the map and Officers page use.
  const verifiedOnSiteCount = fleetOfficers.filter(isOfficerAtCentre).length

  const unresolvedIncidents = useMemo(
    () => incidents.filter((i) => !['RESOLVED', 'CLOSED'].includes(i.status)),
    [incidents],
  )
  const criticalSosIncidents = useMemo(
    () => unresolvedIncidents.filter((i) => i.severity === 'CRITICAL' || i.category === 'SOS'),
    [unresolvedIncidents],
  )
  const safeCentersCount = useMemo(
    () => examCenters.filter((c) => (c.openIncidentsCount || 0) === 0).length,
    [examCenters],
  )

  const centerNeedsPin = (c: ExamCenter) => Number(c.lat) === 0 && Number(c.lng) === 0

  const statusLabelForVerification = (v: string | undefined): string => {
    switch (v) {
      case 'verified':
        return 'Verified'
      case 'provisional':
        return 'Provisional'
      case 'unverified':
        return 'Unverified'
      default:
        return 'Unverified'
    }
  }

  // Region options for the centres filter — derived from the loaded centres,
  // labelled cleanly ("Ashanti Region") and matched by normalised key so
  // "Ashanti" and "Ashanti Region" rows count as one region.
  const centerRegionOptions = useMemo(() => {
    const counts = new Map<string, { value: string; label: string; count: number }>()
    for (const c of examCenters) {
      const base = regionBaseName(c.regionName)
      if (!base) continue
      const key = base.toLowerCase()
      const current = counts.get(key)
      if (current) current.count++
      else counts.set(key, { value: base, label: formatRegionLabel(base), count: 1 })
    }
    return [...counts.values()].sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label),
    )
  }, [examCenters])

  // Districts offered in the dropdown: the full list normally, narrowed to
  // the selected region's districts (from its centres) when a region is picked.
  const centerDistrictOptions = useMemo(() => {
    if (centerRegionFilter === 'ALL') return districts
    const seen = new Map<string, DistrictOption>()
    for (const c of examCenters) {
      if (!c.districtId || regionKey(c.regionName) !== regionKey(centerRegionFilter)) continue
      if (!seen.has(c.districtId)) {
        seen.set(c.districtId, {
          id: c.districtId,
          name: c.districtName || c.districtId,
          code: '',
          regionId: '',
        })
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [centerRegionFilter, districts, examCenters])

  const filteredCenters = useMemo(() => {
    let list = examCenters
    if (centerRegionFilter !== 'ALL') {
      list = list.filter((c) => regionKey(c.regionName) === regionKey(centerRegionFilter))
    }
    if (centerDistrictFilter !== 'ALL') {
      list = list.filter((c) => c.districtId === centerDistrictFilter)
    }
    if (centerStatusFilter === 'NEEDS_PIN') {
      list = list.filter(centerNeedsPin)
    }
    const q = centerSearchQuery.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.code || '').toLowerCase().includes(q) ||
          (c.districtName && c.districtName.toLowerCase().includes(q)) ||
          (c.regionName && c.regionName.toLowerCase().includes(q)),
      )
    }
    return list
  }, [
    examCenters,
    centerRegionFilter,
    centerDistrictFilter,
    centerStatusFilter,
    centerSearchQuery,
  ])

  // Hierarchical drill-down for the centres list: Region -> District -> School.
  const groupedCenters = useMemo(() => {
    const sorted = [...filteredCenters].sort((a, b) => {
      const ra = formatRegionLabel(a.regionName || '')
      const rb = formatRegionLabel(b.regionName || '')
      if (ra !== rb) return ra.localeCompare(rb)
      const da = a.districtName || ''
      const dbName = b.districtName || ''
      if (da !== dbName) return da.localeCompare(dbName)
      return a.name.localeCompare(b.name)
    })
    const regions: Array<{
      label: string
      count: number
      districts: Array<{
        name: string
        entries: Array<{ center: ExamCenter; index: number }>
      }>
    }> = []
    sorted.forEach((center, index) => {
      const regionLabel = formatRegionLabel(center.regionName || '') || 'No region set'
      const districtName = center.districtName || 'No district set'
      let regionGroup = regions.find((r) => r.label === regionLabel)
      if (!regionGroup) {
        regionGroup = { label: regionLabel, count: 0, districts: [] }
        regions.push(regionGroup)
      }
      regionGroup.count++
      let districtGroup = regionGroup.districts.find((d) => d.name === districtName)
      if (!districtGroup) {
        districtGroup = { name: districtName, entries: [] }
        regionGroup.districts.push(districtGroup)
      }
      districtGroup.entries.push({ center, index })
    })
    return regions
  }, [filteredCenters])

  const totalCriticalSosCount = Math.max(activeSosCount, criticalSosIncidents.length)
  const defaultRadiusMeters = parseGeofenceRadiusMeters(systemSettings.geofenceRadius)

  // Interactive Handlers
  const handleCallOfficer = (phone: string) => {
    if (!phone) {
      setFeedback('Unable to initiate call: no phone number registered for officer.')
      return
    }
    window.open(`tel:${phone}`)
    setFeedback(`Initiating voice communication line with ${phone}...`)
  }

  const handleNavigate = (lat: number, lng: number) => {
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_blank')
    setFeedback(`Opened tactical route navigation to ${lat.toFixed(4)}, ${lng.toFixed(4)}`)
  }

  // Centre correction: move an officer to a different school for today.
  const handleChangeOfficerSchool = async (officer: FleetOfficer, centerId: string) => {
    try {
      const res = await fetch('/api/field/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ centerId, officerId: officer.id }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        setFeedback(data?.error || 'Could not change today’s school.')
        return
      }
      const schoolName = examCenters.find((c) => c.id === centerId)?.name || 'the new school'
      setFeedback(`${officer.name} moved to ${schoolName} for today.`)
      await loadDashboardData(true)
    } catch {
      setFeedback('Could not change today’s school. Check your connection and try again.')
    }
  }

  // Rare on-request proof: HQ asks for one watermarked photo with a fixed reason.
  const handleRequestPhoto = async (officer: FleetOfficer, reason: string) => {
    try {
      const res = await fetch('/api/field/photo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'request', officerId: officer.id, reason }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFeedback(data?.error || 'Could not ask for the photo.')
        return
      }
      setFeedback(
        data?.alreadyPending
          ? `${officer.name} already has a photo request waiting.`
          : `Photo request sent to ${officer.name}.`,
      )
    } catch {
      setFeedback('Could not ask for the photo. Check your connection and try again.')
    }
  }

  const handleFocusOfficer = (officerId?: string) => {
    const target = officerId
      ? fleetOfficers.find((o) => o.id === officerId)
      : fleetOfficers.find((o) => o.status === 'SOS') || fleetOfficers[0]

    setActiveTab('map')
    if (target) {
      setSelectedOfficer(target)
      setFocusTarget({ lat: target.lat, lng: target.lng, zoom: 16 })
      setFeedback(`Focused telematics map on ${target.name} (${target.assignedCenter})`)
    }
  }

  const handleFocusIncidentLocation = (inc: LiveIncidentRecord) => {
    const matchedOfficer = fleetOfficers.find((o) => o.id === inc.reportedBy)
    const matchedCenter = examCenters.find(
      (c) => (c.code && inc.centerCode && c.code === inc.centerCode) || c.name === inc.centerName,
    )
    setActiveTab('map')
    if (matchedOfficer) {
      setSelectedOfficer(matchedOfficer)
      setFocusTarget({ lat: matchedOfficer.lat, lng: matchedOfficer.lng, zoom: 16 })
      setFeedback(`Focused map on ${matchedOfficer.name} (${inc.incidentNumber})`)
    } else if (inc.reporterLat && inc.reporterLng) {
      setFocusTarget({ lat: inc.reporterLat, lng: inc.reporterLng, zoom: 16 })
      setFeedback(`Focused map on incident ${inc.incidentNumber}`)
    } else if (matchedCenter) {
      setFocusTarget({ lat: matchedCenter.lat, lng: matchedCenter.lng, zoom: 16 })
      setFeedback(`Focused map on ${matchedCenter.name}`)
    }
  }

  const handleCenterFocus = (center: ExamCenter) => {
    setActiveTab('map')
    setFocusTarget({ lat: center.lat, lng: center.lng, zoom: 16 })
    setFeedback(`Showing ${center.name} on the live map`)
  }

  const [blockAccountTarget, setBlockAccountTarget] = useState<{
    actorId: string
    name: string
    logId: string
  } | null>(null)
  const [blockAccountBusy, setBlockAccountBusy] = useState(false)

  const runSecurityReview = async (input: {
    action: 'it_was_me' | 'block'
    targetUserId: string
    name: string
    logId: string
  }) => {
    try {
      const res = await fetch('/api/security/oddities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: input.action, targetUserId: input.targetUserId }),
      })
      if (!res.ok) throw new Error()
      // The row is now resolved — mark it read so it leaves "Needs attention".
      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sourceType: 'audit', sourceId: input.logId }),
      }).catch(() => {})
      setFeedback(
        input.action === 'block'
          ? `${input.name}'s account blocked. Restore anytime from the Officers page.`
          : `${input.name} confirmed — removed from Needs attention.`,
      )
      loadDashboardData(true)
      return true
    } catch {
      setFeedback('Could not update. Try again.')
      return false
    }
  }

  /** The new-device sign-in row action. "It was them" is safe and runs directly;
   * blocking goes through the in-app ConfirmDialog (never a native popup). */
  const handleSecurityReview = async (log: LiveAuditLogRecord, action: 'it_was_me' | 'block') => {
    const name = displayName(log.actorName)
    if (!log.actorId) {
      setFeedback('No account is linked to this sign-in.')
      return
    }
    if (action === 'block') {
      setBlockAccountTarget({ actorId: log.actorId, name, logId: log.id })
      return
    }
    await runSecurityReview({ action: 'it_was_me', targetUserId: log.actorId, name, logId: log.id })
  }

  const handleMarkAllNotificationsRead = async () => {
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'MARK_ALL_READ' }),
      })
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
        setNotificationsUnreadCount(0)
      }
    } catch {
      setFeedback('Failed to update notification read status.')
    }
  }

  // Personnel Mutations
  const handlePreProvisionOfficer = async (data: PreProvisionData) => {
    try {
      const res = await fetch('/api/officers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.name,
          staffId: data.staffId || `WAEC-${Math.floor(1000 + Math.random() * 9000)}`,
          phone: data.phone,
          pin: data.pin,
          region: data.region,
          group: data.group,
          isGroupLeader: data.isGroupLeader,
          assignedCenter: data.centerName,
          assignedCenterCode: data.centerCode,
          actorId: session?.userId,
          actorName: session?.name,
        }),
      })

      if (res.ok) {
        setFeedback(`Officer ${data.name} registered in ${data.group}`)
        setShowCreateModal(false)
        loadDashboardData(true)
      } else {
        const err = await res.json().catch(() => ({}))
        setFeedback(`Error: ${err.error || 'Failed to create officer account'}`)
      }
    } catch {
      setFeedback('Error registering officer account.')
    }
  }

  const handleToggleStatus = async (officer: UserAccount) => {
    const newStatus = officer.status === 'ACTIVE' ? 'REVOKED' : 'ACTIVE'
    try {
      const res = await fetch('/api/officers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: officer.id,
          status: newStatus,
          actorId: session?.userId,
          actorName: session?.name,
        }),
      })

      if (res.ok) {
        setFeedback(`Security status for ${officer.name} updated to ${newStatus}`)
        loadDashboardData(true)
        if (newStatus === 'REVOKED') setUndoBlock(officer)
      } else {
        const err = await res.json().catch(() => ({}))
        setFeedback(`Failed to update status: ${err.error || 'Server error'}`)
      }
    } catch {
      setFeedback('Failed to update officer status.')
    }
  }

  // Auto-dismiss the Block undo toast after 6 seconds
  useEffect(() => {
    if (!undoBlock) return
    const t = setTimeout(() => setUndoBlock(null), 6000)
    return () => clearTimeout(t)
  }, [undoBlock])

  // Block is destructive (it locks the officer out) → requires a confirm.
  // Restoring access is not destructive, so it happens immediately.
  const handleToggleStatusGuarded = (officer: UserAccount) => {
    if (officer.status === 'ACTIVE') {
      setRevokingOfficer(officer)
    } else {
      handleToggleStatus(officer)
    }
  }

  const handleSaveResetPin = async (officerId: string, newPin: string) => {
    try {
      const res = await fetch('/api/officers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: officerId,
          pin: newPin,
          actorId: session?.userId,
          actorName: session?.name,
        }),
      })

      if (res.ok) {
        setFeedback(`PIN reset successfully to ${newPin}`)
        setShowResetPinModal(null)
        loadDashboardData(true)
      } else {
        const err = await res.json().catch(() => ({}))
        setFeedback(`Failed to reset officer PIN: ${err.error || 'Server error'}`)
      }
    } catch {
      setFeedback('Failed to reset officer PIN.')
    }
  }

  const handleSaveOfficerProfile = async (updated: Partial<SessionData>): Promise<boolean> => {
    if (!inspectedOfficer) return false
    const res = await fetch('/api/officers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: inspectedOfficer.id,
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        pin: updated.pin,
        photo: updated.photo,
        bio: updated.bio,
        actorId: session?.userId,
        actorName: session?.name,
      }),
    })

    const errData = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(errData.error || 'Failed to save officer profile')
    }

    setFeedback(
      `Profile for ${updated.name || inspectedOfficer.name} saved to database`,
    )
    setInspectedOfficer(null)
    loadDashboardData(true)
    return true
  }

  const handleDeleteCenterConfirm = async () => {
    if (!centerToDelete) return
    setIsDeletingRecord(true)
    try {
      const res = await fetch(
        `/api/centers?id=${encodeURIComponent(
          centerToDelete.id || '',
        )}&actorId=${encodeURIComponent(session?.userId || '')}&actorName=${encodeURIComponent(
          session?.name || '',
        )}`,
        {
          method: 'DELETE',
        },
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFeedback(`Failed to delete centre: ${data.error || 'Server error'}`)
        return
      }
      setFeedback(`Centre ${centerToDelete.name} deleted`)
      setCenterToDelete(null)
      loadDashboardData(true)
    } catch {
      setFeedback('Failed to connect to central registry.')
    } finally {
      setIsDeletingRecord(false)
    }
  }

  const handleDeleteOfficerConfirm = async () => {
    if (!officerToDelete) return
    setIsDeletingRecord(true)
    try {
      const res = await fetch(
        `/api/officers?id=${encodeURIComponent(officerToDelete.id)}&actorId=${encodeURIComponent(
          session?.userId || '',
        )}&actorName=${encodeURIComponent(session?.name || '')}`,
        {
          method: 'DELETE',
        },
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFeedback(`Failed to delete officer: ${data.error || 'Server error'}`)
        return
      }
      setFeedback(`Officer ${officerToDelete.name} deleted`)
      setOfficerToDelete(null)
      loadDashboardData(true)
    } catch {
      setFeedback('Failed to connect to central registry.')
    } finally {
      setIsDeletingRecord(false)
    }
  }

  // Center Create / Edit
  const handleSaveExamCenter = async (payload: ExamCenterFormPayload) => {
    const isEdit = Boolean(payload.id)
    const res = await fetch('/api/centers', {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        actorId: session?.userId,
        actorName: session?.name,
      }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save examination centre')
    }

    setFeedback(
      isEdit
        ? `Updated check-in area and centre configuration for ${payload.name}`
        : `Registered new examination centre ${payload.name}${payload.code ? ` (${payload.code})` : ''}`,
    )
    loadDashboardData(true)
  }

  // Export handlers
  const centresForExport = useMemo(() => {
    return exportMode === 'ALL' ? examCenters : filteredCenters
  }, [examCenters, filteredCenters, exportMode])

  const handleExportJSON = () => {
    exportCentresJSON(centresForExport)
    setExportMenuOpen(false)
    setFeedback('Exported centres to JSON')
  }

  const handleExportTXT = () => {
    exportCentresTXT(centresForExport)
    setExportMenuOpen(false)
    setFeedback('Exported centres to TXT')
  }

  const handleExportPDF = async () => {
    setExportMenuOpen(false)
    try {
      await exportCentresPDF(centresForExport)
      setFeedback('Exported centres to PDF')
    } catch {
      setFeedback('PDF export failed')
    }
  }

  const toggleSelectCenter = (id: string) => {
    setSelectedCenterIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const visibleCenterIds = useMemo(
    () => filteredCenters.map((c) => c.id).filter((id): id is string => Boolean(id)),
    [filteredCenters],
  )
  const allVisibleCentersSelected =
    visibleCenterIds.length > 0 && visibleCenterIds.every((id) => selectedCenterIds.has(id))
  const someVisibleCentersSelected = visibleCenterIds.some((id) => selectedCenterIds.has(id))

  const toggleSelectAllVisibleCenters = () => {
    setSelectedCenterIds((prev) => {
      const next = new Set(prev)
      if (allVisibleCentersSelected) {
        for (const id of visibleCenterIds) next.delete(id)
      } else {
        for (const id of visibleCenterIds) next.add(id)
      }
      return next
    })
  }

  const handleBulkDeleteCenters = async () => {
    const ids = Array.from(selectedCenterIds)
    if (ids.length === 0) return
    setIsBulkDeleting(true)
    try {
      const res = await fetch('/api/centers', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Failed to delete centres')
      setFeedback(data?.message || `${ids.length} examination centre(s) deleted`)
      setSelectedCenterIds(new Set())
      setShowBulkDeleteConfirm(false)
      loadDashboardData(true)
    } catch (err: any) {
      setFeedback(err?.message || 'Failed to delete examination centres')
    } finally {
      setIsBulkDeleting(false)
    }
  }

  // Incident Create / Update Workflow
  const handleCreateIncident = async (payload: LogIncidentPayload) => {
    const res = await fetch('/api/incidents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.error || 'Failed to log incident')
    }

    setFeedback(`Incident logged successfully (${data.incident?.incidentNumber || 'Saved'})`)
    loadDashboardData(true)
  }

  const handleUpdateIncidentStatus = async (
    incidentId: string,
    nextStatus: 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED',
  ) => {
    try {
      const res = await fetch('/api/incidents', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: incidentId,
          status: nextStatus,
          resolutionNotes:
            nextStatus === 'RESOLVED' || nextStatus === 'CLOSED'
              ? `Cleared by ${session?.name || 'HQ Command'}`
              : `Status transitioned to ${nextStatus} by ${session?.name || 'HQ Command'}`,
          actorId: session?.userId,
          actorName: session?.name,
        }),
      })

      if (res.ok) {
        setFeedback(`Incident status updated to ${nextStatus}`)
        loadDashboardData(true)
      } else {
        const err = await res.json().catch(() => ({}))
        setFeedback(`Failed to update incident: ${err.error || 'Server error'}`)
      }
    } catch {
      setFeedback('Failed to update incident status.')
    }
  }

  // --- Map region switcher -------------------------------------------------
  // Regional coordinators/supervisors are locked to their own region; national
  // admins (ADMIN / SUPER_ADMIN) can switch between all regions.
  const regionLocked = ['REGIONAL_COORD', 'SUPERVISOR'].includes(
    String(session?.role || '').toUpperCase(),
  )
  const effectiveMapRegion = regionLocked
    ? regionBaseName(session?.region) || 'ALL'
    : selectedMapRegion
  const effectiveRegionKey = effectiveMapRegion === 'ALL' ? '' : regionKey(effectiveMapRegion)

  // Every region present in the loaded centres, with its centre count.
  const mapRegionOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>()
    for (const c of examCenters) {
      const base = regionBaseName(c.regionName)
      if (!base) continue
      const key = base.toLowerCase()
      const current = counts.get(key)
      if (current) current.count++
      else counts.set(key, { label: formatRegionLabel(base), count: 1 })
    }
    return [...counts.values()].sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label),
    )
  }, [examCenters])

  // Centres shown on the map follow the switcher.
  const mapCenters = useMemo(
    () =>
      effectiveRegionKey
        ? examCenters.filter((c) => regionKey(c.regionName) === effectiveRegionKey)
        : examCenters,
    [examCenters, effectiveRegionKey],
  )

  // An officer's region comes from the centre they serve (by code, else name).
  const centreByCode = useMemo(() => {
    const map = new Map<string, ExamCenter>()
    for (const c of examCenters) if (c.code) map.set(c.code, c)
    return map
  }, [examCenters])
  const centreByName = useMemo(() => {
    const map = new Map<string, ExamCenter>()
    for (const c of examCenters) if (c.name) map.set(c.name.trim().toLowerCase(), c)
    return map
  }, [examCenters])
  const officerRegionKey = useCallback(
    (off: FleetOfficer): string => {
      const centre =
        (off.centerCode ? centreByCode.get(off.centerCode) : undefined) ||
        centreByName.get((off.assignedCenter || '').trim().toLowerCase()) ||
        (off.plannedSchool
          ? centreByName.get(off.plannedSchool.trim().toLowerCase())
          : undefined)
      return centre ? regionKey(centre.regionName) : ''
    },
    [centreByCode, centreByName],
  )

  // Arrivals totals for the map pill: server whole-fleet numbers normally,
  // recomputed for the selected region when the switcher narrows the map.
  const mapSummary: ArrivalsSummary | null = useMemo(() => {
    if (!effectiveRegionKey) return fleetSummary
    const list = fleetOfficers.filter((o) => officerRegionKey(o) === effectiveRegionKey)
    return {
      assigned: list.length,
      arrived: list.filter((o) => Boolean(o.todayArrival)).length,
      confirmed: list.filter((o) => Boolean(o.todayArrival) && officerArrivalConfirmed(o))
        .length,
      unconfirmed: list.filter(
        (o) => Boolean(o.todayArrival) && !officerArrivalConfirmed(o),
      ).length,
      enRoute: list.filter((o) => !isOfficerAtCentre(o) && o.status !== 'SOS').length,
    }
  }, [effectiveRegionKey, fleetOfficers, fleetSummary, officerRegionKey])

  // Exception lines follow the same region scope as the map.
  const mapExceptions = useMemo(() => {
    if (!effectiveRegionKey) return fleetExceptions
    const regionByOfficer = new Map(fleetOfficers.map((o) => [o.id, officerRegionKey(o)]))
    return fleetExceptions.filter((ex) => regionByOfficer.get(ex.officerId) === effectiveRegionKey)
  }, [effectiveRegionKey, fleetExceptions, fleetOfficers, officerRegionKey])

  // Filters
  const filteredFleetOfficers = useMemo(() => {
    const inRegion = effectiveRegionKey
      ? fleetOfficers.filter((o) => officerRegionKey(o) === effectiveRegionKey)
      : fleetOfficers
    const query = rosterSearch.toLowerCase()
    if (!query) return inRegion
    return inRegion.filter(
      (off) =>
        off.name.toLowerCase().includes(query) ||
        off.assignedCenter.toLowerCase().includes(query) ||
        off.group.toLowerCase().includes(query) ||
        off.staffId.toLowerCase().includes(query),
    )
  }, [fleetOfficers, rosterSearch, effectiveRegionKey, officerRegionKey])

  const mapSosOfficer = useMemo(
    () => fleetOfficers.find((o) => o.status === 'SOS' && o.sosIncidentId) ?? null,
    [fleetOfficers],
  )

  // Centres the correction tool may move an officer to, in display order.
  const schoolOptions = useMemo(
    () =>
      examCenters
        .filter((c): c is ExamCenter & { id: string } => Boolean(c.id))
        .map((c) => ({ id: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [examCenters],
  )

  // Reset the mobile officer sheet to peek whenever a different officer is selected
  useEffect(() => {
    setSheetSnap('peek')
  }, [selectedOfficer?.id])

  const filteredDirectoryOfficers = useMemo(() => {
    const q = directorySearch.toLowerCase()
    if (!q) return officers
    return officers.filter(
      (off) =>
        off.name.toLowerCase().includes(q) ||
        off.phone.toLowerCase().includes(q) ||
        (off.staffId && off.staffId.toLowerCase().includes(q)) ||
        (off.assignedCenter && off.assignedCenter.toLowerCase().includes(q)) ||
        (off.group && off.group.toLowerCase().includes(q)),
    )
  }, [officers, directorySearch])

  const isOfficerUnassigned = (off: UserAccount) =>
    !off.assignedCenter || off.assignedCenter === 'Unassigned' || !off.assignedCenter.trim()

  const directoryCounts = useMemo(
    () => ({
      all: officers.length,
      active: officers.filter((o) => o.status === 'ACTIVE').length,
      revoked: officers.filter((o) => o.status !== 'ACTIVE').length,
      nocentre: officers.filter(isOfficerUnassigned).length,
    }),
    [officers],
  )

  const mobileDirectoryList = useMemo(() => {
    let list = filteredDirectoryOfficers
    if (directoryFilter === 'active') list = list.filter((o) => o.status === 'ACTIVE')
    else if (directoryFilter === 'revoked') list = list.filter((o) => o.status !== 'ACTIVE')
    else if (directoryFilter === 'nocentre') list = list.filter(isOfficerUnassigned)
    return list
  }, [filteredDirectoryOfficers, directoryFilter])

  const isIncidentOpen = (inc: LiveIncidentRecord) => !['RESOLVED', 'CLOSED'].includes(inc.status)

  const filteredIncidents = useMemo(() => {
    const list = incidents.filter((inc) => {
      if (incidentFilter === 'OPEN') return isIncidentOpen(inc)
      if (incidentFilter === 'RESOLVED') return !isIncidentOpen(inc)
      return true
    })
    // Open first, then resolved — newest first within each group.
    const open = list
      .filter(isIncidentOpen)
      .sort((a, b) => (Date.parse(b.reportedAt || '') || 0) - (Date.parse(a.reportedAt || '') || 0))
    const done = list
      .filter((inc) => !isIncidentOpen(inc))
      .sort((a, b) => (Date.parse(b.reportedAt || '') || 0) - (Date.parse(a.reportedAt || '') || 0))
    return [...open, ...done]
  }, [incidents, incidentFilter])

  const filteredAuditLogs = useMemo(() => {
    if (!auditOfficerFilterId) return auditLogs
    return auditLogs.filter(
      (log) => log.actorId === auditOfficerFilterId || log.entityId === auditOfficerFilterId,
    )
  }, [auditLogs, auditOfficerFilterId])

  const activityFiltered = useMemo(() => {
    switch (activityFilter) {
      case 'attention':
        // A review ("It was them" / block) resolves the row — it leaves the tab.
        return filteredAuditLogs.filter((l) => ATTENTION_ACTIONS.has(l.action) && !l.isRead)
      case 'checkins':
        return filteredAuditLogs.filter((l) => CHECKIN_ACTIONS.has(l.action))
      case 'signins':
        return filteredAuditLogs.filter((l) => SIGNIN_ACTIONS.has(l.action))
      default:
        return filteredAuditLogs
    }
  }, [filteredAuditLogs, activityFilter])

  /** Activity rows grouped by day, capped at 8 unless "Show full history" is on. */
  const groupedAuditLogs = useMemo(() => {
    const rows = showAllActivity ? activityFiltered : activityFiltered.slice(0, 8)
    const groups: Array<{ label: string; rows: LiveAuditLogRecord[] }> = []
    for (const log of rows) {
      const label = dayGroupLabel(log.createdAt)
      const last = groups[groups.length - 1]
      if (last && last.label === label) last.rows.push(log)
      else groups.push({ label, rows: [log] })
    }
    return groups
  }, [activityFiltered, showAllActivity])

  const adminDisplayName = session?.name || 'Regional Command'

  const filteredAuditOfficerName = useMemo(() => {
    if (!auditOfficerFilterId) return ''
    return (
      officers.find((o) => o.id === auditOfficerFilterId)?.name ||
      fleetOfficers.find((o) => o.id === auditOfficerFilterId)?.name ||
      auditOfficerFilterId
    )
  }, [auditOfficerFilterId, officers, fleetOfficers])

  // --- Incident list shared by the mobile + desktop layouts (defined once) ---
  // Collapsed by default. A LIVE incident opens the panel automatically and
  // can never be hidden behind the toggle — resolving it collapses the panel again.
  const liveCount = unresolvedIncidents.length
  const resolvedCount = incidents.length - liveCount
  const incidentsPanelOpen = liveCount > 0 || incidentsExpanded

  const recordedIncidentsBlock = (
    <div
      className={`rounded-2xl border bg-[#11131F] shadow-md overflow-hidden transition-colors ${
        liveCount > 0 ? 'border-rose-500/50' : 'border-[#22263C]'
      }`}
    >
      {/* Collapsed row — one line of state, always visible */}
      <button
        type="button"
        onClick={() => {
          if (liveCount === 0) setIncidentsExpanded((v) => !v)
        }}
        aria-expanded={incidentsPanelOpen}
        aria-controls="incidents-panel-body"
        className={`w-full flex items-center gap-3 p-4 sm:p-5 text-left ${
          liveCount > 0
            ? 'cursor-default'
            : 'cursor-pointer hover:bg-white/[0.03] transition-colors'
        }`}
      >
        {liveCount > 0 ? (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 border border-rose-500/35">
            <Siren className="size-4 text-rose-400" aria-hidden />
          </span>
        ) : (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <ShieldCheck className="size-4 text-emerald-400/80" aria-hidden />
          </span>
        )}
        <span className="min-w-0">
          <h3 className="font-semibold text-xs text-slate-200">
            Incidents <span className="text-slate-500 font-semibold">({incidents.length})</span>
            {liveCount > 0 && (
              <span className="ml-2 text-rose-400 font-sans">· {liveCount} live — needs you</span>
            )}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {liveCount > 0
              ? 'Showing open incidents — resolve to close them'
              : incidentsExpanded
              ? 'All clear — showing resolved history'
              : `All clear — ${resolvedCount} resolved hidden`}
          </p>
        </span>
        {liveCount === 0 && (
          <ChevronDown
            className={`ml-auto size-5 shrink-0 text-slate-400 transition-transform duration-200 ${
              incidentsPanelOpen ? 'rotate-180' : ''
            }`}
            aria-hidden
          />
        )}
      </button>

      {incidentsPanelOpen && (
        <div id="incidents-panel-body" className="border-t border-[#1E243A] p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h3 className="font-semibold text-xs text-slate-300">
              Showing{' '}
              <span className="text-slate-500 font-semibold">({filteredIncidents.length})</span>
            </h3>

            <div className="flex items-center gap-1.5 text-xs">
              {(['ALL', 'OPEN', 'RESOLVED'] as const).map((tab) => {
                const openCount = unresolvedIncidents.length
                const resolvedCount = incidents.length - unresolvedIncidents.length
                const active = incidentFilter === tab
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setIncidentFilter(tab)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[#1E2B7B] text-white border border-indigo-400/40'
                        : 'text-slate-400 hover:text-white bg-[#0A0D17]'
                    }`}
                  >
                    {tab === 'ALL'
                      ? `All (${incidents.length})`
                      : tab === 'OPEN'
                      ? `Open (${openCount})`
                      : `Resolved (${resolvedCount})`}
                    {tab === 'OPEN' && openCount > 0 && (
                      <span className="size-1.5 rounded-full bg-rose-500" aria-hidden />
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {filteredIncidents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#22263C] p-6 text-center text-xs text-slate-500">
              {incidentFilter === 'OPEN'
                ? 'No open incidents right now.'
                : 'Nothing recorded in this view yet.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredIncidents.map((inc) => {
                const isClosed = !isIncidentOpen(inc)
                const isSos = inc.severity === 'CRITICAL' || inc.category === 'SOS'
                const isAck = inc.status === 'ACKNOWLEDGED'
                const reporter = displayName(inc.reporterName)
                const fixedLog = auditLogs.find(
                  (l) => l.action === 'INCIDENT_RESOLVED' && l.entityId === inc.id,
                )
                // Auto-written status notes ("Cleared by X" / "Status transitioned to …")
                // duplicate the footer — only surface notes a person actually wrote.
                const noteRaw = (inc.resolutionNotes || '').trim()
                const note =
                  noteRaw && !/^(Status transitioned to|Cleared by)/i.test(noteRaw) ? noteRaw : null
                const fixedBy = fixedLog ? displayName(fixedLog.actorName) : null
                const fixedIn = formatDurationBetween(inc.reportedAt, inc.resolvedAt)
                const waiting = formatWaitingSince(inc.reportedAt)
                const distanceKm =
                  typeof inc.reporterDistance === 'number' ? inc.reporterDistance : null
                const distanceText =
                  distanceKm === null
                    ? null
                    : distanceKm >= 1000
                    ? `${(distanceKm / 1000).toFixed(1)} km`
                    : `${Math.round(distanceKm)} m`

                return (
                  <div
                    key={inc.id}
                    className={`rounded-xl bg-[#0C0F1D] border border-l-4 p-4 space-y-2 ${
                      isClosed
                        ? 'border-[#22263C] border-l-[#22263C]'
                        : isSos
                        ? 'border-rose-500/40 border-l-rose-500'
                        : 'border-amber-500/30 border-l-amber-500/70'
                    }`}
                  >
                    {/* Tag + reference + when */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                          isSos
                            ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            : inc.severity === 'HIGH'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-slate-500/10 text-slate-400 border-[#22263C]'
                        }`}
                      >
                        {isSos
                          ? 'SOS'
                          : inc.severity.charAt(0).toUpperCase() +
                            inc.severity.slice(1).toLowerCase()}
                      </span>
                      <span className="text-xs text-slate-500">Reference {inc.incidentNumber}</span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {formatDayTime(inc.reportedAt)}
                      </span>
                    </div>

                    {/* Title + centre */}
                    <h4 className="text-sm font-semibold text-white leading-snug">
                      {isSos
                        ? `SOS from ${reporter}`
                        : inc.title?.trim() || `Incident at ${inc.centerName}`}
                    </h4>
                    <p className="text-xs text-slate-300">{inc.centerName}</p>

                    {/* Footer line */}
                    {isClosed ? (
                      <p className="text-xs text-slate-400">
                        {fixedBy ? (
                          <>
                            Fixed by <span className="text-slate-200">{fixedBy}</span> ·{' '}
                          </>
                        ) : null}
                        {formatDayTime(inc.resolvedAt)}
                        {fixedIn ? (
                          <>
                            {' '}
                            ·{' '}
                            <span className="text-emerald-400 font-semibold">
                              Fixed in {fixedIn}
                            </span>
                          </>
                        ) : null}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-rose-400">
                        {isAck ? 'On it' : 'Open'} · waiting for {waiting}
                      </p>
                    )}

                    {/* Note — only when a person actually wrote one */}
                    {note ? (
                      <p className="text-xs text-slate-400 border-t border-[#1E243A] pt-2 leading-snug">
                        Note: {note}
                      </p>
                    ) : null}

                    {/* Actions — open cards only */}
                    {!isClosed && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {inc.status === 'REPORTED' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateIncidentStatus(inc.id, 'ACKNOWLEDGED')}
                            className="px-3 py-2 rounded-xl border border-indigo-400/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-200 text-xs font-semibold transition cursor-pointer min-h-[40px]"
                          >
                            I&apos;m on it
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleUpdateIncidentStatus(inc.id, 'RESOLVED')}
                          className="px-3 py-2 rounded-xl border border-emerald-500/30 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 text-xs font-semibold transition cursor-pointer min-h-[40px]"
                        >
                          Problem fixed
                        </button>
                        {isSos && (
                          <>
                            <a
                              href="tel:191"
                              className="px-3 py-2 rounded-xl bg-[#EF4444] hover:bg-red-600 text-white text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                            >
                              <Phone className="size-3.5" />
                              <span>Call 191</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleFocusIncidentLocation(inc)}
                              className="px-3 py-2 rounded-xl bg-[#161B2E] hover:bg-[#202742] border border-[#22263C] text-slate-200 hover:text-white text-xs font-semibold transition cursor-pointer min-h-[40px]"
                            >
                              Show on map
                            </button>
                          </>
                        )}
                        {isSos && (
                          <span className="flex items-center gap-3 text-xs text-slate-500 sm:ml-auto">
                            {typeof inc.reporterBattery === 'number' && (
                              <span className="tabular-nums">Battery {inc.reporterBattery}%</span>
                            )}
                            {distanceText && <span className="tabular-nums">{distanceText}</span>}
                            {inc.reporterPhone && (
                              <span className="tabular-nums">{inc.reporterPhone}</span>
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )

  // --- Activity history: grouped by day, tagged by meaning, filterable ---
  const activityTabs = [
    { id: 'attention', label: 'Needs attention' },
    { id: 'all', label: 'All' },
    { id: 'checkins', label: 'Check-ins' },
    { id: 'signins', label: 'Sign-ins' },
  ] as const

  const activityHistoryBlock = (
    <div className="rounded-2xl border border-[#22263C] bg-[#11131F] p-4 sm:p-5 space-y-3 shadow-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-xs text-slate-300">
          Activity history{' '}
          <span className="text-slate-500 font-semibold">({activityFiltered.length})</span>
        </h3>
        <div className="flex items-center gap-2">
          {auditOfficerFilterId && (
            <button
              type="button"
              onClick={() => setAuditOfficerFilterId(null)}
              className="text-xs bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2.5 py-0.5 rounded-full flex items-center gap-1 cursor-pointer"
            >
              <span>Officer: {displayName(filteredAuditOfficerName)}</span>
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      {/* Filters: routine events (sign-ins, profile updates) only show under All or Sign-ins */}
      <div
        className="flex items-center gap-1.5 flex-wrap"
        role="tablist"
        aria-label="Filter activity"
      >
        {activityTabs.map((tab) => {
          const active = activityFilter === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActivityFilter(tab.id as ActivityFilter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-[#1E2B7B] text-white border border-indigo-400/40'
                  : 'text-slate-400 hover:text-white bg-[#0A0D17] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {activityFiltered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#22263C] p-6 text-center text-xs text-slate-500">
          {activityFilter === 'attention'
            ? 'Nothing needs attention right now.'
            : 'No events match this filter yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedAuditLogs.map((group) => (
            <div key={group.label}>
              <div className="px-1 pb-1.5 text-xs font-semibold text-slate-500">{group.label}</div>
              <div className="rounded-xl border border-[#22263C] bg-[#0C0F1D] overflow-hidden divide-y divide-[#1C2237]">
                {group.rows.map((log) => {
                  const meta = auditActionMeta(log.action)
                  const reviewed = Boolean(log.isRead) && log.action === 'NEW_DEVICE_SIGNIN'
                  const isSecurity = !reviewed && (meta.tone === 'warn' || meta.tone === 'crit')
                  const tagClass = reviewed
                    ? 'text-slate-400 bg-[#121626] border-[#22263C]'
                    : meta.tone === 'crit'
                    ? 'text-rose-400 bg-rose-500/10 border-rose-500/30'
                    : meta.tone === 'warn'
                    ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                    : meta.tone === 'ok'
                    ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                    : 'text-slate-400 bg-[#121626] border-[#22263C]'
                  return (
                    <div
                      key={log.id}
                      className={`grid grid-cols-[2.5rem_1fr_auto] sm:flex sm:items-center gap-x-3 gap-y-1.5 px-3.5 py-3 sm:py-2.5 ${
                        isSecurity ? 'bg-amber-500/5 border-l-2 border-l-amber-500/60' : ''
                      }`}
                    >
                      {/* Time (+ tag pinned right on mobile) */}
                      <span className="text-xs tabular-nums text-slate-500 self-start pt-0.5 sm:pt-0 sm:w-9 sm:shrink-0">
                        {formatTimeOnly(log.createdAt)}
                      </span>
                      <span className="sm:hidden justify-self-end self-start">
                        <span
                          className={`inline-block font-semibold text-xs px-2 py-0.5 rounded-full border ${tagClass}`}
                        >
                          {reviewed ? 'Reviewed' : meta.label}
                        </span>
                      </span>
                      {/* Message — full width on mobile, flex-1 on desktop */}
                      <span className="col-span-3 sm:col-span-1 min-w-0 sm:flex-1 text-xs text-slate-200 leading-snug">
                        {auditMessage(log)}
                      </span>
                      {/* Actions */}
                      <span className="col-span-3 sm:col-span-1 flex items-center gap-2 sm:gap-1.5 sm:shrink-0 sm:ml-auto">
                        {log.action === 'NEW_DEVICE_SIGNIN' && !reviewed && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSecurityReview(log, 'it_was_me')}
                              className="h-11 flex-1 sm:flex-none px-3 sm:px-2.5 rounded-lg border border-[#22263C] bg-[#121626] text-xs font-semibold text-slate-200 hover:text-white hover:border-slate-500/50 transition cursor-pointer"
                            >
                              It was them
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSecurityReview(log, 'block')}
                              className="h-11 flex-1 sm:flex-none px-3 sm:px-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                            >
                              Block account
                            </button>
                          </>
                        )}
                        <span
                          className={`hidden sm:inline-block font-semibold shrink-0 text-xs px-2 py-0.5 rounded-full border ${tagClass}`}
                        >
                          {reviewed ? 'Reviewed' : meta.label}
                        </span>
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}

          {activityFiltered.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAllActivity((v) => !v)}
              className="w-full h-11 flex items-center justify-center gap-2 rounded-xl border border-[#22263C] bg-[#0C0F17] hover:bg-[#151A28] text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
            >
              {showAllActivity ? 'Show less' : `Show full history (${activityFiltered.length})`}
            </button>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#090A0F] text-foreground font-sans select-none antialiased">
      {/* Desktop Left Sidebar */}
      <AdminSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        sosCount={totalCriticalSosCount}
        adminName={adminDisplayName}
        adminPhoto={session?.photo}
        onOpenProfile={() => router.push('/profile')}
      />

      {/* Main Stage */}
      <div className="flex-1 flex flex-col h-full overflow-hidden relative min-w-0">
        {/* Desktop top bar (mobile gets the shared MobileTopBar below) */}
        <div className="hidden lg:block">
          <AdminTopNav
            activeTabTitle={activeTabTitle}
            searchQuery={activeTab === 'directory' ? directorySearch : rosterSearch}
            onSearchChange={(q) => {
              if (activeTab === 'directory') {
                setDirectorySearch(q)
              } else if (activeTab === 'groups') {
                // Group screen shares the roster search results with the map.
                setRosterSearch(q)
              } else {
                setRosterSearch(q)
              }
            }}
            onOpenProfile={() => router.push('/profile')}
            session={session}
            notifications={notifications}
            notificationsLoading={isLoadingLive && notifications.length === 0}
            onMarkAllRead={handleMarkAllNotificationsRead}
            unreadAlertsCount={systemSettings.inAppNotifications ? notificationsUnreadCount : 0}
            onFocusOfficer={(officerId) => handleFocusOfficer(officerId)}
            onFocusSos={() => handleFocusOfficer()}
            onCallEmergency={() => {
              setFeedback('Emergency Call: Dialing Police Command 191...')
              if (typeof window !== 'undefined') {
                window.open('tel:191')
              }
            }}
            onOpenIncidents={() => setActiveTab('incidents')}
            onOpenSettings={() => setActiveTab('settings')}
            sosAlarmArmed={sosAlarmArmed}
            onToggleSosAlarm={toggleSosAlarm}
          />
        </div>

        {/* Shared mobile chrome — same top bar on every tab */}
        <MobileTopBar
          title={
            activeTab === 'map'
              ? 'Live map'
              : activeTab === 'directory'
              ? 'Officers'
              : activeTab === 'centers'
              ? 'Centres'
              : activeTab === 'incidents'
              ? 'Incidents'
              : activeTab === 'safety'
              ? 'Safety centre'
              : activeTab === 'timetable'
              ? 'Timetable'
              : activeTab === 'groups'
              ? 'Field groups'
              : 'Settings'
          }
          badge={
            activeTab === 'map'
              ? {
                  label: `${verifiedOnSiteCount} on duty`,
                  tone: verifiedOnSiteCount > 0 ? ('ok' as const) : undefined,
                }
              : activeTab === 'directory'
              ? {
                  label:
                    officers.length === 0
                      ? 'No officers yet'
                      : `${officers.length} registered · ${verifiedOnSiteCount} on duty`,
                }
              : activeTab === 'centers'
              ? {
                  label:
                    examCenters.length === 0
                      ? 'No centres'
                      : examCenters.length === 1
                      ? '1 centre'
                      : `${examCenters.length} centres`,
                }
              : activeTab === 'incidents'
              ? {
                  label:
                    unresolvedIncidents.length === 0
                      ? 'No open incidents'
                      : unresolvedIncidents.length === 1
                      ? '1 open'
                      : `${unresolvedIncidents.length} open`,
                }
              : undefined
          }
          session={session}
          notifications={notifications}
          notificationsLoading={isLoadingLive && notifications.length === 0}
          onMarkAllRead={handleMarkAllNotificationsRead}
          unreadAlertsCount={systemSettings.inAppNotifications ? notificationsUnreadCount : 0}
          onFocusOfficer={(officerId) => handleFocusOfficer(officerId)}
          onFocusSos={() => handleFocusOfficer()}
          onCallEmergency={() => {
            setFeedback('Emergency Call: Dialing Police Command 191...')
            if (typeof window !== 'undefined') {
              window.open('tel:191')
            }
          }}
          onOpenIncidents={() => setActiveTab('incidents')}
          onOpenSettings={() => setActiveTab('settings')}
          onOpenProfile={() => router.push('/profile')}
          onSignOut={handleSignOut}
          sosAlarmArmed={sosAlarmArmed}
          onToggleSosAlarm={toggleSosAlarm}
        />

        {/* Undo-block toast */}
        {undoBlock && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-xl border border-amber-500/40 bg-[#1A150A]/95 px-4 py-2.5 text-xs text-amber-200 shadow-2xl animate-in fade-in slide-in-from-top-2 max-w-[90vw]">
            <ShieldAlert className="size-4 shrink-0 text-amber-400" />
            <span className="whitespace-nowrap truncate">{undoBlock.name} blocked</span>
            <button
              type="button"
              onClick={() => {
                handleToggleStatus(undoBlock)
                setUndoBlock(null)
              }}
              className="shrink-0 rounded-lg border border-amber-500/60 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 transition cursor-pointer min-h-[44px]"
            >
              Undo
            </button>
          </div>
        )}

        {/* Floating Feedback Toast */}
        {feedback &&
          (() => {
            // Anything that reads like a blocked action must not look like a
            // green success — a "validation" toast in green feels like a lie.
            const isError =
              /fail|error|invalid|cannot|could not|unable|choose|enter|required|missing|already|not found|not connected|is not|denied|^add |no officers|no account/i.test(
                feedback,
              )
            return (
              <div
                className={`absolute top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-mono shadow-2xl animate-in fade-in slide-in-from-top-2 max-w-[90vw] ${
                  isError
                    ? 'border-rose-500/40 bg-[#1A0D12]/95 text-rose-300'
                    : 'border-emerald-500/30 bg-[#11131F]/95 text-[#10B981]'
                }`}
              >
                {isError ? (
                  <AlertTriangle className="size-4 shrink-0 text-rose-400" />
                ) : (
                  <CheckCircle2 className="size-4 shrink-0 text-[#10B981]" />
                )}
                <span className="truncate">{feedback}</span>
                {feedbackAction && /Undo/.test(feedback) && (
                  <button
                    type="button"
                    onClick={() => {
                      feedbackAction.onClick()
                      setFeedback('')
                      setFeedbackAction(null)
                    }}
                    className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer min-h-11"
                  >
                    {feedbackAction.label}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setFeedback('')
                    setFeedbackAction(null)
                  }}
                  className="ml-2 text-slate-400 hover:text-white cursor-pointer min-h-11"
                  aria-label="Dismiss notification"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )
          })()}

        <main className="flex-1 flex overflow-hidden relative min-w-0">
          {/* ========================================================= */}
          {/* TAB 1: LIVE FLEET MAP VIEW */}
          {/* ========================================================= */}
          {activeTab === 'map' && (
            <div className="flex-1 flex flex-col lg:flex-row h-full w-full overflow-hidden relative min-w-0 p-0 lg:p-4 gap-0 lg:gap-4">
              <div className="flex-1 h-full w-full relative min-w-0 rounded-none lg:rounded-2xl border-0 lg:border border-[#22263C] overflow-hidden bg-[#090A0F] shadow-2xl">
                <FleetMap
                  officers={filteredFleetOfficers}
                  centers={mapCenters}
                  selectedOfficer={selectedOfficer}
                  onSelectOfficer={(off) => setSelectedOfficer(off)}
                  onCallOfficer={handleCallOfficer}
                  onNavigate={handleNavigate}
                  focusTarget={focusTarget}
                  regionOptions={mapRegionOptions}
                  selectedRegion={effectiveMapRegion}
                  onRegionChange={(region) => {
                    if (!regionLocked) setSelectedMapRegion(region)
                  }}
                  regionLocked={regionLocked}
                  statusFilter={mapStatusFilter}
                  onStatusFilterChange={setMapStatusFilter}
                  summary={mapSummary}
                  exceptions={mapExceptions}
                />

                {/* Unresolved SOS banner — mobile only, above the map */}
                {mapSosOfficer && (
                  <div
                    role="alert"
                    className="lg:hidden absolute top-14 left-3 right-3 z-20 flex items-center gap-2.5 rounded-2xl border border-status-sos/50 bg-[#1A0D12]/95 px-3 py-2.5 shadow-xl"
                  >
                    <Siren className="size-5 shrink-0 text-status-sos" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-status-sos">ACTIVE SOS</div>
                      <div className="text-xs text-red-100/85 truncate">
                        {mapSosOfficer.name} · {mapSosOfficer.sosIncidentNumber || 'DISTRESS'}
                      </div>
                    </div>
                    {mapSosOfficer.sosStatus === 'ACKNOWLEDGED' ? (
                      <span className="shrink-0 inline-flex items-center rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-semibold text-slate-300">
                        ACKED
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          mapSosOfficer.sosIncidentId &&
                          handleUpdateIncidentStatus(mapSosOfficer.sosIncidentId, 'ACKNOWLEDGED')
                        }
                        className="shrink-0 h-11 px-3.5 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-slate-100 hover:bg-white/10 cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    )}
                  </div>
                )}

                {/* Mobile officer bottom sheet — peek / half / full snap points */}
                {selectedOfficer && (
                  <MobileOfficerSheet
                    officer={selectedOfficer}
                    snap={sheetSnap}
                    onSnapChange={setSheetSnap}
                    onCallOfficer={handleCallOfficer}
                    onClose={() => setSelectedOfficer(null)}
                    onViewLogs={(officerId) => {
                      setAuditOfficerFilterId(officerId)
                      setActiveTab('incidents')
                    }}
                    schoolOptions={schoolOptions}
                    onChangeSchool={handleChangeOfficerSchool}
                    onRequestPhoto={handleRequestPhoto}
                  />
                )}
              </div>

              {selectedOfficer && (
                <aside className="hidden lg:flex w-[380px] shrink-0 h-full rounded-2xl border border-[#22263C] bg-[#0C0F17] overflow-hidden flex-col shadow-2xl z-10 animate-in fade-in slide-in-from-right-4 duration-200">
                  <OfficerTelematicsDrawer
                    officer={selectedOfficer}
                    onCallOfficer={handleCallOfficer}
                    onViewLogs={(officerId) => {
                      setAuditOfficerFilterId(officerId)
                      setActiveTab('incidents')
                    }}
                    onAcknowledgeSos={(off) =>
                      off.sosIncidentId &&
                      handleUpdateIncidentStatus(off.sosIncidentId, 'ACKNOWLEDGED')
                    }
                    onResolveSos={(off) =>
                      off.sosIncidentId && handleUpdateIncidentStatus(off.sosIncidentId, 'RESOLVED')
                    }
                    schoolOptions={schoolOptions}
                    onChangeSchool={handleChangeOfficerSchool}
                    onRequestPhoto={handleRequestPhoto}
                    onClose={() => setSelectedOfficer(null)}
                  />
                </aside>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 2: MONITOR DIRECTORY & CREDENTIALS */}
          {/* ========================================================= */}
          {activeTab === 'directory' && (
            <>
              {/* ===== MOBILE (< lg) — compact cards, chip filters, FAB ===== */}
              <div className="lg:hidden relative flex-1 overflow-y-auto bg-[#090A0F] font-sans">
                <div className="p-4 space-y-3 pb-32">
                  {/* Search */}
                  <div className="relative">
                    <Search className="size-4.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={directorySearch}
                      onChange={(e) => setDirectorySearch(e.target.value)}
                      placeholder="Search name, phone or staff ID"
                      aria-label="Search officers"
                      className="w-full h-12 rounded-xl border border-[#22263C] bg-[#11131F] pl-11 pr-4 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-400"
                    />
                  </div>

                  {/* Requests — access & PIN reset review */}
                  <RequestsPanel onChanged={() => loadDashboardData(true)} />

                  {/* Filter chips */}
                  <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                    {(
                      [
                        { id: 'all', label: `All ${directoryCounts.all}` },
                        { id: 'active', label: `Active ${directoryCounts.active}` },
                        { id: 'revoked', label: `Blockd ${directoryCounts.revoked}` },
                        { id: 'nocentre', label: `No centre ${directoryCounts.nocentre}` },
                      ] as const
                    ).map((chip) => {
                      const isActive = directoryFilter === chip.id
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => setDirectoryFilter(chip.id)}
                          className={`h-11 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                            isActive
                              ? 'border-indigo-400/70 bg-indigo-500/15 text-indigo-300'
                              : 'border-[#22263C] bg-[#11131F] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {chip.label}
                        </button>
                      )
                    })}
                  </div>

                  {/* Officer list */}
                  {mobileDirectoryList.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-8 text-center space-y-2">
                      <Users className="size-7 text-slate-500 mx-auto" />
                      <p className="text-sm font-semibold text-slate-300">
                        {directorySearch
                          ? 'No officers matched your search'
                          : directoryFilter === 'revoked'
                          ? 'No revoked officers'
                          : directoryFilter === 'nocentre'
                          ? 'Every officer has a centre'
                          : 'No field officers registered yet'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {mobileDirectoryList.map((officer) => (
                        <MobileOfficerCard
                          key={officer.id}
                          officer={officer}
                          onViewProfile={(o) => setInspectedOfficer(o as unknown as UserAccount)}
                          onResetPin={(o) => setShowResetPinModal(o as unknown as UserAccount)}
                          onToggleStatus={(o) =>
                            handleToggleStatusGuarded(o as unknown as UserAccount)
                          }
                          onDelete={(o) => setOfficerToDelete(o as unknown as UserAccount)}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Floating Register button — above the tab bar */}
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="fixed bottom-24 right-4 z-30 h-14 flex items-center gap-2 rounded-full bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] px-6 text-base font-semibold text-white shadow-lg shadow-indigo-950/50 transition cursor-pointer"
                >
                  <UserPlus className="size-5" />
                  Register officer
                </button>
              </div>

              {/* ===== DESKTOP (lg+) — existing console layout ===== */}
              <div className="hidden lg:flex flex-1 flex-col overflow-y-auto p-5 pb-6 space-y-4 bg-[#090A0F] font-sans">
                <div className="flex flex-col gap-3 pb-3 border-b border-[#22263C]">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-slate-300 max-w-md">
                      Add officers, assign them to centres, and give new PINs.
                    </p>

                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] text-white px-3.5 py-2 text-xs font-semibold border border-white/10 transition shadow-md cursor-pointer shrink-0"
                    >
                      <UserPlus className="size-3.5 text-white" />
                      <span>Register officer</span>
                    </button>
                  </div>

                  {/* Requests — access & PIN reset review */}
                  <RequestsPanel onChanged={() => loadDashboardData(true)} />

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="size-4 absolute left-3 top-2.5 text-slate-500" />
                      <input
                        type="text"
                        value={directorySearch}
                        onChange={(e) => setDirectorySearch(e.target.value)}
                        placeholder="Search by name, phone, staff ID, or assigned centre..."
                        className="w-full rounded-xl border border-[#22263C] bg-[#11131F] py-2 pl-9 pr-8 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-sky-400 font-sans"
                      />
                      {directorySearch && (
                        <button
                          onClick={() => setDirectorySearch('')}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white cursor-pointer"
                          aria-label="Clear search"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="sm:hidden flex items-center justify-center gap-2 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] text-white py-2.5 px-4 text-xs font-semibold border border-white/10 transition shadow-md cursor-pointer w-full"
                    >
                      <UserPlus className="size-4 text-white" />
                      <span>+ Register Field Officer</span>
                    </button>
                  </div>
                </div>

                {filteredDirectoryOfficers.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-10 text-center space-y-2">
                    <Users className="size-7 text-slate-500 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">
                      {directorySearch
                        ? 'No officers matched your search filter'
                        : 'No field officers registered yet'}
                    </p>
                    <p className="text-xs text-slate-500">
                      Register a new field officer to assign an examination centre and PIN.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {filteredDirectoryOfficers.map((officer) => {
                      return (
                        <div
                          key={officer.id}
                          className="group relative flex flex-col overflow-hidden rounded-2xl border border-[#22263C] bg-[#0E111D] transition-all duration-200 hover:border-indigo-500/40"
                        >
                          <div className="space-y-3.5 p-4">
                            {/* Identity */}
                            <div className="flex items-start gap-3">
                              <div className="relative shrink-0">
                                <div className="flex size-12 items-center justify-center overflow-hidden rounded-xl border border-[#2B355A] bg-[#1E2B7B] text-sm font-semibold text-white">
                                  {officer.photo ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={officer.photo}
                                      alt={officer.name}
                                      className="size-full object-cover"
                                    />
                                  ) : (
                                    officer.name
                                      .split(' ')
                                      .map((n) => n[0])
                                      .join('')
                                      .slice(0, 2)
                                  )}
                                </div>
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="min-w-0 text-sm font-semibold leading-snug break-words text-white">
                                    {officer.name}
                                  </h3>
                                  <span
                                    className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                                      officer.status === 'ACTIVE'
                                        ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                                        : 'border border-rose-500/30 bg-rose-500/10 text-rose-400'
                                    }`}
                                  >
                                    <span
                                      className={`size-1.5 rounded-full ${
                                        officer.status === 'ACTIVE'
                                          ? 'bg-emerald-400'
                                          : 'bg-rose-400'
                                      }`}
                                    />
                                    <span>
                                      {officer.status === 'ACTIVE' ? 'Account active' : 'Blocked'}
                                    </span>
                                  </span>
                                </div>

                                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                                  {officer.isGroupLeader && (
                                    <span className="flex items-center gap-0.5 rounded-full border border-[#F6D300]/30 bg-[#F6D300]/10 px-1.5 py-0.5 text-xs font-semibold text-[#F6D300]">
                                      <Star className="size-2 fill-[#F6D300]" />
                                      <span>Leader</span>
                                    </span>
                                  )}
                                  <span className="flex items-center gap-1 text-xs text-slate-400 tabular-nums">
                                    <Phone className="size-3 shrink-0 text-slate-500" />
                                    <span>{formatGhanaPhone(officer.phone)}</span>
                                  </span>
                                  {officer.staffId && (
                                    <span className="flex items-center gap-1 rounded-md border border-[#22263C] bg-[#121626] px-1.5 py-0.5">
                                      <span className="text-xs font-sans text-slate-500">
                                        Staff ID
                                      </span>
                                      <span className="font-mono text-xs font-semibold text-slate-400">
                                        {officer.staffId}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Assignment details */}
                            <div className="divide-y divide-[#1C2237] overflow-hidden rounded-xl border border-[#1E243A] bg-[#0A0D17] text-xs">
                              <div className="flex items-center gap-2.5 px-3 py-2.5">
                                <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-[#22263C] bg-[#121626]">
                                  <Building2 className="size-3.5 text-sky-400" />
                                </span>
                                <span className="shrink-0 font-semibold text-slate-500">
                                  Centre
                                </span>
                                <span
                                  className={`ml-auto text-right font-medium leading-snug line-clamp-2 min-w-0 break-words ${
                                    isOfficerUnassigned(officer)
                                      ? 'text-amber-400'
                                      : 'text-slate-200'
                                  }`}
                                  title={
                                    isOfficerUnassigned(officer)
                                      ? 'No centre yet'
                                      : officer.assignedCenter
                                  }
                                >
                                  {isOfficerUnassigned(officer)
                                    ? 'No centre yet'
                                    : officer.assignedCenter}
                                </span>
                              </div>

                              <div className="flex items-center gap-2.5 px-3 py-2.5">
                                <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-[#22263C] bg-[#121626]">
                                  <Users className="size-3.5 text-indigo-400" />
                                </span>
                                <span className="shrink-0 font-semibold text-slate-500">Group</span>
                                <span className="ml-auto font-semibold text-slate-300">
                                  {officer.group || 'Group 1'}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Actions footer */}
                          <div className="mt-auto relative border-t border-[#1C2237] bg-[#0B0E18] p-2.5">
                            <div className="flex items-stretch gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectedOfficer(officer)}
                                className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-[#22263C] bg-[#121626] py-2.5 px-2 text-xs font-semibold text-slate-300 transition cursor-pointer hover:border-slate-500/50 hover:bg-[#181D2E] hover:text-white"
                                title="View & edit officer profile & assignment"
                              >
                                <User className="size-3.5 text-slate-400 shrink-0" />
                                <span>Profile</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowResetPinModal(officer)}
                                className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-[#22263C] bg-[#121626] py-2.5 px-2 text-xs font-semibold text-slate-300 transition cursor-pointer hover:border-slate-500/50 hover:bg-[#181D2E] hover:text-white"
                                title="Give the officer a new PIN"
                              >
                                <KeyRound className="size-3.5 text-[#F6D300] shrink-0" />
                                <span>Give new PIN</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenActionsOfficerId(
                                    openActionsOfficerId === officer.id ? null : officer.id,
                                  )
                                }
                                className="w-11 flex items-center justify-center rounded-lg border border-[#22263C] bg-[#121626] text-slate-300 transition cursor-pointer hover:border-slate-500/50 hover:bg-[#181D2E] hover:text-white"
                                aria-label="More actions"
                                aria-expanded={openActionsOfficerId === officer.id}
                              >
                                <MoreVertical className="size-4" />
                              </button>
                            </div>

                            {/* Overflow menu — Block and Delete live here */}
                            {openActionsOfficerId === officer.id && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Close menu"
                                  className="fixed inset-0 z-30 cursor-default"
                                  onClick={() => setOpenActionsOfficerId(null)}
                                />
                                <div className="absolute right-2 bottom-full z-40 mb-1.5 w-52 overflow-hidden rounded-xl border border-[#22263C] bg-[#121629] shadow-2xl py-1 animate-in fade-in slide-in-from-bottom-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionsOfficerId(null)
                                      handleToggleStatusGuarded(officer)
                                    }}
                                    className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold transition cursor-pointer ${
                                      officer.status === 'ACTIVE'
                                        ? 'text-rose-400 hover:bg-rose-500/10'
                                        : 'text-emerald-400 hover:bg-emerald-500/10'
                                    }`}
                                  >
                                    {officer.status === 'ACTIVE' ? (
                                      <>
                                        <ShieldAlert className="size-4 shrink-0" />
                                        <span>Block access</span>
                                      </>
                                    ) : (
                                      <>
                                        <ShieldCheck className="size-4 shrink-0" />
                                        <span>Activate access</span>
                                      </>
                                    )}
                                  </button>
                                  <div className="my-1 border-t border-[#22263C]" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionsOfficerId(null)
                                      setOfficerToDelete(officer)
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                  >
                                    <Trash2 className="size-4 shrink-0" />
                                    <span>Delete officer…</span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ========================================================= */}
          {/* TAB 3: EXAM CENTERS & GEOFENCES */}
          {/* ========================================================= */}
          {activeTab === 'centers' && (
            <>
              {/* ===== MOBILE (< lg) — compact cards, one FAB ===== */}
              <div className="lg:hidden relative flex-1 overflow-y-auto bg-[#090A0F] font-sans">
                <div className="p-4 space-y-3 pb-32">
                  {/* Search */}
                  <div className="relative">
                    <Search className="size-4.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={centerSearchQuery}
                      onChange={(e) => setCenterSearchQuery(e.target.value)}
                      placeholder="Search by centre name, code or district"
                      aria-label="Search centres"
                      className="w-full h-12 rounded-xl border border-[#22263C] bg-[#11131F] pl-11 pr-4 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-400"
                    />
                  </div>

                  {/* Summary line + one status chip */}
                  <div className="flex items-center gap-3 flex-wrap">
                    {centresNeedingAttention > 0 ? (
                      <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300">
                        <span className="size-2 rounded-full bg-amber-400" />
                        {centresNeedingAttention} need{centresNeedingAttention === 1 ? 's' : ''}{' '}
                        attention
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-400">
                        <span className="size-2 rounded-full bg-emerald-400" />
                        All check-in areas clear
                      </span>
                    )}
                    <span className="text-xs text-slate-400">
                      <span className="font-semibold text-white tabular-nums">
                        {examCenters.length}
                      </span>{' '}
                      {examCenters.length === 1 ? 'centre' : 'centres'} ·{' '}
                      <span className="font-semibold text-white tabular-nums">
                        {assignedOfficerCount}
                      </span>{' '}
                      assigned ·{' '}
                      <span className="font-semibold text-white tabular-nums">
                        {verifiedOnSiteCount}
                      </span>{' '}
                      at a centre
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCenterStatusFilter('ALL')}
                      className={`rounded-full px-3.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                        centerStatusFilter === 'ALL'
                          ? 'bg-[#1E2B7B] border-[#1E2B7B] text-white'
                          : 'bg-[#11131F] border-[#22263C] text-slate-300'
                      }`}
                    >
                      All Centres
                    </button>
                    <button
                      type="button"
                      onClick={() => setCenterStatusFilter('NEEDS_PIN')}
                      className={`rounded-full px-3.5 py-2 text-xs font-semibold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                        centerStatusFilter === 'NEEDS_PIN'
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-[#11131F] border-[#22263C] text-slate-300'
                      }`}
                    >
                      <MapPin className="size-3.5" />
                      Needs Pin Verification
                    </button>
                  </div>

                  {/* Centre cards */}
                  {filteredCenters.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-8 text-center space-y-2">
                      <Building2 className="size-7 text-slate-500 mx-auto" />
                      <p className="text-sm font-semibold text-slate-300">
                        {centerSearchQuery
                          ? 'No centres matched your search'
                          : 'No examination centres registered yet'}
                      </p>
                      <p className="text-xs text-slate-500">
                        Register a WAEC examination centre to monitor its check-in area.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#22263C] bg-[#11131F] px-3 py-2.5">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={allVisibleCentersSelected}
                            ref={(el) => { if (el) el.indeterminate = someVisibleCentersSelected && !allVisibleCentersSelected }}
                            onChange={toggleSelectAllVisibleCenters}
                            className="size-4 accent-indigo-500 cursor-pointer"
                          />
                          <span>Select all shown</span>
                        </label>
                        {selectedCenterIds.size > 0 && <span className="text-xs text-slate-400">{selectedCenterIds.size} selected</span>}
                      </div>
                      {selectedCenterIds.size > 0 && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2.5">
                          <span className="text-xs font-semibold text-slate-200">{selectedCenterIds.size} selected</span>
                          <button
                            type="button"
                            onClick={() => setShowBulkDeleteConfirm(true)}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                          >
                            Delete Selected
                          </button>
                        </div>
                      )}
                      <div className="space-y-3.5">
                        {filteredCenters.map((center, idx) => {
                          const centerKey = center.id || center.code || `center-${idx}`
                          return (
                            <MobileCenterCard
                              key={centerKey}
                              index={idx + 1}
                              center={center}
                              atCentreCount={officersAtCentreByCode[center.code || ''] || 0}
                              selected={selectedCenterIds.has(centerKey)}
                              onToggleSelect={(c) => toggleSelectCenter(c.id || c.code || centerKey)}
                              onFocus={handleCenterFocus}
                              onEdit={(c) => setCenterModalState({ mode: 'edit', center: c })}
                              onDelete={setCenterToDelete}
                            />
                          )
                        })}
                      </div>
                    </>
                  )}
                </div>

                {/* Floating actions — above the tab bar */}
                <div className="fixed bottom-24 right-4 z-30 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(true)}
                    className="h-12 flex items-center gap-2 rounded-full border border-[#22263C] bg-[#161B2E] hover:bg-[#1C2340] px-4 text-sm font-semibold text-slate-200 shadow-lg transition cursor-pointer"
                  >
                    <Upload className="size-4" />
                    Import JSON
                  </button>

                  {/* Export dropdown — mobile */}
                  <div data-export-menu className="relative inline-block">
                    <button
                      type="button"
                      onClick={() => setExportMenuOpen((v) => !v)}
                      className="h-12 flex items-center gap-2 rounded-full border border-[#22263C] bg-[#161B2E] hover:bg-[#1C2340] px-4 text-sm font-semibold text-slate-200 shadow-lg transition cursor-pointer"
                    >
                      <Download className="size-4" />
                      Export
                    </button>
                    {exportMenuOpen && (
                      <div data-export-menu className="absolute right-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-xl border border-[#22263C] bg-[#121629] shadow-2xl py-1 animate-in fade-in slide-in-from-top-1">
                        <div className="px-2 py-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                          Export scope
                        </div>
                        <button
                          type="button"
                          onClick={() => { setExportMode('FILTERED'); setExportMenuOpen(false); handleExportJSON() }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                        >
                          <span>JSON (shown)</span>
                          <span className="text-[10px] text-slate-500">{filteredCenters.length}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setExportMode('ALL'); setExportMenuOpen(false); handleExportJSON() }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                        >
                          <span>JSON (all)</span>
                          <span className="text-[10px] text-slate-500">{examCenters.length}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setExportMode('FILTERED'); setExportMenuOpen(false); handleExportTXT() }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                        >
                          <span>TXT (shown)</span>
                          <span className="text-[10px] text-slate-500">{filteredCenters.length}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setExportMode('FILTERED'); setExportMenuOpen(false); handleExportPDF() }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                        >
                          <span>PDF (shown)</span>
                          <span className="text-[10px] text-slate-500">{filteredCenters.length}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCenterModalState({ mode: 'create' })}
                    className="h-14 flex items-center gap-2 rounded-full bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] px-6 text-base font-semibold text-white shadow-lg shadow-indigo-950/50 transition cursor-pointer"
                  >
                    <Plus className="size-5" />
                    Register centre
                  </button>
                </div>
              </div>

              {/* ===== DESKTOP (lg+) — existing console layout ===== */}
              <div className="hidden lg:flex flex-1 flex-col overflow-y-auto p-5 pb-6 space-y-4 sm:space-y-5 bg-[#090A0F] font-sans">
                <div className="flex flex-col gap-2 border-b border-[#22263C] pb-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Building2 className="size-4.5 text-[#F6D300] shrink-0" />
                      <h2 className="text-base font-semibold text-slate-100">Exam centres</h2>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                      {centresNeedingAttention > 0 ? (
                        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-amber-500/25 bg-amber-500/10 text-xs font-semibold text-amber-300">
                          <span className="size-2 rounded-full bg-amber-400" />
                          <span>
                            {centresNeedingAttention} need
                            {centresNeedingAttention === 1 ? 's' : ''} attention
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs font-semibold text-emerald-400">
                          <span className="size-2 rounded-full bg-emerald-400" />
                          <span>All check-in areas clear</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowImportModal(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#22263C] bg-[#161B2E] hover:bg-[#1C2340] text-slate-200 px-3.5 py-2 text-xs font-semibold transition cursor-pointer shrink-0"
                      >
                        <Upload className="size-3.5" />
                        <span>Import JSON</span>
                      </button>

                      {/* Export dropdown — desktop */}
                      <div data-export-menu className="relative inline-block">
                        <button
                          type="button"
                          onClick={() => setExportMenuOpen((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#22263C] bg-[#161B2E] hover:bg-[#1C2340] text-slate-200 px-3.5 py-2 text-xs font-semibold transition cursor-pointer shrink-0"
                        >
                          <Download className="size-3.5" />
                          <span>Export</span>
                        </button>
                        {exportMenuOpen && (
                          <div data-export-menu className="absolute right-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-xl border border-[#22263C] bg-[#121629] shadow-2xl py-1 animate-in fade-in slide-in-from-top-1">
                            <div className="px-2 py-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                              Export scope
                            </div>
                            <button
                              type="button"
                              onClick={() => { setExportMode('FILTERED'); setExportMenuOpen(false); handleExportJSON() }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                            >
                              <span>JSON (shown)</span>
                              <span className="text-[10px] text-slate-500">{filteredCenters.length}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => { setExportMode('ALL'); setExportMenuOpen(false); handleExportJSON() }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                            >
                              <span>JSON (all)</span>
                              <span className="text-[10px] text-slate-500">{examCenters.length}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => { setExportMode('FILTERED'); setExportMenuOpen(false); handleExportTXT() }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                            >
                              <span>TXT (shown)</span>
                              <span className="text-[10px] text-slate-500">{filteredCenters.length}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => { setExportMode('FILTERED'); setExportMenuOpen(false); handleExportPDF() }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#181D2E] transition cursor-pointer"
                            >
                              <span>PDF (shown)</span>
                              <span className="text-[10px] text-slate-500">{filteredCenters.length}</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setCenterModalState({ mode: 'create' })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] text-white px-3.5 py-2 text-xs font-semibold border border-white/10 transition shadow-md cursor-pointer shrink-0"
                      >
                        <Plus className="size-3.5 text-white" />
                        <span>Register centre</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400">
                    <span className="font-semibold text-white tabular-nums">
                      {examCenters.length}
                    </span>{' '}
                    {examCenters.length === 1 ? 'centre' : 'centres'} ·{' '}
                    <span className="font-semibold text-white tabular-nums">
                      {assignedOfficerCount}
                    </span>{' '}
                    {assignedOfficerCount === 1 ? 'officer' : 'officers'} assigned ·{' '}
                    <span className="font-semibold text-white tabular-nums">
                      {verifiedOnSiteCount}
                    </span>{' '}
                    at a centre
                  </p>
                </div>

                {/* Search, region & district filters — sit directly on the page, no card */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="flex-1 relative">
                    <Search className="size-4 absolute left-3 top-3 text-slate-500" />
                    <input
                      type="text"
                      value={centerSearchQuery}
                      onChange={(e) => setCenterSearchQuery(e.target.value)}
                      placeholder="Search by centre name, code or district"
                      aria-label="Search centres"
                      className="w-full rounded-xl border border-[#22263C] bg-[#0E111D] py-2.5 pl-9 pr-8 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-400 font-sans min-h-[44px]"
                    />
                    {centerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setCenterSearchQuery('')}
                        className="absolute right-3 top-3 text-slate-400 hover:text-white cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>

                  <div className="relative min-w-[170px]">
                    <Filter className="size-3.5 absolute left-3 top-3 text-slate-400 pointer-events-none" />
                    <select
                      value={centerRegionFilter}
                      onChange={(e) => {
                        setCenterRegionFilter(e.target.value)
                        setCenterDistrictFilter('ALL')
                      }}
                      aria-label="Filter by region"
                      className="w-full rounded-xl border border-[#22263C] bg-[#0E111D] py-2.5 pl-8 pr-7 text-xs text-slate-200 focus:outline-hidden focus:border-indigo-400 font-sans appearance-none cursor-pointer min-h-[44px]"
                    >
                      <option value="ALL">All regions</option>
                      {centerRegionOptions.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label} ({r.count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="relative min-w-[170px]">
                    <Filter className="size-3.5 absolute left-3 top-3 text-slate-400 pointer-events-none" />
                    <select
                      value={centerDistrictFilter}
                      onChange={(e) => setCenterDistrictFilter(e.target.value)}
                      aria-label="Filter by district"
                      className="w-full rounded-xl border border-[#22263C] bg-[#0E111D] py-2.5 pl-8 pr-7 text-xs text-slate-200 focus:outline-hidden focus:border-indigo-400 font-sans appearance-none cursor-pointer min-h-[44px]"
                    >
                      <option value="ALL">All districts</option>
                      {centerDistrictOptions.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCenterStatusFilter('ALL')}
                    className={`rounded-full px-3.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                      centerStatusFilter === 'ALL'
                        ? 'bg-[#1E2B7B] border-[#1E2B7B] text-white'
                        : 'bg-[#0E111D] border-[#22263C] text-slate-300 hover:text-white'
                    }`}
                  >
                    All Centres
                  </button>
                  <button
                    type="button"
                    onClick={() => setCenterStatusFilter('NEEDS_PIN')}
                    className={`rounded-full px-3.5 py-2 text-xs font-semibold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                      centerStatusFilter === 'NEEDS_PIN'
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-[#0E111D] border-[#22263C] text-slate-300 hover:text-white'
                    }`}
                  >
                    <MapPin className="size-3.5" />
                    Needs Pin Verification
                  </button>
                </div>

                {/* Centers Cards Grid */}
                {examCenters.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-10 text-center space-y-2">
                    <Building2 className="size-7 text-slate-500 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">
                      No examination centres yet
                    </p>
                    <p className="text-xs text-slate-500">
                      Click &ldquo;Register centre&rdquo; to add a WAEC-approved spot and its
                      check-in area.
                    </p>
                  </div>
                ) : filteredCenters.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#22263C] bg-[#0E111D]/60 p-10 text-center space-y-3">
                    <Building2 className="size-7 text-slate-500 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">
                      No examination centres match your filters
                    </p>
                    <p className="text-xs text-slate-500">
                      Try adjusting your search query or reset the region and district filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCenterSearchQuery('')
                        setCenterRegionFilter('ALL')
                        setCenterDistrictFilter('ALL')
                        setCenterStatusFilter('ALL')
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] text-xs font-semibold text-white transition cursor-pointer"
                    >
                      <span>Reset filters</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#22263C] bg-[#0E111D] px-3 py-2.5">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allVisibleCentersSelected}
                          ref={(el) => { if (el) el.indeterminate = someVisibleCentersSelected && !allVisibleCentersSelected }}
                          onChange={toggleSelectAllVisibleCenters}
                          className="size-4 accent-indigo-500 cursor-pointer"
                        />
                        <span>Select all shown ({filteredCenters.length})</span>
                      </label>
                      {selectedCenterIds.size > 0 && (
                        <span className="text-xs text-slate-400">{selectedCenterIds.size} selected</span>
                      )}
                    </div>

                    {selectedCenterIds.size > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2.5">
                        <span className="text-xs font-semibold text-slate-200">{selectedCenterIds.size} selected</span>
                        <button
                          type="button"
                          onClick={() => setShowBulkDeleteConfirm(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Trash2 className="size-3.5" /> Delete Selected
                        </button>
                      </div>
                    )}

                  <div className="space-y-6">
                    {groupedCenters.map((regionGroup) => (
                      <div key={regionGroup.label} className="space-y-3">
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                          {regionGroup.label}
                          <span className="text-xs font-medium text-slate-500">
                            {regionGroup.count} {regionGroup.count === 1 ? 'centre' : 'centres'}
                          </span>
                        </h3>
                        {regionGroup.districts.map((districtGroup) => (
                          <div key={districtGroup.name} className="space-y-2">
                            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                              {districtGroup.name}
                            </h4>
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4">
                              {districtGroup.entries.map(({ center, index }) => {
                      const hasOpenInc = (center.openIncidentsCount || 0) > 0
                      const atCentre = officersAtCentreByCode[center.code || ''] || 0
                      const assigned = center.totalMonitors || 0
                      const radius = effectiveRadius(center.radius)
                      const isCustomRadius = radius !== defaultRadiusMeters
                      const menuId = center.id || center.code || `center-${index}`
                      const centerKey = center.id || center.code || `center-${index}`
                      const isSelected = selectedCenterIds.has(centerKey)
                      return (
                        <div
                          key={centerKey}
                          className={`relative flex flex-col rounded-2xl border bg-[#11131F] hover:border-indigo-500/40 transition-all duration-200 p-4 sm:p-5 shadow-md ${isSelected ? 'border-indigo-400/60 ring-1 ring-indigo-400/30' : 'border-[#22263C]'}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectCenter(centerKey)}
                                aria-label={`Select ${center.name}`}
                                className="mt-2.5 size-4 accent-indigo-500 cursor-pointer shrink-0"
                              />
                              <div className="size-10 rounded-xl bg-[#1E2B7B]/60 border border-[#F6D300]/30 flex items-center justify-center text-[#F6D300] font-semibold text-sm shrink-0">
                                {String(index + 1).padStart(2, '0')}
                              </div>
                              <div className="min-w-0">
                                <h3 className="font-semibold text-sm sm:text-base text-white leading-snug break-words">
                                  {center.name}
                                </h3>
                                <p className="text-xs text-slate-400 mt-1">
                                  {center.code ? (
                                    <>Centre code <span className="font-semibold text-slate-300 tabular-nums">{center.code}</span></>
                                  ) : (
                                    <span className="text-amber-400/85 font-medium">No centre code — click Edit to add</span>
                                  )}
                                  {center.districtName ? <> · {center.districtName}</> : null}
                                </p>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    center.verificationStatus === 'verified'
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                      : center.verificationStatus === 'provisional'
                                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                      : 'border-slate-500/30 bg-slate-500/10 text-slate-300'
                                  }`}
                                >
                                  {statusLabelForVerification(center.verificationStatus || 'unverified')}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              {centerNeedsPin(center) && (
                                <span className="rounded-full border px-2.5 py-1 text-xs font-semibold flex items-center gap-1.5 bg-amber-500/10 border-amber-500/30 text-amber-300">
                                  <MapPin className="size-3" />
                                  <span>Needs pin verification</span>
                                </span>
                              )}
                              <span
                                className={`rounded-full border px-2.5 py-1 text-xs font-semibold flex items-center gap-1.5 ${
                                  hasOpenInc
                                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                }`}
                              >
                                <span
                                  className={`size-1.5 rounded-full ${
                                    hasOpenInc ? 'bg-amber-400' : 'bg-emerald-400'
                                  }`}
                                />
                                <span>{hasOpenInc ? 'Needs attention' : 'All clear'}</span>
                              </span>
                            </div>
                          </div>

                          <p className="text-xs text-slate-400 pt-3 mt-3 border-t border-[#1E243A]">
                            <span className="font-semibold text-white tabular-nums">
                              {assigned}
                            </span>{' '}
                            {assigned === 1 ? 'officer' : 'officers'} assigned ·{' '}
                            <span className="font-semibold text-white tabular-nums">
                              {atCentre}
                            </span>{' '}
                            at the centre ·{' '}
                            <span className="font-semibold text-white tabular-nums">
                              {radius}&nbsp;m
                            </span>{' '}
                            check-in area{isCustomRadius ? ' (custom)' : ''}
                          </p>

                          {/* Actions: primary "Show on map" + ⋯ overflow menu */}
                          <div className="mt-auto relative flex items-stretch gap-2 pt-3">
                            <button
                              type="button"
                              onClick={() => handleCenterFocus(center)}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] border border-white/10 text-xs font-semibold text-white transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm min-h-[44px]"
                              title="Show this centre on the live map"
                            >
                              <MapPin className="size-3.5 text-white shrink-0" />
                              <span>Show on map</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setOpenCentreMenuId(openCentreMenuId === menuId ? null : menuId)
                              }
                              className="w-11 flex items-center justify-center rounded-xl border border-[#22263C] bg-[#161B2E] text-slate-300 hover:text-white hover:border-slate-500/50 transition cursor-pointer"
                              aria-label="More actions"
                              aria-expanded={openCentreMenuId === menuId}
                            >
                              <MoreVertical className="size-4" />
                            </button>

                            {openCentreMenuId === menuId && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Close menu"
                                  className="fixed inset-0 z-30 cursor-default"
                                  onClick={() => setOpenCentreMenuId(null)}
                                />
                                <div className="absolute right-0 bottom-full z-50 mb-1.5 w-56 overflow-hidden rounded-xl border border-[#22263C] bg-[#121629] shadow-2xl py-1 animate-in fade-in slide-in-from-bottom-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenCentreMenuId(null)
                                      setCenterModalState({ mode: 'edit', center })
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/5 hover:text-white transition cursor-pointer"
                                  >
                                    <Pencil className="size-4 shrink-0 text-slate-400" />
                                    <span>Edit check-in area</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenCentreMenuId(null)
                                      setCenterModalState({ mode: 'edit', center })
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/10 transition cursor-pointer"
                                  >
                                    <MapPin className="size-4 shrink-0 text-amber-400" />
                                    <span>Verify on Map</span>
                                  </button>
                                  <div className="my-1 border-t border-[#22263C]" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenCentreMenuId(null)
                                      setCenterToDelete(center)
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                  >
                                    <Trash2 className="size-4 shrink-0" />
                                    <span>Delete…</span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      )
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  </>
                )}
              </div>
            </>
          )}

          {/* ========================================================= */}
          {/* TAB 4: INCIDENT LOGS & AUDIT TRAIL */}
          {/* ========================================================= */}
          {activeTab === 'incidents' && (
            <>
              {/* ===== MOBILE (< lg) — strip, chips, flat activity, FAB ===== */}
              <div className="lg:hidden relative flex-1 overflow-y-auto bg-[#090A0F] font-sans">
                <div className="p-4 space-y-4 pb-32">
                  {/* Subtitle + one status chip */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-400">
                      SOS alerts and what happened, in order.
                    </p>
                    {unresolvedIncidents.length === 0 ? (
                      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-400">
                        <span className="size-1.5 rounded-full bg-emerald-400" />
                        No open incidents
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-400">
                        <span className="size-1.5 rounded-full bg-rose-500" />
                        {unresolvedIncidents.length} open
                      </span>
                    )}
                  </div>

                  {recordedIncidentsBlock}

                  {activityHistoryBlock}
                </div>

                {/* Floating Log incident button — above the tab bar */}
                <button
                  type="button"
                  onClick={() => setShowLogIncidentModal(true)}
                  className="fixed bottom-24 right-4 z-30 h-14 flex items-center gap-2 rounded-full bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] px-6 text-base font-semibold text-white shadow-lg shadow-indigo-950/50 transition cursor-pointer"
                >
                  <Plus className="size-5" />
                  Log incident
                </button>
              </div>

              {/* ===== DESKTOP (lg+) — existing console layout ===== */}
              <div className="hidden lg:block flex-1 overflow-y-auto p-5 pb-6 space-y-5 bg-[#090A0F] font-sans">
                <div className="border-b border-[#22263C] pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <p className="text-xs text-slate-400">SOS alerts and what happened, in order.</p>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    {unresolvedIncidents.length > 0 ? (
                      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-400">
                        <span className="size-2 rounded-full bg-rose-500" />
                        <span>{unresolvedIncidents.length} open</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs font-semibold text-emerald-400">
                        <span className="size-2 rounded-full bg-emerald-400" />
                        <span>No open incidents</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowLogIncidentModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] text-white px-3.5 py-2 text-xs font-semibold shadow-md border border-white/10 transition cursor-pointer"
                    >
                      <Plus className="size-3.5" />
                      <span>Log incident</span>
                    </button>
                  </div>
                </div>

                {recordedIncidentsBlock}

                {/* Activity history + safety summary */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 sm:gap-4">
                  <div className="lg:col-span-2">{activityHistoryBlock}</div>
                  {/* When an SOS comes in — the four things a controller actually does */}
                  <div className="rounded-2xl border border-[#22263C] bg-[#111422] p-4 sm:p-5 space-y-3 shadow-md">
                    <h3 className="font-semibold text-xs text-slate-300">Safety summary</h3>
                    <div className="space-y-0 text-xs divide-y divide-[#1E243A] border-y border-[#1E243A]">
                      <div className="py-2.5 flex items-center justify-between">
                        <span className="text-slate-400">Open incidents</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            incidentSummary.openIncidentsCount > 0
                              ? 'text-rose-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          {incidentSummary.openIncidentsCount}
                        </span>
                      </div>
                      <div className="py-2.5 flex items-center justify-between">
                        <span className="text-slate-400">Check-in areas clear</span>
                        <span className="text-white font-semibold tabular-nums">
                          {safeCentersCount} / {examCenters.length}
                        </span>
                      </div>
                      <div className="py-2.5 flex items-center justify-between">
                        <span className="text-slate-400">Officers at centre</span>
                        <span className="text-white font-semibold tabular-nums">
                          {verifiedOnSiteCount} of {deployedMonitorsCount}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-[#0C0F17] border border-[#22263C] text-xs text-slate-400 space-y-1.5">
                      <p className="text-slate-100 font-semibold">When an SOS comes in</p>
                      <ol className="space-y-1 leading-snug">
                        <li>
                          <span className="text-slate-200 font-semibold">1.</span> Call the officer.
                        </li>
                        <li>
                          <span className="text-slate-200 font-semibold">2.</span> Tap{' '}
                          <span className="text-slate-200">I&apos;m on it</span>.
                        </li>
                        <li>
                          <span className="text-slate-200 font-semibold">3.</span> Send help if
                          needed.
                        </li>
                        <li>
                          <span className="text-slate-200 font-semibold">4.</span> Mark{' '}
                          <span className="text-slate-200">Problem fixed</span> and add a note.
                        </li>
                      </ol>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ========================================================= */}
          {/* TAB 5: SAFETY CENTER */}
          {/* ========================================================= */}
          {activeTab === 'safety' && (
            <SafetyCenter
              session={session}
              onOpenHistory={() => setActiveTab('incidents')}
              onFeedback={setFeedback}
            />
          )}

          {/* ========================================================= */}
          {/* TAB 6: EXAMINATION TIMETABLE */}
          {/* ========================================================= */}
          {activeTab === 'timetable' && <TimetablePanel />}

          {/* ========================================================= */}
          {/* TAB 7: FIELD GROUPS — region, leader and each school by day */}
          {/* ========================================================= */}
          {activeTab === 'groups' && (
            <FieldGroupsPanel onFeedback={setFeedback} onToast={showToast} />
          )}

          {/* ========================================================= */}
          {/* TAB 8: SYSTEM SETTINGS VIEW */}
          {/* ========================================================= */}
          {activeTab === 'settings' && (
            <>
              <SystemSettingsTab
                initialSettings={systemSettings}
                session={session}
                onSave={(saved) => {
                  setSystemSettings(saved)
                  loadDashboardData(true)
                }}
                onFeedback={setFeedback}
              />
              <CycleResetSection
                onFeedback={setFeedback}
                onReset={() => loadDashboardData(true)}
              />
            </>
          )}

          {activeTab === 'history' && <HistoryPanel />}
        </main>

        <MobileBottomNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          sosCount={totalCriticalSosCount}
        />
      </div>

      {/* MODAL: REGISTER / PRE-PROVISION FIELD OFFICER */}
      <PreProvisionOfficerModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handlePreProvisionOfficer}
        examCenters={examCenters}
      />

      {/* MODAL: RESET PIN */}
      <ResetPinModal
        officer={showResetPinModal}
        onClose={() => setShowResetPinModal(null)}
        onSave={handleSaveResetPin}
      />

      {/* MODAL: REGISTER / EDIT EXAM CENTER */}
      <ExamCenterModal
        isOpen={Boolean(centerModalState)}
        mode={centerModalState?.mode || 'create'}
        initialCenter={centerModalState?.center}
        districts={districts}
        defaultRadius={defaultRadiusMeters}
        onClose={() => setCenterModalState(null)}
        onSubmit={handleSaveExamCenter}
      />

      <BulkImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={() => loadDashboardData(true)}
        existingCenterNames={new Set(examCenters.map((c) => `${c.name.trim().toLowerCase()}|${(c.districtName || '').trim().toLowerCase()}`))}
        existingCenterByNameRegion={new Map(
          examCenters
            .filter((c) => c.name && c.regionName)
            .map((c) => [
              `${c.name.trim().toLowerCase()}|${c.regionName!.trim().toLowerCase()}`,
              { id: c.id || '', code: c.code },
            ])
        )}
      />

      <ConfirmDialog
        open={showBulkDeleteConfirm}
        title={`Delete ${selectedCenterIds.size} examination centre(s)?`}
        description="This will permanently delete the selected examination centre(s) from the database. Assigned officers and incidents linked to them will be unlinked/removed as needed. This action cannot be undone."
        confirmLabel={isBulkDeleting ? 'Deleting…' : 'Delete Selected'}
        tone="danger"
        busy={isBulkDeleting}
        onConfirm={handleBulkDeleteCenters}
        onCancel={() => { if (!isBulkDeleting) setShowBulkDeleteConfirm(false) }}
      />

      {/* MODAL: LOG NEW INCIDENT */}
      <LogIncidentModal
        isOpen={showLogIncidentModal}
        onClose={() => setShowLogIncidentModal(false)}
        onSubmit={handleCreateIncident}
        examCenters={examCenters}
        officers={officers}
        currentUserId={session?.userId || 'usr-admin-hq'}
      />

      {/* MODAL: BLOCK NEW-DEVICE ACCOUNT — in-app, never a native popup */}
      <ConfirmDialog
        open={blockAccountTarget !== null}
        title={`Block ${blockAccountTarget?.name ?? ''}?`}
        description={
          <>
            They will be signed out everywhere and will not be able to sign back in. You can restore
            access at any time from the Officers page.
          </>
        }
        confirmLabel="Block account"
        tone="danger"
        busy={blockAccountBusy}
        onConfirm={async () => {
          if (!blockAccountTarget) return
          setBlockAccountBusy(true)
          const ok = await runSecurityReview({
            action: 'block',
            targetUserId: blockAccountTarget.actorId,
            name: blockAccountTarget.name,
            logId: blockAccountTarget.logId,
          })
          setBlockAccountBusy(false)
          if (ok) setBlockAccountTarget(null)
        }}
        onCancel={() => setBlockAccountTarget(null)}
      />

      {/* MODAL: OFFICER DOSSIER (Inspected by Admin) */}
      {inspectedOfficer && (
        <ProfileModal
          isOpen={Boolean(inspectedOfficer)}
          onClose={() => setInspectedOfficer(null)}
          session={{
            userId: inspectedOfficer.id,
            staffId: inspectedOfficer.staffId,
            email: inspectedOfficer.email,
            name: inspectedOfficer.name,
            phone: inspectedOfficer.phone,
            role: inspectedOfficer.role,
            status: inspectedOfficer.status,
            region: inspectedOfficer.region,
            group: inspectedOfficer.group,
            isGroupLeader: inspectedOfficer.isGroupLeader,
            assignedCenter: inspectedOfficer.assignedCenter,
            assignedCenterCode: inspectedOfficer.assignedCenterCode,
            photo: inspectedOfficer.photo,
            bio: inspectedOfficer.bio,
            mustChangePassword: inspectedOfficer.mustChangePassword,
          }}
          onDutyStatus={inspectedOfficer.dutyStatus === 'ON_DUTY' ? 'ON DUTY' : 'OFF DUTY'}
          currentCentre={
            inspectedOfficer.assignedCenter &&
            inspectedOfficer.assignedCenter !== 'Unassigned'
              ? { name: inspectedOfficer.assignedCenter, code: inspectedOfficer.assignedCenterCode }
              : null
          }
          onSave={handleSaveOfficerProfile}
        />
      )}

      {/* MODAL: CONFIRM DELETE EXAMINATION CENTER */}
      {centerToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-center-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-in fade-in"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#0F121E] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="size-5.5" />
              </div>
              <div>
                <h3 id="delete-center-title" className="text-base font-semibold text-white">
                  Delete {centerToDelete.name}? This can&apos;t be undone
                </h3>
                <p className="text-xs text-slate-400">
                  Permanently remove this centre and its check-in area
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-500/30 text-xs text-rose-300 space-y-1">
              <p className="font-semibold text-white">
                {centerToDelete.name} ({centerToDelete.code})
              </p>
              <p className="text-xs text-rose-300/90 leading-relaxed">
                This deletes the centre, unlinks all officer deployments and incidents from it, and
                removes the check-in area ({centerToDelete.radius} m). This can&apos;t be undone.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCenterToDelete(null)}
                disabled={isDeletingRecord}
                className="px-4 py-2.5 rounded-xl border border-[#22263C] bg-[#161B2E] text-xs font-semibold text-slate-300 hover:bg-[#202742] hover:text-white transition cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteCenterConfirm}
                disabled={isDeletingRecord}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-xs font-semibold text-white transition flex items-center gap-2 cursor-pointer shadow-lg shadow-rose-900/30 min-h-[44px]"
              >
                {isDeletingRecord ? (
                  <>
                    <RefreshCw className="size-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="size-3.5" />
                    <span>Delete centre</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE FIELD OFFICER */}
      {officerToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-officer-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-in fade-in"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#0F121E] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="size-5.5" />
              </div>
              <div>
                <h3 id="delete-officer-title" className="text-base font-semibold text-white">
                  Delete {officerToDelete.name.split(' ')[0]}? This can&apos;t be undone
                </h3>
                <p className="text-xs text-slate-400">
                  Permanently remove the officer and their records
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-500/30 text-xs text-rose-300 space-y-1">
              <p className="font-semibold text-white">
                {officerToDelete.name} ({formatGhanaPhone(officerToDelete.phone)})
              </p>
              <p className="text-xs text-slate-300">
                Staff ID: {officerToDelete.staffId || 'N/A'} • Assigned:{' '}
                {officerToDelete.assignedCenter || 'No centre yet'}
              </p>
              <p className="text-xs text-rose-300/90 leading-relaxed pt-1">
                This deletes the officer account, signs them out everywhere, removes their centre
                and shift assignments, and archives incident audit references. This can&apos;t be
                undone.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setOfficerToDelete(null)}
                disabled={isDeletingRecord}
                className="px-4 py-2.5 rounded-xl border border-[#22263C] bg-[#161B2E] text-xs font-semibold text-slate-300 hover:bg-[#202742] hover:text-white transition cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteOfficerConfirm}
                disabled={isDeletingRecord}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-xs font-semibold text-white transition flex items-center gap-2 cursor-pointer shadow-lg shadow-rose-900/30 min-h-[44px]"
              >
                {isDeletingRecord ? (
                  <>
                    <RefreshCw className="size-3.5 animate-spin" />
                    <span>Deleting…</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="size-3.5" />
                    <span>Delete officer</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: CONFIRM REVOKE ACCESS — destructive, locks the officer out */}
      {revokingOfficer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-officer-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-in fade-in"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#0F121E] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                <ShieldAlert className="size-5.5" />
              </div>
              <div>
                <h3 id="revoke-officer-title" className="text-base font-semibold text-white">
                  Block officer access
                </h3>
                <p className="text-xs text-slate-400">
                  They will be unable to log in until access is restored
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-500/30 text-xs text-rose-300 space-y-1">
              <p className="font-semibold text-white">
                {revokingOfficer.name} ({formatGhanaPhone(revokingOfficer.phone)})
              </p>
              <p className="text-xs text-slate-300">
                Staff ID: {revokingOfficer.staffId || 'N/A'} • Assigned:{' '}
                {revokingOfficer.assignedCenter || 'No centre yet'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRevokingOfficer(null)}
                className="px-4 py-2.5 rounded-xl border border-[#22263C] bg-[#161B2E] text-xs font-semibold text-slate-300 hover:bg-[#202742] hover:text-white transition cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const officer = revokingOfficer
                  setRevokingOfficer(null)
                  handleToggleStatus(officer)
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-xs font-semibold text-white transition flex items-center gap-2 cursor-pointer shadow-lg shadow-rose-900/30 min-h-[44px]"
              >
                <ShieldAlert className="size-3.5" />
                <span>Block Access</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
