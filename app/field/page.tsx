'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { CheckCircle2, AlertTriangle, Radio, Building2, X, Camera } from 'lucide-react'
import { getClientSession, signOutEverywhere, SessionData } from '@/lib/auth/session'
import { ProfileModal } from '@/components/profile/ProfileModal'
import { EmergencySosModal } from '@/components/emergency/EmergencySosModal'
import { FieldHeader } from '@/components/field/FieldHeader'
import { StatusCard, StatusCardState } from '@/components/field/StatusCard'
import { VenueCard } from '@/components/field/VenueCard'
import { PaperTiles, PaperAssignment } from '@/components/field/PaperTiles'
import { DayTimeline, TimelineItem } from '@/components/field/DayTimeline'
import { CheckInButton } from '@/components/field/CheckInButton'
import { SosHoldButton } from '@/components/field/SosHoldButton'
import { ReportButton } from '@/components/field/ReportButton'
import { IncidentReportSheet } from '@/components/field/IncidentReportSheet'
import { OfflineBanner } from '@/components/field/OfflineBanner'
import { TodaySchoolCard, type TeamMemberPlan } from '@/components/field/TodaySchoolCard'
import type { PickerCenter } from '@/components/field/SchoolPickerSheet'
import { visitVerificationLabel } from '@/lib/field/visit-verification'
import { VisitCheckInSheet } from '@/components/field/VisitCheckInSheet'
import { MyHistory } from '@/components/field/MyHistory'
import { useFeatureFlags } from '@/components/system/FeatureFlagProvider'
import { logTelemetry } from '@/lib/telemetry'
import { todayGmt } from '@/lib/field/group-assignment'
import { announceDataChanged, subscribeToDataChanges } from '@/lib/client/data-events'
import { UNCONFIRMED_GRACE_MS } from '@/lib/field/exceptions'
import { impliedSpeedKmh } from '@/lib/field/geo'
import { resolveEventMs, classifyArrivalDelivery, shouldRetryArrivalDelivery } from '@/lib/field/event-time'
import { deliverSos, hasSosReceipt, sosResultLabel, type SosDeliveryStatus } from '@/lib/field/sos'
import { appendDeliveryQueue, readDeliveryQueue, flushDeliveryQueue } from '@/lib/field/delivery-queue'
import {
  detectionMode,
  ensureNativeLocationReady,
  getDeviceIntegrity,
  getLastNativePosition,
  integrityWarnings,
  isNativeFieldApp,
  onNativePosition,
  openAppLocationSettings,
  openPhoneLocationSettings,
  startNativeTracking,
  stopNativeTracking,
  type DetectionMode,
  type NativePosition,
} from '@/lib/field/native'

const FieldMap = dynamic(() => import('@/components/field/FieldMap'), {
  ssr: false,
  loading: () => (
    <div className="size-full flex flex-col items-center justify-center bg-[#0C101A] text-slate-400 gap-2.5 rounded-2xl border border-[#1A2035]">
      <div className="size-7 border-2 border-[#1E2B7B] border-t-[#F6D300] rounded-full animate-spin" />
      <span className="text-xs font-medium text-slate-400">Loading Map View...</span>
    </div>
  ),
})

/**
 * Mobile section heading: a small caps label with a hairline rule.
 * Gives the single-column phone layout rhythm instead of a flat pile of cards.
 */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 px-0.5">
      <span className="shrink-0 text-xs font-medium text-slate-500">{children}</span>
      <span className="h-px flex-1 bg-[#161B2B]" aria-hidden="true" />
    </div>
  )
}

interface FieldVenue {
  id?: string
  name: string
  code: string
  zone: string
  region: string
  lat: number
  lng: number
  radiusMeters: number
}

interface FieldDutyPaper {
  paperName: string
  startTime: string | null
  endTime: string | null
  sessionSlot: string | null
}

interface FieldAssignmentState {
  venue: FieldVenue | null
  plan: { centerId: string; centerName: string | null; source: string } | null
  paper: PaperAssignment | null
  papers: FieldDutyPaper[]
  timeline: TimelineItem[]
  seriesName: string | null
  isDeployed: boolean
  nextPaper: { date: string; paperName: string; startTime: string | null } | null
  today: {
    arrival: {
      at: string
      phoneTime?: string | null
      accuracyTier: string | null
      confirmed: boolean
    } | null
    departure: { at: string; phoneTime?: string | null; duringPaper: boolean } | null
  } | null
}

interface PhotoRequestState {
  id: string
  officerId: string
  reason: string
  status: string
  createdAt: string
}

const QUEUED_SOS_KEY = 'waec_mos_queued_sos'
const QUEUED_ARRIVALS_KEY = 'waec_mos_queued_arrivals'

// Await the server receipt, but never keep an emergency control hanging forever.
// A timeout means delivery is unknown, not that the server definitely failed.
async function postSosAlert(payload: Record<string, unknown>) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    return await fetch('/api/incidents', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'include', body: JSON.stringify(payload), signal: controller.signal,
    })
  } finally { clearTimeout(timer) }
}

export default function FieldPage() {
  const { isEnabled: flagEnabled } = useFeatureFlags()
  // V1 lock: malpractice/daily reporting unlocks only when its flags go live.
  const reportLocked =
    !flagEnabled('malpractice_vault') && !flagEnabled('daily_summary_reports')
  const router = useRouter()
  const [session, setSession] = useState<SessionData | null>(null)

  // Geofence & GPS States — live GPS only, no simulator in production
  const [liveCoords, setLiveCoords] = useState<{
    lat: number
    lng: number
    accuracy: number
    speedKmh: number
    fixAt: number
  } | null>(null)
  const [gpsStatus, setGpsStatus] = useState<'searching' | 'active' | 'denied' | 'off'>('searching')
  const [activeDetection, setActiveDetection] = useState<DetectionMode>(() => detectionMode())
  const [deviceWarnings, setDeviceWarnings] = useState<string[]>([])

  // Live DB Operational States
  const [isAssignmentLoading, setIsAssignmentLoading] = useState<boolean>(true)
  const [assignment, setAssignment] = useState<FieldAssignmentState>({
    venue: null,
    plan: null,
    paper: null,
    papers: [],
    timeline: [],
    seriesName: null,
    isDeployed: false,
    nextPaper: null,
    today: null,
  })
  const [isCheckedIn, setIsCheckedIn] = useState<boolean>(false)
  const [checkInTimestamp, setCheckInTimestamp] = useState<string>('')
  const [shiftSeconds, setShiftSeconds] = useState<number>(0)
  const [isSosActive, setIsSosActive] = useState<boolean>(false)
  const [refreshIntervalMs, setRefreshIntervalMs] = useState<number>(10000)
  const [centerOptions, setCenterOptions] = useState<
    PickerCenter[]
  >([])
  const [teamMembers, setTeamMembers] = useState<TeamMemberPlan[] | null>(null)
  const [teamBusy, setTeamBusy] = useState<boolean>(false)
  const [visitOpen, setVisitOpen] = useState<boolean>(false)
  const [visitBusy, setVisitBusy] = useState<boolean>(false)
  const [rosterDate, setRosterDate] = useState<string>(() => todayGmt())
  const [teamMeta, setTeamMeta] = useState<{
    isLeader: boolean
    groupName: string | null
    regionName: string | null
  }>({ isLeader: false, groupName: null, regionName: null })

  // UI States
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false)
  const [sosModalOpen, setSosModalOpen] = useState<boolean>(false)
  const [sosDelivery, setSosDelivery] = useState<SosDeliveryStatus | null>(null)
  const [sosSending, setSosSending] = useState(false)
  const sosInFlightRef = useRef<Promise<SosDeliveryStatus> | null>(null)
  const arrivalFlushRef = useRef(false)
  const sosFlushRef = useRef(false)
  const [reportModalOpen, setReportModalOpen] = useState<boolean>(false)
  const [isOffline, setIsOffline] = useState<boolean>(false)
  const [queuedSosCount, setQueuedSosCount] = useState<number>(0)
  const [queuedArrivalCount, setQueuedArrivalCount] = useState<number>(0)
  const [photoRequest, setPhotoRequest] = useState<PhotoRequestState | null>(null)
  const [nowTick, setNowTick] = useState<number>(() => Date.now())
  const [isDesktop, setIsDesktop] = useState<boolean>(true)
  const [deviceGpsActive, setDeviceGpsActive] = useState<boolean>(false)
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null)
  const [fieldFeedback, setFieldFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  const initialSosPromptShownRef = useRef<boolean>(false)
  const initialTelemetrySentRef = useRef<string>('')
  const lastNativeFixRef = useRef<{ lat: number; lng: number; atMs: number } | null>(null)
  const gpsCleanupRef = useRef<(() => void) | null>(null)

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setFieldFeedback({ type, message })
  }, [])

  // Auto-dismiss toast after 4.5s
  useEffect(() => {
    if (!fieldFeedback) return
    const t = setTimeout(() => setFieldFeedback(null), 4500)
    return () => clearTimeout(t)
  }, [fieldFeedback])

  // Verify authentication on mount
  useEffect(() => {
    getClientSession().then((s) => {
      if (!s) {
        window.location.replace('/login')
        return
      }
      // Developer mirror: the system owner previews the officer UI inside
      // /sys-console (?sys_mirror=1) — don't bounce them to /admin.
      const isOwnerMirror =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('sys_mirror') === '1' &&
        Boolean((s as SessionData).isSystemOwner)
      if (s.role === 'ADMIN' && !isOwnerMirror) {
        window.location.replace('/admin')
        return
      }
      if ((s as any).mustChangePassword) {
        window.location.replace('/choose-pin')
        return
      }
      setSession(s)
    })
  }, [router])

  // Battery Status API (null if unsupported so we never fake 84%)
  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      ;(navigator as any)
        .getBattery?.()
        .then((battery: any) => {
          const updateBattery = () => setBatteryLevel(Math.round(battery.level * 100))
          updateBattery()
          battery.addEventListener('levelchange', updateBattery)
        })
        .catch(() => {})
    }
  }, [])

  // Real GPS watcher. Web = foreground only. APK = native foreground service
  // that keeps streaming fixes while the officer walks between exam halls.
  const applyFix = useCallback((lat: number, lng: number, accuracy: number, speedKmh: number, fixAt: number) => {
    setDeviceGpsActive(true)
    setGpsStatus('active')
    setLiveCoords({ lat, lng, accuracy, speedKmh, fixAt })
  }, [])

  const startGpsWatch = useCallback(() => {
    setGpsStatus('searching')

    if (isNativeFieldApp()) {
      setActiveDetection('native-background')
      let cancelled = false
      let listener: Awaited<ReturnType<typeof onNativePosition>> = null

      void (async () => {
        try {
          // Ask Android first. This is the prompt the officer said never appeared.
          const ready = await ensureNativeLocationReady()
          if (cancelled) return
          if (!ready.ok) {
            setDeviceGpsActive(false)
            setGpsStatus(ready.reason === 'location-services-off' ? 'off' : 'denied')
            return
          }

          // No cached fix on a fresh install is normal, not a permission denial.
          const last = await getLastNativePosition().catch(() => null)
          if (last && !cancelled) {
            lastNativeFixRef.current = {
              lat: last.latitude,
              lng: last.longitude,
              atMs: last.timestamp,
            }
            applyFix(last.latitude, last.longitude, last.accuracy, 0, last.timestamp)
          }
          if (cancelled) return

          listener = await onNativePosition((fix: NativePosition) => {
            if (cancelled) return
            const previous = lastNativeFixRef.current
            const speedKmh = previous
              ? Math.round(
                  impliedSpeedKmh(
                    { lat: previous.lat, lng: previous.lng, atMs: previous.atMs },
                    { lat: fix.latitude, lng: fix.longitude, atMs: fix.timestamp },
                  ) ?? 0,
                )
              : 0
            lastNativeFixRef.current = {
              lat: fix.latitude,
              lng: fix.longitude,
              atMs: fix.timestamp,
            }
            applyFix(fix.latitude, fix.longitude, fix.accuracy, speedKmh, fix.timestamp)
          })
          if (cancelled) {
            void listener?.remove()
            return
          }

          const started = await startNativeTracking()
          if (!started && !cancelled) {
            setDeviceGpsActive(false)
            setGpsStatus('denied')
          }
        } catch {
          if (!cancelled) {
            setDeviceGpsActive(false)
            setGpsStatus('denied')
          }
        }
      })()

      void getDeviceIntegrity()
        .then((signal) => setDeviceWarnings(integrityWarnings(signal)))
        .catch(() => setDeviceWarnings([]))

      return () => {
        cancelled = true
        void listener?.remove()
        void stopNativeTracking()
      }
    }

    setActiveDetection('web-foreground')
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setDeviceGpsActive(false)
      setGpsStatus('denied')
      return undefined
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const rawSpeed = pos.coords.speed
        const speedKmh =
          typeof rawSpeed === 'number' && !Number.isNaN(rawSpeed) && rawSpeed > 0
            ? Math.round(rawSpeed * 3.6)
            : 0
        applyFix(
          pos.coords.latitude,
          pos.coords.longitude,
          Math.round(pos.coords.accuracy),
          speedKmh,
          pos.timestamp,
        )
      },
      (err) => {
        console.warn('Geolocation access error:', err.message)
        setDeviceGpsActive(false)
        setGpsStatus('denied')
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 },
    )

    return () => navigator.geolocation.clearWatch(watchId)
  }, [applyFix])

  useEffect(() => {
    gpsCleanupRef.current = startGpsWatch() ?? null
    return () => {
      gpsCleanupRef.current?.()
      gpsCleanupRef.current = null
    }
  }, [startGpsWatch])

  /** Full restart, so a retry also reinstalls the position listener. */
  const restartGpsWatch = () => {
    gpsCleanupRef.current?.()
    gpsCleanupRef.current = startGpsWatch() ?? null
  }

  const handleRetryGps = () => {
    if (isNativeFieldApp()) {
      restartGpsWatch()
      return
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return
    setGpsStatus('searching')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDeviceGpsActive(true)
        setGpsStatus('active')
        setLiveCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          fixAt: pos.timestamp,
          speedKmh:
            typeof pos.coords.speed === 'number' &&
            !Number.isNaN(pos.coords.speed) &&
            pos.coords.speed > 0
              ? Math.round(pos.coords.speed * 3.6)
              : 0,
        })
      },
      () => {
        setDeviceGpsActive(false)
        setGpsStatus('denied')
        logTelemetry({
          eventType: 'action',
          route: window.location.pathname,
          message: 'GPS permission denied',
          metadata: { source: 'getCurrentPosition' },
        })
        showToast('error', 'Location access blocked. Enable browser GPS permissions to check in.')
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const handleOpenPhoneLocationSettings = () => {
    void openPhoneLocationSettings()
  }

  const handleOpenAppLocationSettings = () => {
    void openAppLocationSettings()
  }

  // Track responsive screen size to mount Leaflet only in the visible layout
  useEffect(() => {
    const check = () => setIsDesktop(window.innerWidth >= 1024)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  // Fetch Live Assignment, Check-In State, & Active SOS State from Neon DB
  const fetchAssignment = useCallback(
    async (silent = false) => {
      if (!session?.userId) return
      if (!silent) setIsAssignmentLoading(true)
      try {
        const url = `/api/field/duty?officerId=${encodeURIComponent(
          session.userId,
        )}&staffId=${encodeURIComponent(session.staffId || '')}`
        const res = await fetch(url)
        if (!res.ok) return
        const data = await res.json()
        if (data.success) {
          const papers: FieldDutyPaper[] = Array.isArray(data.papers) ? data.papers : []
          // "Today's paper" = the first paper that hasn't ended yet; if all
          // are done, keep the last one shown as ended.
          const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes()
          const parseMin = (raw?: string | null) => {
            if (!raw) return null
            const m = String(raw).match(/(\d{1,2}):(\d{2})/)
            return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null
          }
          const current = papers.find((p) => {
            const end = parseMin(p.endTime)
            return end === null || end >= nowMinutes
          })
          const paperAssignment: PaperAssignment | null = current
            ? {
                title: current.paperName,
                timeRange:
                  current.startTime && current.endTime
                    ? `${current.startTime} to ${current.endTime} GMT`
                    : current.startTime
                    ? `${current.startTime} GMT`
                    : 'Time not confirmed by WAEC',
                arriveBy: data.arriveBy ?? '—',
                collectBy: data.arriveBy ? `Check-in opens ${data.arriveBy}` : 'To be advised',
              }
            : null
          setAssignment({
            venue: data.venue || null,
            plan: data.plan
              ? {
                  centerId: data.plan.centerId,
                  centerName: data.venue?.name || null,
                  source: data.plan.source || 'deployment',
                }
              : null,
            paper: paperAssignment,
            papers,
            timeline: Array.isArray(data.timeline) ? data.timeline : [],
            seriesName: data.seriesName || null,
            isDeployed: Boolean(data.isDeployed),
            nextPaper: data.nextPaper || null,
            today: data.today || null,
          })
          setIsCheckedIn(Boolean(data.isCheckedIn))
          setCheckInTimestamp(data.checkInTimeFormatted || '')
          if (data.isCheckedIn && data.checkInTimeIso) {
            const elapsed = Math.max(
              0,
              Math.floor((Date.now() - Date.parse(data.checkInTimeIso)) / 1000),
            )
            setShiftSeconds(Number.isNaN(elapsed) ? 0 : elapsed)
          } else {
            setShiftSeconds(0)
          }
          const dbSos = Boolean(data.isSosActive)
          setIsSosActive(dbSos)
          if (dbSos && !initialSosPromptShownRef.current) {
            initialSosPromptShownRef.current = true
            setSosModalOpen(true)
          }
          if (typeof data.refreshIntervalMs === 'number' && data.refreshIntervalMs >= 3000) {
            setRefreshIntervalMs(data.refreshIntervalMs)
          }
        }
      } catch (err) {
        console.error('Failed to load assignment from DB:', err)
      } finally {
        if (!silent) setIsAssignmentLoading(false)
      }
    },
    [session?.userId, session?.staffId],
  )

  useEffect(() => {
    if (!session?.userId) return
    fetchAssignment(false)
    const pollMs = Math.max(refreshIntervalMs, 15000)
    const timer = setInterval(() => {
      fetchAssignment(true)
    }, pollMs)
    return () => clearInterval(timer)
  }, [session?.userId, refreshIntervalMs, fetchAssignment])

  // Today's school picker — centres come from the database, never a local list.
  const fetchCenters = useCallback(async () => {
    try {
      const res = await fetch('/api/centers')
      if (!res.ok) return
      const data = await res.json()
      const all: PickerCenter[] =
        Array.isArray(data.centers)
          ? data.centers.map((c: any) => ({
              id: c.id,
              name: c.name,
              code: c.code || null,
              region: c.regionName || null,
              lat: typeof c.lat === 'number' ? c.lat : null,
              lng: typeof c.lng === 'number' ? c.lng : null,
              radius: typeof c.radius === 'number' ? c.radius : null,
            }))
          : []
      // The picker itself filters by the group's region (with a show-all
      // toggle), so keep every centre here and let the sheet scope the list.
      setCenterOptions(all)
    } catch {
      // Leave the picker hidden — the venue card still shows the assigned school.
    }
  }, [session?.region])

  // Group board — a leader sees the whole group; an officer sees just themself.
  // Date-aware so the roster's Today/Tomorrow toggle previews tomorrow's plan.
  const fetchTeam = useCallback(async () => {
    if (!session?.userId) return
    try {
      const res = await fetch(`/api/field/team?date=${encodeURIComponent(rosterDate)}`, {
        credentials: 'include',
      })
      if (!res.ok) return
      const data = await res.json()
      if (Array.isArray(data.members)) setTeamMembers(data.members as TeamMemberPlan[])
      setTeamMeta({
        isLeader: Boolean(data.isLeader),
        groupName: data.groupName || null,
        regionName: data.regionName || null,
      })
    } catch {
      // Non-fatal — the card falls back to the officer's own plan.
    }
  }, [session?.userId, rosterDate])

  useEffect(() => {
    void fetchCenters()
    void fetchTeam()
  }, [fetchCenters, fetchTeam])

  // Live sync (no Supabase Realtime in this stack): poll the roster and
  // refetch instantly when any screen announces a data change.
  useEffect(() => {
    if (!session?.userId) return
    const timer = setInterval(() => void fetchTeam(), 30000)
    const unsubscribe = subscribeToDataChanges(() => {
      void fetchTeam()
      void fetchAssignment(true)
    })
    return () => {
      clearInterval(timer)
      unsubscribe()
    }
  }, [fetchTeam, fetchAssignment, session?.userId])

  // Rare on-request proof: HQ/leaders ask, the officer answers with one photo.
  const fetchPhotoRequest = useCallback(async () => {
    if (!session?.userId) return
    try {
      const res = await fetch('/api/field/photo-request', { credentials: 'include' })
      if (!res.ok) return
      const data = await res.json()
      const pending = (Array.isArray(data.requests) ? data.requests : []).find(
        (r: PhotoRequestState) => r.status === 'PENDING' && r.officerId === session.userId,
      )
      setPhotoRequest(pending || null)
    } catch {
      // Non-fatal — the normal evidence button still works.
    }
  }, [session?.userId])

  useEffect(() => {
    if (!session?.userId) return
    void fetchPhotoRequest()
    const timer = setInterval(() => void fetchPhotoRequest(), Math.max(refreshIntervalMs, 15000))
    return () => clearInterval(timer)
  }, [fetchPhotoRequest, refreshIntervalMs, session?.userId])

  // A leader can record why a teammate has no GPS proof. HQ still sees it as
  // unconfirmed until the officer taps "I'm here" or sends a photo.
  const handleMarkPresent = useCallback(
    async (officerId: string, reason: string) => {
      if (teamBusy) return
      setTeamBusy(true)
      try {
        const res = await fetch('/api/field/arrival', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ action: 'mark_present', officerId, reason }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast('error', data.error || 'Could not mark present.')
          return
        }
        showToast('success', 'Recorded with your name and reason as a manual attendance confirmation.')
        void fetchTeam()
        void fetchAssignment(true)
      } catch {
        showToast('error', 'Connection error while recording attendance.')
      } finally {
        setTeamBusy(false)
      }
    },
    [teamBusy, fetchTeam, fetchAssignment, showToast],
  )

  // Group leader's rare exception tool: ask one teammate for one photo.
  const handleRequestPhoto = useCallback(
    async (officerId: string, reason: string) => {
      if (teamBusy) return
      setTeamBusy(true)
      try {
        const res = await fetch('/api/field/photo-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ action: 'request', officerId, reason }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast('error', data.error || 'Could not ask for the photo.')
          return
        }
        showToast(
          'success',
          data.alreadyPending
            ? 'That officer already has a photo request waiting.'
            : 'Photo request sent. The officer will see it in their app.',
        )
      } catch {
        showToast('error', 'Connection error while asking for the photo.')
      } finally {
        setTeamBusy(false)
      }
    },
    [teamBusy, showToast],
  )

  // ---- Offline arrival queue -------------------------------------------------
  // The device keeps the time it saw the event (phoneTime); the server adds
  // serverTime when it finally receives it. HQ always gets both timestamps.
  // New events carry the originating officer ID locally. Do not replay
  // unidentified legacy arrivals or another officer's events after sign-in.
  const officerId = session?.userId
  const readQueuedArrivals = useCallback(() => {
    if (typeof window === 'undefined' || !officerId) return []
    return readDeliveryQueue(localStorage, QUEUED_ARRIVALS_KEY).filter((entry) => entry.queuedBy === officerId)
  }, [officerId])

  const queueArrival = useCallback((payload: Record<string, unknown>) => {
    if (typeof window === 'undefined' || !officerId) return false
    try {
      const next = appendDeliveryQueue(localStorage, QUEUED_ARRIVALS_KEY, { ...payload, queuedBy: officerId })
      setQueuedArrivalCount(next.filter((entry) => entry.queuedBy === officerId).length)
      return true
    } catch {
      showToast('error', 'Could not save the check-in update on this device. Reconnect and retry.')
      return false
    }
  }, [officerId, showToast])

  const flushQueuedArrivals = useCallback(async () => {
    if (!officerId || arrivalFlushRef.current) return
    arrivalFlushRef.current = true
    try {
      const result = await flushDeliveryQueue(localStorage, QUEUED_ARRIVALS_KEY,
        (entry) => entry.queuedBy === officerId,
        async ({ queuedBy: _owner, ...payload }) => {
          const res = await fetch('/api/field/arrival', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            credentials: 'include', body: JSON.stringify(payload),
          })
          const outcome = classifyArrivalDelivery(res.status)
          if (outcome !== 'delivered') return outcome
          const body = await res.json().catch(() => null)
          return body?.ok === true ? 'delivered' : 'retry'
        },
      )
      setQueuedArrivalCount(result.pending)
      if (result.rejected > 0) {
        showToast('error', `${result.rejected} offline check-in update(s) were rejected and not recorded. Contact Regional Command to reconcile them.`)
      } else if (result.delivered > 0) {
        showToast('success', `${result.delivered} offline check-in update(s) recorded by Regional Command.`)
      }
      if (result.delivered > 0) void fetchAssignment(true)
    } catch {
      showToast('error', 'Could not read or update saved check-ins. Delivery is not confirmed.')
    } finally { arrivalFlushRef.current = false }
  }, [officerId, fetchAssignment, showToast])

  const flushQueuedSos = useCallback(async () => {
    if (typeof window === 'undefined' || !officerId || sosFlushRef.current) return
    sosFlushRef.current = true
    try {
      const result = await flushDeliveryQueue(localStorage, QUEUED_SOS_KEY,
        (entry) => entry.reportedBy === officerId,
        async (payload) => {
          const res = await postSosAlert(payload)
          return await hasSosReceipt(res) ? 'delivered' : 'retry'
        },
      )
      setQueuedSosCount(result.pending)
      if (result.delivered > 0) {
        setIsSosActive(true)
        setSosDelivery('sent')
        showToast('success', 'Queued SOS recorded by Regional Command. A response is not yet confirmed.')
      } else if (result.pending > 0) {
        setSosDelivery('queued')
      }
    } catch {
      showToast('error', 'Unable to update saved SOS alerts. Call for help directly if needed.')
    } finally { sosFlushRef.current = false }
  }, [officerId, showToast])

  // Retry when a connection returns AND when an authenticated officer reopens
  // the page while online. Do not dispatch anything merely from an empty queue.
  useEffect(() => {
    if (!officerId) return
    try {
      const sos = readDeliveryQueue(localStorage, QUEUED_SOS_KEY).filter((entry) => entry.reportedBy === officerId)
      setQueuedSosCount(sos.length)
      if (sos.length) setSosDelivery('queued')
      setQueuedArrivalCount(readQueuedArrivals().length)
      if (readDeliveryQueue(localStorage, QUEUED_ARRIVALS_KEY).some((entry) => !entry.queuedBy)) {
        showToast('error', 'Older offline updates have no officer identifier. Contact Regional Command to reconcile them.')
      }
    } catch {
      showToast('error', 'Local offline storage is unavailable. Check-in and SOS delivery must be verified.')
    }
    const handleOnline = () => {
      setIsOffline(false)
      void flushQueuedSos()
      void flushQueuedArrivals()
    }
    const handleOffline = () => setIsOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    setIsOffline(!navigator.onLine)
    if (navigator.onLine) handleOnline()
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [officerId, flushQueuedArrivals, flushQueuedSos, readQueuedArrivals, showToast])

  // Keeps the "please confirm now" reminder honest without extra API calls.
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])

  // Shift Timer when checked in
  useEffect(() => {
    if (!isCheckedIn) return
    const interval = setInterval(() => {
      setShiftSeconds((prev) => prev + 1)
    }, 1000)
    return () => clearInterval(interval)
  }, [isCheckedIn])

  const formatTimer = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600)
    const mins = Math.floor((totalSec % 3600) / 60)
    const secs = totalSec % 60
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(
      secs,
    ).padStart(2, '0')}`
  }

  const activeVenue: FieldVenue | null = assignment.venue

  const officerName = session?.name || 'Field Officer'
  const centerVenue =
    activeVenue?.name ||
    (isAssignmentLoading ? session?.assignedCenter || 'Loading Venue...' : 'No Venue Assigned')
  const centerCode = activeVenue
    ? activeVenue.code
    : isAssignmentLoading
    ? session?.assignedCenterCode || ''
    : ''
  const centerZone = activeVenue?.zone || ''
  const centerRegion = activeVenue?.region || session?.region || 'Ashanti Region'
  const geofenceRadius = activeVenue?.radiusMeters || 150

  // What the profile modal shows as "Centre for today" — duty (the day's plan)
  // first, then the session value, which /api/auth/me now resolves the same way.
  const profileCentre =
    activeVenue && activeVenue.name
      ? { name: activeVenue.name, code: activeVenue.code }
      : session?.assignedCenter && session.assignedCenter !== 'Unassigned'
      ? { name: session.assignedCenter, code: session.assignedCenterCode }
      : null

  // Calculate distance in meters using Haversine
  const calculateHaversine = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3
    const dLat = ((lat2 - lat1) * Math.PI) / 180
    const dLng = ((lon2 - lon1) * Math.PI) / 180
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2)
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    return Math.round(R * c)
  }

  // Cached native fixes and a denied GPS watcher are not current presence proof.
  const gpsFresh = Boolean(liveCoords && gpsStatus === 'active' &&
    Math.abs(Date.now() - liveCoords.fixAt) <= 120_000)
  let effectiveUserLat: number | undefined = undefined
  let effectiveUserLng: number | undefined = undefined
  let distanceMeters: number | null = null
  let isInside = false

  if (liveCoords) {
    effectiveUserLat = liveCoords.lat
    effectiveUserLng = liveCoords.lng
    if (activeVenue) {
      distanceMeters = calculateHaversine(
        liveCoords.lat,
        liveCoords.lng,
        activeVenue.lat,
        activeVenue.lng,
      )
      isInside = gpsFresh && distanceMeters <= geofenceRadius
    }
  }

  // ---- Auto arrival/departure detection (dwell 2 min inside the geofence) ----
  const arrivalPostedRef = useRef<string>('')
  const departurePostedRef = useRef<string>('')
  const insideSinceRef = useRef<number | null>(null)

  const postArrival = useCallback(
    async (action: 'detect_arrival' | 'done', venueId?: string) => {
      const payload = {
        action,
        centerId: venueId,
        lat: liveCoords?.lat,
        lng: liveCoords?.lng,
        accuracyM: liveCoords?.accuracy,
        distanceMeters,
        phoneTime: new Date().toISOString(),
      }
      try {
        const res = await fetch('/api/field/arrival', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        })
        if (!res.ok && (isOffline || shouldRetryArrivalDelivery(res.status))) queueArrival(payload)
        else if (!res.ok) showToast('error', 'Check-in update was rejected. Wait for a reliable GPS fix or contact Regional Command.')
      } catch {
        // Offline or a dead gateway — keep the device timestamp for the flush.
        queueArrival(payload)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isOffline,
      liveCoords?.lat,
      liveCoords?.lng,
      liveCoords?.accuracy,
      distanceMeters,
      queueArrival,
      showToast,
    ],
  )

  useEffect(() => {
    const venueId = activeVenue?.id || activeVenue?.code || 'none'
    if (!activeVenue || liveCoords === null || !gpsFresh || distanceMeters === null) {
      insideSinceRef.current = null
      return
    }
    const inside = distanceMeters <= geofenceRadius
    if (inside) {
      if (insideSinceRef.current === null) {
        insideSinceRef.current = Date.now()
        departurePostedRef.current = ''
      }
      const dwellMs = Date.now() - insideSinceRef.current
      const key = `${new Date().toISOString().slice(0, 10)}:${venueId}`
      if (dwellMs >= 120_000 && arrivalPostedRef.current !== key) {
        arrivalPostedRef.current = key
        void postArrival('detect_arrival', activeVenue.id)
      }
      return
    }
    const wasInside = insideSinceRef.current !== null
    if (wasInside && departurePostedRef.current !== venueId) {
      departurePostedRef.current = venueId
      arrivalPostedRef.current = ''
      void postArrival('done', activeVenue.id)
    }
    insideSinceRef.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveCoords, gpsFresh, activeVenue, distanceMeters, geofenceRadius, postArrival])

  const statusCardState: StatusCardState = isCheckedIn
    ? 'checked-in'
    : !isAssignmentLoading && !activeVenue
    ? 'unassigned'
    : gpsStatus === 'denied'
    ? 'gps-denied'
    : gpsStatus === 'off'
    ? 'gps-off'
    : !liveCoords || gpsStatus === 'searching'
    ? 'gps-searching'
    : isInside
    ? 'inside'
    : 'outside'

  // Live Telemetry Heartbeat Ref (keeps interval stable across GPS ticks)
  const telemetryPayloadRef = useRef<{
    officerId: string
    lat?: number
    lng?: number
    battery: number | null
    speedKmh: number
    accuracyMeters?: number
    distanceMeters: number | null
    isSimulated: boolean
  } | null>(null)

  telemetryPayloadRef.current = session?.userId
    ? {
        officerId: session.userId,
        lat: effectiveUserLat,
        lng: effectiveUserLng,
        battery: batteryLevel,
        speedKmh: liveCoords ? liveCoords.speedKmh : 0,
        accuracyMeters: liveCoords ? liveCoords.accuracy : undefined,
        distanceMeters,
        isSimulated: false,
      }
    : null

  const sendTelemetryHeartbeat = useCallback(async () => {
    const payload = telemetryPayloadRef.current
    if (!payload || !payload.officerId || isOffline) return
    if (payload.lat === undefined || payload.lng === undefined) return
    try {
      await fetch('/api/field/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    } catch {
      // Silently retry on next scheduled heartbeat
    }
  }, [isOffline])

  useEffect(() => {
    if (!session?.userId || isOffline) return
    if (effectiveUserLat === undefined || effectiveUserLng === undefined) return
    if (initialTelemetrySentRef.current !== 'sent') {
      initialTelemetrySentRef.current = 'sent'
      sendTelemetryHeartbeat()
    }
  }, [session?.userId, isOffline, effectiveUserLat, effectiveUserLng, sendTelemetryHeartbeat])

  useEffect(() => {
    if (!session?.userId) return
    const timer = setInterval(() => {
      sendTelemetryHeartbeat()
    }, refreshIntervalMs)
    return () => clearInterval(timer)
  }, [session?.userId, refreshIntervalMs, sendTelemetryHeartbeat])

  // Handle Duty Check-In (strictly persisted in Neon DB)
  // ---- Photo evidence: capture → burn watermark → upload ----
  const evidenceInputRef = useRef<HTMLInputElement>(null)
  const [evidenceBusy, setEvidenceBusy] = useState(false)
  const fulfillAfterUploadRef = useRef<string | null>(null)

  const fulfillPhotoRequest = useCallback(async (requestId: string) => {
    try {
      const res = await fetch('/api/field/photo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'fulfill', requestId }),
      })
      if (!res.ok) return false
      setPhotoRequest(null)
      return true
    } catch {
      return false
    }
  }, [])

  const handleEvidencePick = useCallback(
    async (file: File | undefined) => {
      if (!file || !session?.userId) return
      setEvidenceBusy(true)
      try {
        const dataUrlIn = await new Promise<string>((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(r.result as string)
          r.onerror = () => reject(new Error('read failed'))
          r.readAsDataURL(file)
        })

        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image()
          i.onload = () => resolve(i)
          i.onerror = () => reject(new Error('bad image'))
          i.src = dataUrlIn
        })

        // Downscale to a sensible proof size
        const MAX_W = 1280
        const scale = Math.min(1, MAX_W / img.width)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('no canvas')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

        // Watermark block: dark translucent strip with two lines of text
        const wmHeight = Math.max(54, Math.round(canvas.height * 0.075))
        const y = canvas.height - wmHeight
        ctx.fillStyle = 'rgba(8, 11, 19, 0.82)'
        ctx.fillRect(0, y, canvas.width, wmHeight)
        ctx.fillStyle = '#FBBF24'
        ctx.fillRect(0, y, canvas.width, 3)

        const now = new Date()
        const dateStr = now.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'Africa/Accra',
        })
        const timeStr =
          now.toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
            timeZone: 'Africa/Accra',
          }) + ' GMT'

        const schoolLine = `${centerVenue}`
        const locationLine = `${centerZone ? centerZone.replace(' Examination Zone', '') : ''}${
          centerRegion ? `, ${centerRegion}` : ''
        } · ${dateStr} · ${timeStr}`
        const officerLine = `${officerName}${session.staffId ? ` (${session.staffId})` : ''}${
          centerCode ? ` · Code ${centerCode}` : ''
        }`

        const pad = Math.round(canvas.width * 0.03)
        ctx.textBaseline = 'alphabetic'
        ctx.fillStyle = '#FFFFFF'
        ctx.font = `700 ${Math.round(wmHeight * 0.32)}px Inter, system-ui, sans-serif`
        ctx.fillText(schoolLine, pad, y + Math.round(wmHeight * 0.42), canvas.width - pad * 2)
        ctx.fillStyle = 'rgba(255,255,255,0.92)'
        ctx.font = `500 ${Math.round(wmHeight * 0.22)}px Inter, system-ui, sans-serif`
        ctx.fillText(locationLine, pad, y + Math.round(wmHeight * 0.72), canvas.width - pad * 2)
        ctx.fillStyle = 'rgba(255,255,255,0.72)'
        ctx.font = `600 ${Math.round(wmHeight * 0.17)}px Inter, system-ui, sans-serif`
        ctx.fillText(officerLine, pad, y + Math.round(wmHeight * 0.94), canvas.width - pad * 2)

        const stamped = canvas.toDataURL('image/jpeg', 0.85)
        const stampText = `${schoolLine} · ${locationLine} · ${officerLine}`

        const res = await fetch('/api/field/evidence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ dataUrl: stamped, watermark: stampText }),
        })
        if (!res.ok) {
          const data = await res.json().catch(() => ({}))
          showToast('error', data.error || 'Could not save the photo proof.')
          return
        }
        const requestToFulfill = fulfillAfterUploadRef.current
        fulfillAfterUploadRef.current = null
        if (requestToFulfill) {
          const sent = await fulfillPhotoRequest(requestToFulfill)
          showToast(
            sent ? 'success' : 'error',
            sent
              ? 'Photo proof sent to Regional Command.'
              : 'Photo saved. Could not mark the request as answered — try again.',
          )
        } else {
          showToast('success', 'Photo proof saved with watermark.')
        }
      } catch {
        showToast('error', 'Could not process that photo. Try again.')
      } finally {
        setEvidenceBusy(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      session,
      centerVenue,
      centerZone,
      centerRegion,
      centerCode,
      officerName,
      showToast,
      fulfillPhotoRequest,
    ],
  )

  // Handle Duty Check-Out (strictly persisted in Neon DB)
  const handleCheckOut = async () => {
    if (!session?.userId) return
    if (isOffline) {
      showToast('error', 'Network offline. Reconnect to conclude and log your shift.')
      return
    }

    try {
      const res = await fetch('/api/field/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          officerId: session.userId,
          action: 'CHECK_OUT',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast('error', data.error || 'Failed to conclude duty shift.')
        return
      }
      setIsCheckedIn(false)
      setCheckInTimestamp('')
      setShiftSeconds(0)
      void fetch('/api/field/arrival', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'done' }),
      }).catch(() => {})
      showToast('success', 'Shift concluded and recorded in duty log.')
      void fetchAssignment(true)
    } catch {
      showToast('error', 'Connection error while concluding shift.')
    }
  }

  // Distinguish confirmed receipt, durable offline queue and unknown/failed
  // delivery. Never set the active beacon until the server returns a receipt.
  const dispatchSosIncident = useCallback(async (notes?: string): Promise<SosDeliveryStatus> => {
    if (!session?.userId) return 'failed'
    if (sosInFlightRef.current) return sosInFlightRef.current
    if (isSosActive) return 'sent'
    if (queuedSosCount > 0) {
      if (navigator.onLine) void flushQueuedSos()
      return 'queued'
    }
    const reporterId = session.userId
    const offline = isOffline || !navigator.onLine
    const payload = {
      reportedBy: reporterId, centerCode, centerName: centerVenue,
      lat: effectiveUserLat, lng: effectiveUserLng, battery: batteryLevel,
      distanceMeters, isSos: true, category: 'SOS', severity: 'CRITICAL',
      description: notes?.trim() || `Field officer ${officerName} triggered an emergency SOS at ${centerVenue}.`,
    }
    logTelemetry({ eventType: 'action', route: window.location.pathname,
      message: 'SOS triggered', metadata: { offline, centerName: centerVenue } })
    setSosSending(true)
    const pending = deliverSos({
      offline,
      save: () => {
        const next = appendDeliveryQueue(localStorage, QUEUED_SOS_KEY, payload)
        setQueuedSosCount(next.filter((entry) => entry.reportedBy === reporterId).length)
      },
      send: () => postSosAlert(payload),
    })
    sosInFlightRef.current = pending
    try {
      const result = await pending
      setSosDelivery(result)
      if (result === 'sent') setIsSosActive(true)
      else if (result === 'failed') showToast('error', sosResultLabel(result))
      return result
    } finally { sosInFlightRef.current = null; setSosSending(false) }
  }, [session?.userId, isSosActive, queuedSosCount, flushQueuedSos, centerCode, centerVenue,
    effectiveUserLat, effectiveUserLng, batteryLevel, distanceMeters, officerName, isOffline, showToast])

  const handleTriggerSos = async (): Promise<SosDeliveryStatus> => {
    // The direct-call option must be available even while the server is slow.
    if (!isSosActive && !queuedSosCount) setSosDelivery(null)
    setSosModalOpen(true)
    const result = await dispatchSosIncident()
    setSosDelivery(result)
    return result
  }

  // Routine issue report — deliberately separate from the emergency SOS path.
  const submitIncidentReport = useCallback(
    async ({ category, description }: { category: string; description: string }) => {
      const res = await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description,
          category,
          severity: 'MEDIUM',
          isSos: false,
          centerCode,
          centerName: centerVenue,
          lat: effectiveUserLat,
          lng: effectiveUserLng,
          battery: batteryLevel,
          distanceMeters,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Could not send report.')
      }
      setReportModalOpen(false)
      showToast('success', 'Report sent to Regional Command.')
    },
    [
      batteryLevel,
      centerCode,
      centerVenue,
      distanceMeters,
      effectiveUserLat,
      effectiveUserLng,
      showToast,
    ],
  )

  // Strict DB-PIN-verified SOS Stand Down
  const handleStandDownSos = async (pin: string): Promise<{ ok: boolean; error?: string }> => {
    if (!session?.userId) return { ok: false, error: 'Active officer session required.' }
    try {
      const res = await fetch('/api/incidents', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'STAND_DOWN',
          officerId: session.userId,
          pin,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return {
          ok: false,
          error: data.error || 'Invalid 4-digit security PIN. Emergency alert remains active.',
        }
      }
      setIsSosActive(false)
      setSosDelivery(null)
      showToast('success', 'Emergency SOS alert stood down and verified.')
      void fetchAssignment(true)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Network error verifying stand-down PIN.' }
    }
  }

  // Submit one inspection visit: centre + GPS + live photo. The server
  // re-checks the geofence, matches the timetable paper and snapshots names.
  const handleSubmitVisit = useCallback(
    async (centerId: string, photoDataUrl: string) => {
      if (!session?.userId || visitBusy) return
      setVisitBusy(true)
      const currentFix = liveCoords && gpsStatus === 'active' &&
        Math.abs(Date.now() - liveCoords.fixAt) <= 120_000 ? liveCoords : null
      try {
        const res = await fetch('/api/field/inspections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            centerId,
            lat: currentFix?.lat ?? null,
            lng: currentFix?.lng ?? null,
            accuracyM: currentFix?.accuracy == null ? undefined : Math.round(currentFix.accuracy),
            photoDataUrl,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast('error', data.error || 'Could not record your visit.')
          return
        }
        setVisitOpen(false)
        if (data.visit?.needsReview) {
          showToast('success', `Visit submitted for command review. ${visitVerificationLabel(data.visit.geofenceStatus)}. Attendance not confirmed.`)
        } else if (!data.visit?.arrivalConfirmed) {
          showToast('error', 'Photo visit recorded, but attendance confirmation was not verified. Contact Regional Command.')
        } else {
          showToast('success', 'Visit recorded and arrival confirmed.')
        }
        announceDataChanged()
        void fetchAssignment(true)
        void fetchTeam()
      } catch {
        showToast('error', 'Connection error while recording your visit.')
      } finally {
        setVisitBusy(false)
      }
    },
    [session?.userId, liveCoords, gpsStatus, visitBusy, showToast, fetchAssignment, fetchTeam],
  )

  // Officer chooses their OWN school for the roster date (verbal dispatch:
  // leaders do not assign in the app; officers record their own selection).
  const handleSelectOwnSchool = useCallback(
    async (centerId: string, dateStr: string) => {
      if (!centerId || !session?.userId || teamBusy) return
      setTeamBusy(true)
      try {
        const res = await fetch('/api/field/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ officerId: session.userId, centerId, date: dateStr }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast('error', data.error || 'Could not save your school.')
          return
        }
        showToast(
          'success',
          dateStr === todayGmt() ? 'Your school today is saved.' : 'School saved for tomorrow.',
        )
        announceDataChanged()
        if (dateStr === todayGmt()) void fetchAssignment(true)
        void fetchTeam()
      } catch {
        showToast('error', 'Connection error while saving your school.')
      } finally {
        setTeamBusy(false)
      }
    },
    [session?.userId, teamBusy, fetchAssignment, fetchTeam, showToast],
  )

  // Persist Field Officer profile updates directly to Neon DB
  const handleSaveProfile = async (updated: Partial<SessionData>): Promise<boolean> => {
    if (!session?.userId) return false
    const res = await fetch('/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: session.userId,
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        pin: updated.pin,
        photo: updated.photo,
        bio: updated.bio,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save profile to database.')
    }
    const { pin: _writeOnlyPin, ...profile } = updated
    setSession((prev) => (prev ? { ...prev, ...profile, pin: undefined } : null))
    showToast('success', 'Profile details saved to database.')
    return true
  }

  const handleLogout = () => {
    signOutEverywhere().finally(() => {
      window.location.replace('/login')
    })
  }

  const paperAssignment: PaperAssignment | null = assignment.paper
  const todayTimeline: TimelineItem[] = assignment.timeline

  // Honest empty state when nothing is on today — say what's next, in plain words.
  const emptyDutyCard =
    !isAssignmentLoading && !paperAssignment ? (
      <div className="w-full rounded-2xl border border-[#1C2337] bg-[#0F121E] p-4 text-center select-none">
        <Building2 className="size-6 text-slate-500 mx-auto mb-1.5" />
        <p className="text-xs font-semibold text-slate-200">No paper deployed for today</p>
        <p className="text-xs text-slate-500 mt-1 leading-snug">
          {assignment.isDeployed
            ? assignment.seriesName
              ? `You're deployed to ${assignment.seriesName}.`
              : "You're deployed this series."
            : 'You are not deployed to an exam centre yet.'}
        </p>
        {assignment.nextPaper ? (
          <p className="text-xs text-slate-400 mt-2 tabular-nums">
            Next up:{' '}
            <span className="text-slate-200 font-semibold">
              {new Date(`${assignment.nextPaper.date}T00:00:00Z`).toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
              {' · '}
              {assignment.nextPaper.paperName}
              {assignment.nextPaper.startTime ? ` · ${assignment.nextPaper.startTime}` : ''}
            </span>
          </p>
        ) : null}
      </div>
    ) : null

  const todaySchoolCard = (
    <>
      <TodaySchoolCard
        selfOfficerId={session?.userId}
        selfName={session?.name}
        selfPlan={assignment.plan}
        members={teamMembers}
        isLeader={teamMeta.isLeader || Boolean(session?.isGroupLeader)}
        groupName={teamMeta.groupName || session?.group}
        regionName={teamMeta.regionName || session?.region}
        rosterDate={rosterDate}
        onRosterDateChange={setRosterDate}
        centerOptions={centerOptions}
        onSelectOwnSchool={(centerId, date) => void handleSelectOwnSchool(centerId, date)}
        onMarkPresent={handleMarkPresent}
        onRequestPhoto={handleRequestPhoto}
        busy={teamBusy}
      />
      <MyHistory />
    </>
  )

  const pendingArrival = assignment.today?.arrival
  const pendingArrivalMs =
    resolveEventMs(pendingArrival?.at, pendingArrival?.phoneTime) ?? Number.NaN
  const unconfirmedMinutes =
    pendingArrival && !Number.isNaN(pendingArrivalMs)
      ? Math.max(0, Math.floor((nowTick - pendingArrivalMs) / 60_000))
      : 0
  // If the officer is already checked in, the arrival is considered confirmed;
  // do not show the confirmation notice even if the 10-min grace period passed.
  const isConfirmationOverdue =
    Boolean(pendingArrival && !pendingArrival.confirmed && !isCheckedIn) &&
    unconfirmedMinutes >= UNCONFIRMED_GRACE_MS / 60_000

  const confirmationNotice =
    pendingArrival && !pendingArrival.confirmed && !isCheckedIn ? (
      <div
        role="status"
        className={`w-full rounded-xl border px-3.5 py-2.5 flex items-center gap-2 ${
          isConfirmationOverdue
            ? 'border-amber-500/60 bg-amber-500/15'
            : 'border-amber-500/40 bg-amber-500/10'
        }`}
      >
        <span className="size-2 rounded-full bg-amber-400 shrink-0" />
        <span className="flex-1 leading-snug text-xs text-amber-200">
          {isConfirmationOverdue ? (
            <>
              <strong>Please confirm now.</strong> We detected you at the centre{' '}
              {unconfirmedMinutes} minutes ago and Regional Command has not seen your confirmation.
            </>
          ) : (
            <>
              We detected you at the centre. Tap <strong>I&apos;m here</strong> to confirm for
              Regional Command.
            </>
          )}
        </span>
      </div>
    ) : null

  const detectionNote =
    activeDetection === 'native-background' ? (
      <p className="text-xs leading-snug text-slate-400 font-sans">
        Your phone records location even while the app is in the background. Keep the &ldquo;WAEC
        field tracking&rdquo; notification on.
      </p>
    ) : (
      <p className="text-xs leading-snug text-slate-400 font-sans">
        On the web, location is checked only while this page is open. It cannot see you when the
        page is closed.
      </p>
    )

  const photoRequestBanner = photoRequest ? (
    <div
      role="status"
      className="w-full rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2.5 flex flex-col gap-2"
    >
      <input
        ref={evidenceInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void handleEvidencePick(f)
        }}
      />
      <div className="flex items-start gap-2">
        <Camera className="size-4 text-sky-300 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-sky-200">One photo requested</p>
          <p className="text-xs leading-snug text-sky-100/85 mt-0.5">
            {photoRequest.reason}. The photo will carry the school, date, time and your name.
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={evidenceBusy}
        onClick={() => {
          fulfillAfterUploadRef.current = photoRequest.id
          evidenceInputRef.current?.click()
        }}
        className="h-11 w-full rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
      >
        {evidenceBusy ? 'Saving photo…' : 'Take the requested photo'}
      </button>
    </div>
  ) : null

  return (
    <div className="min-h-screen w-full bg-[#070913] text-zinc-100 flex flex-col font-sans select-none antialiased">
      {/* App chrome — banners and header stay pinned while the officer scrolls */}
      <div className="sticky top-0 z-30 shrink-0">
        {/* Offline Alert Banner */}
        <OfflineBanner isOffline={isOffline} queuedCount={queuedSosCount + queuedArrivalCount} />

        {deviceWarnings.length > 0 ? (
          <div
            role="status"
            className="w-full border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs leading-snug text-amber-200 font-sans"
          >
            <strong>Phone check:</strong> {deviceWarnings.join(' ')}
          </div>
        ) : null}

        {queuedSosCount > 0 && (
          <div role="alert" className="flex items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-950 px-4 py-2 text-xs text-amber-200">
            <span>SOS saved on this device — not delivered yet. Call directly if you need urgent help.</span>
            <button type="button" className="shrink-0 rounded-lg border border-amber-400/40 px-3 py-2" onClick={() => { setSosDelivery('queued'); setSosModalOpen(true); if (navigator.onLine) void flushQueuedSos() }}>View / retry</button>
          </div>
        )}

        {/* Active SOS Beacon Banner (persisted across reloads until stood down or resolved) */}
        {isSosActive && (
          <div className="w-full bg-red-600/20 border-b border-red-500/40 px-4 py-2 flex items-center justify-between text-xs text-red-200">
            <div className="flex items-center gap-2 font-semibold">
              <Radio className="size-4 text-red-400 shrink-0" />
              <span>SOS recorded by Regional Command — response not confirmed</span>
            </div>
            <button
              type="button"
              onClick={() => setSosModalOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition cursor-pointer shrink-0"
            >
              View alert
            </button>
          </div>
        )}

        {/* Main Field Header */}
        <FieldHeader
          session={session}
          zoneName={centerZone}
          batteryLevel={batteryLevel}
          isGpsActive={deviceGpsActive}
          onOpenProfile={() => setShowProfileModal(true)}
          onLogout={handleLogout}
        />
      </div>

      {/* Floating Feedback Toast */}
      {fieldFeedback && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-[600] flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg max-w-[92vw] ${
            fieldFeedback.type === 'error'
              ? 'border-rose-500/40 bg-[#1A0D12]/95 text-rose-300'
              : 'border-emerald-500/35 bg-[#0C1814]/95 text-emerald-300'
          }`}
        >
          {fieldFeedback.type === 'error' ? (
            <AlertTriangle className="size-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
          )}
          <span>{fieldFeedback.message}</span>
          <button
            type="button"
            onClick={() => setFieldFeedback(null)}
            className="ml-1 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* ============================================================ */}
      {/* --- RESPONSIVE LAYOUT CONTAINER --- */}
      {/* ============================================================ */}

      {/* 1. MOBILE VIEWPORT (< 1024px): single column with native-app rhythm */}
      <div className="flex-1 lg:hidden w-full">
        <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pt-4 pb-[calc(12rem_+_env(safe-area-inset-bottom))]">
          {/* Check-in status */}
          <section className="flex flex-col gap-2.5">
            <SectionLabel>Check-in status</SectionLabel>
            <StatusCard
              state={statusCardState}
              distanceMeters={distanceMeters ?? 0}
              geofenceRadius={geofenceRadius}
              checkInTime={checkInTimestamp || 'Just now'}
              elapsedFormatted={formatTimer(shiftSeconds)}
              onRetryGps={handleRetryGps}
              onOpenLocationSettings={handleOpenPhoneLocationSettings}
              onOpenAppSettings={handleOpenAppLocationSettings}
            />
            <div className="rounded-xl border border-[#161B2B] bg-[#0B0E18] px-3.5 py-2.5">
              {detectionNote}
            </div>
          </section>

          {/* Today's duty */}
          <section className="flex flex-col gap-2.5">
            <SectionLabel>Today&apos;s duty</SectionLabel>
            {isAssignmentLoading ? (
              <div className="h-[88px] rounded-2xl border border-[#1C2337] bg-[#0F121E]" />
            ) : (
              emptyDutyCard ?? <PaperTiles assignment={paperAssignment} />
            )}
            {confirmationNotice}
            {photoRequestBanner}
            {!isCheckedIn && !isAssignmentLoading && (!isInside || !activeVenue) && (
              <button type="button" onClick={() => setVisitOpen(true)}
                className="h-11 w-full rounded-xl border border-amber-500/30 text-sm font-semibold text-amber-200 bg-amber-500/5 hover:bg-amber-500/10">
                Submit visit for review
              </button>
            )}
            {pendingArrival && !pendingArrival.confirmed && !isCheckedIn && isInside && Boolean(activeVenue) && (
              <button
                type="button"
                onClick={() => setVisitOpen(true)}
                className="h-12 w-full rounded-xl border border-white/10 bg-[#1E2B7B] text-sm font-semibold text-white transition hover:bg-[#28389E] cursor-pointer"
              >
                Confirm — I&apos;m here
              </button>
            )}
          </section>

          {/* Venue and roster come after the primary duty and check-in state. */}
          <section className="flex flex-col gap-2.5">
            <SectionLabel>Your centre &amp; group</SectionLabel>
            {activeVenue && <VenueCard venueName={centerVenue} venueCode={centerCode} zoneName={centerZone} regionName={centerRegion} />}
            {todaySchoolCard}
          </section>

          {activeVenue && !isDesktop && (
            <section className="flex flex-col gap-2.5">
              <SectionLabel>Centre map</SectionLabel>
              <div className="relative h-[240px] w-full shrink-0">
                <FieldMap centerName={centerVenue} centerCode={centerCode} centerLat={activeVenue.lat}
                  centerLng={activeVenue.lng} radiusMeters={geofenceRadius} isInside={isInside}
                  distanceMeters={distanceMeters} userLat={effectiveUserLat} userLng={effectiveUserLng} />
              </div>
            </section>
          )}

          {/* Schedule — the card carries its own expand header */}
          {todayTimeline.length > 0 && <DayTimeline items={todayTimeline} collapsible={true} />}

          <p className="px-2 text-center text-xs leading-snug text-slate-500 select-none">
            In danger? Hold Emergency SOS to send an alert. Call directly if immediate help is needed.
          </p>
        </div>
      </div>

      {/* Mobile action dock — the primary action never scrolls away */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#1A2035] bg-[#0A0D18] lg:hidden">
        <div className="mx-auto w-full max-w-md px-4 pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1">
              <CheckInButton
                isInside={isInside && Boolean(activeVenue)}
                distanceMeters={gpsFresh ? distanceMeters : null}
                geofenceRadius={geofenceRadius}
                isCheckedIn={isCheckedIn}
                hasAssignedCentre={Boolean(activeVenue)}
                assignmentLoading={isAssignmentLoading}
                onCheckIn={() => setVisitOpen(true)}
                onCheckOut={handleCheckOut}
              />
            </div>
            <div className="flex w-[92px] shrink-0">
              <ReportButton
                onOpenReport={() => setReportModalOpen(true)}
                heightClass="h-[60px]"
                locked={reportLocked}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 2. DESKTOP VIEWPORT (>= 1024px): Two columns with 20px gap */}
      <div className={`hidden lg:flex flex-1 p-5 gap-5 mx-auto w-full items-start pb-24 ${activeVenue ? 'max-w-7xl' : 'max-w-3xl'}`}>
        {isDesktop && activeVenue && (
          <div className="flex-1 sticky top-20 h-[calc(100vh-100px)] min-h-[420px] flex flex-col">
            <FieldMap centerName={centerVenue} centerCode={centerCode} centerLat={activeVenue.lat}
              centerLng={activeVenue.lng} radiusMeters={geofenceRadius} isInside={isInside}
              distanceMeters={distanceMeters} userLat={effectiveUserLat} userLng={effectiveUserLng} />
          </div>
        )}

        {/* Primary duty, roster and actions */}
        <div className={`${activeVenue ? 'w-[460px]' : 'w-full'} flex flex-col gap-3.5 shrink-0`}>
          <div className="space-y-3.5">
            {/* Status Card */}
            <StatusCard
              state={statusCardState}
              distanceMeters={distanceMeters ?? 0}
              geofenceRadius={geofenceRadius}
              checkInTime={checkInTimestamp || 'Just now'}
              elapsedFormatted={formatTimer(shiftSeconds)}
              onRetryGps={handleRetryGps}
              onOpenLocationSettings={handleOpenPhoneLocationSettings}
              onOpenAppSettings={handleOpenAppLocationSettings}
            />
            {detectionNote}

            {/* Venue Card */}
            {activeVenue && <VenueCard venueName={centerVenue} venueCode={centerCode} zoneName={centerZone} regionName={centerRegion} />}

            {/* Paper / Arrive Tiles */}
            {emptyDutyCard ?? <PaperTiles assignment={paperAssignment} />}

            {todaySchoolCard}

            {/* Today Timeline */}
            {todayTimeline.length > 0 && <DayTimeline items={todayTimeline} />}
          </div>

          {/* Action Dock (Pinned to panel bottom) */}
          <div className="sticky bottom-0 z-20 space-y-2.5 rounded-xl border border-[#1A2035] bg-[#0A0D18] p-3">
            {confirmationNotice}
            {photoRequestBanner}
            {!isCheckedIn && !isAssignmentLoading && (!isInside || !activeVenue) && (
              <button type="button" onClick={() => setVisitOpen(true)}
                className="h-11 w-full rounded-xl border border-amber-500/30 text-sm font-semibold text-amber-200 bg-amber-500/5 hover:bg-amber-500/10">
                Submit visit for review
              </button>
            )}
            {pendingArrival && !pendingArrival.confirmed && !isCheckedIn && isInside && Boolean(activeVenue) && (
              <button
                type="button"
                onClick={() => setVisitOpen(true)}
                className="w-full h-11 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] text-xs font-semibold text-white transition cursor-pointer border border-white/10"
              >
                Confirm — I&apos;m here
              </button>
            )}
            <CheckInButton
              isInside={isInside && Boolean(activeVenue)}
              distanceMeters={gpsFresh ? distanceMeters : null}
              geofenceRadius={geofenceRadius}
              isCheckedIn={isCheckedIn}
              hasAssignedCentre={Boolean(activeVenue)}
              assignmentLoading={isAssignmentLoading}
              onCheckIn={() => setVisitOpen(true)}
              onCheckOut={handleCheckOut}
            />

            <ReportButton
              onOpenReport={() => setReportModalOpen(true)}
              locked={reportLocked}
            />

            <p className="text-xs text-slate-500 text-center select-none pt-1">
              Keyboard: focus Emergency SOS and hold Space for 1 second.
            </p>
          </div>
        </div>
      </div>

      {/* Emergency trigger — always reachable in the phone thumb zone */}
      {flagEnabled('sos_alerts') ? (
        <SosHoldButton onTriggerSos={handleTriggerSos} isOffline={isOffline} variant="floating" />
      ) : null}

      {/* Arrival check-in: centre + GPS + live photo → inspection record */}
      <VisitCheckInSheet
        open={visitOpen}
        centers={centerOptions}
        initialCenterId={
          assignment.plan?.centerId || activeVenue?.id ||
          centerOptions.find((c) => c.id && c.code && activeVenue && c.code === activeVenue.code)?.id ||
          null
        }
        defaultRegion={session?.region || undefined}
        gps={
          liveCoords && gpsFresh
            ? {
                lat: liveCoords.lat,
                lng: liveCoords.lng,
                accuracyM: liveCoords.accuracy ?? null,
                inside: isInside,
                distanceM: distanceMeters,
              }
            : null
        }
        busy={visitBusy}
        onClose={() => setVisitOpen(false)}
        onSubmit={(centerId, photoDataUrl) => void handleSubmitVisit(centerId, photoDataUrl)}
      />

      {/* Emergency SOS confirmation / stand-down */}
      <EmergencySosModal
        isOpen={sosModalOpen}
        onClose={() => setSosModalOpen(false)}
        initialTriggered={isSosActive}
        deliveryStatus={sosDelivery}
        sending={sosSending}
        officerName={officerName}
        venueName={centerVenue}
        centerCode={centerCode}
        coords={
          effectiveUserLat !== undefined && effectiveUserLng !== undefined
            ? {
                lat: `${effectiveUserLat.toFixed(4)}° ${effectiveUserLat >= 0 ? 'N' : 'S'}`,
                lng: `${Math.abs(effectiveUserLng).toFixed(4)}° ${
                  effectiveUserLng >= 0 ? 'E' : 'W'
                }`,
                acc: liveCoords ? `±${liveCoords.accuracy}m` : 'Unavailable',
              }
            : { lat: '--', lng: '--', acc: 'Acquiring' }
        }
        batteryLevel={typeof batteryLevel === 'number' ? `${batteryLevel}%` : '--%'}
        onDispatchSos={dispatchSosIncident}
        onStandDown={handleStandDownSos}
      />

      {/* Routine issues — kept separate from the emergency path */}
      <IncidentReportSheet
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        onSubmit={submitIncidentReport}
        centerName={centerVenue}
        isOffline={isOffline}
      />

      {/* Officer Profile Modal */}
      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        session={session}
        onDutyStatus={isCheckedIn ? 'ON DUTY' : 'STANDBY'}
        currentCentre={profileCentre}
        onSave={handleSaveProfile}
        onLogout={handleLogout}
      />
    </div>
  )
}
