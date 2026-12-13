'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import {
  CheckCircle2,
  AlertTriangle,
  Radio,
  Building2,
  X,
  Loader2,
  MapPin,
  Check,
  Navigation,
} from 'lucide-react'
import { getClientSession, signOutEverywhere, SessionData } from '@/lib/auth/session'
import { ProfileModal } from '@/components/profile/ProfileModal'
import { EmergencySosModal } from '@/components/emergency/EmergencySosModal'
import { FieldHeader } from '@/components/field/FieldHeader'
import { DayTimeline, TimelineItem } from '@/components/field/DayTimeline'
import { SosHoldButton } from '@/components/field/SosHoldButton'
import { OfflineBanner } from '@/components/field/OfflineBanner'
import { HeroStatusCard } from '@/components/field/HeroStatusCard'
import { TodayCard } from '@/components/field/TodayCard'
import { MyTeamRow, type TeamMemberPlan } from '@/components/field/MyTeamRow'
import { SchoolPickerSheet } from '@/components/field/SchoolPickerSheet'
import { useFeatureFlags } from '@/components/system/FeatureFlagProvider'
import { logTelemetry } from '@/lib/telemetry'
import { todayGmt } from '@/lib/field/group-assignment'
import { announceDataChanged, subscribeToDataChanges } from '@/lib/client/data-events'
import { impliedSpeedKmh } from '@/lib/field/geo'
import { resolveEventMs, shouldRetryArrivalDelivery } from '@/lib/field/event-time'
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

/** Today's paper as mapped from the duty API for display in the Today card. */
interface PaperAssignment {
  title: string
  timeRange: string
  arriveBy: string
  collectBy: string
}

interface FieldVenue {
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

const QUEUED_SOS_KEY = 'waec_mos_queued_sos'
const QUEUED_ARRIVALS_KEY = 'waec_mos_queued_arrivals'

export default function FieldPage() {
  const { isEnabled: flagEnabled } = useFeatureFlags()
  const router = useRouter()
  const [session, setSession] = useState<SessionData | null>(null)

  // Geofence & GPS States — live GPS only, no simulator in production
  const [liveCoords, setLiveCoords] = useState<{
    lat: number
    lng: number
    accuracy: number
    speedKmh: number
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
    { id: string; name: string; code?: string | null; region?: string | null }[]
  >([])
  const [teamMembers, setTeamMembers] = useState<TeamMemberPlan[] | null>(null)
  const [teamBusy, setTeamBusy] = useState<boolean>(false)
  const [rosterDate, setRosterDate] = useState<string>(() => todayGmt())
  const [teamMeta, setTeamMeta] = useState<{
    isLeader: boolean
    groupName: string | null
    regionName: string | null
  }>({ isLeader: false, groupName: null, regionName: null })

  // UI States
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false)
  const [sosModalOpen, setSosModalOpen] = useState<boolean>(false)
  const [isOffline, setIsOffline] = useState<boolean>(false)
  const [queuedSosCount, setQueuedSosCount] = useState<number>(0)
  const [queuedArrivalCount, setQueuedArrivalCount] = useState<number>(0)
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
        router.push('/login')
        return
      }
      // Developer mirror: the system owner previews the officer UI inside
      // /sys-console (?sys_mirror=1) — don't bounce them to /admin.
      const isOwnerMirror =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('sys_mirror') === '1' &&
        Boolean((s as SessionData).isSystemOwner)
      if (s.role === 'ADMIN' && !isOwnerMirror) {
        router.push('/admin')
        return
      }
      if ((s as any).mustChangePassword) {
        router.replace('/choose-pin')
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
  const applyFix = useCallback((lat: number, lng: number, accuracy: number, speedKmh: number) => {
    setDeviceGpsActive(true)
    setGpsStatus('active')
    setLiveCoords({ lat, lng, accuracy, speedKmh })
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
            applyFix(last.latitude, last.longitude, last.accuracy, 0)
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
            applyFix(fix.latitude, fix.longitude, fix.accuracy, speedKmh)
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
      const all: { id: string; name: string; code?: string | null; region?: string | null }[] =
        Array.isArray(data.centers)
          ? data.centers.map((c: any) => ({
              id: c.id,
              name: c.name,
              code: c.code || null,
              region: c.regionName || null,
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

  // Set a school for yourself — or, as a group leader, for a teammate —
  // for the roster date being viewed (today or tomorrow).
  const handleSetSchool = useCallback(
    async (officerId: string, centerId: string, dateStr?: string) => {
      if (!centerId || teamBusy) return
      setTeamBusy(true)
      const targetDate = dateStr || todayGmt()
      try {
        const res = await fetch('/api/field/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ officerId, centerId, date: targetDate }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast('error', data.error || 'Could not save the school.')
          return
        }
        showToast(
          'success',
          targetDate === todayGmt()
            ? 'School saved. Check-in now uses this centre.'
            : 'School saved for tomorrow.',
        )
        announceDataChanged()
        if (targetDate === todayGmt()) void fetchAssignment(true)
        void fetchTeam()
      } catch {
        showToast('error', 'Connection error while saving the school.')
      } finally {
        setTeamBusy(false)
      }
    },
    [teamBusy, fetchAssignment, fetchTeam, showToast],
  )

  // ---- Offline arrival queue -------------------------------------------------
  // The device keeps the time it saw the event (phoneTime); the server adds
  // serverTime when it finally receives it. HQ always gets both timestamps.
  const readQueuedArrivals = useCallback((): any[] => {
    if (typeof window === 'undefined') return []
    try {
      const queued = JSON.parse(localStorage.getItem(QUEUED_ARRIVALS_KEY) || '[]')
      return Array.isArray(queued) ? queued : []
    } catch {
      return []
    }
  }, [])

  const queueArrival = useCallback(
    (payload: Record<string, unknown>) => {
      if (typeof window === 'undefined') return
      try {
        const next = [...readQueuedArrivals(), payload]
        localStorage.setItem(QUEUED_ARRIVALS_KEY, JSON.stringify(next))
        setQueuedArrivalCount(next.length)
      } catch {
        setQueuedArrivalCount((prev) => prev + 1)
      }
    },
    [readQueuedArrivals],
  )

  const flushQueuedArrivals = useCallback(async () => {
    const queue = readQueuedArrivals()
    if (queue.length === 0) {
      setQueuedArrivalCount(0)
      return
    }
    let delivered = 0
    const remaining: any[] = []
    for (const payload of queue) {
      try {
        const res = await fetch('/api/field/arrival', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        })
        // Bad payloads would loop forever; drop them. Keep auth/server failures.
        if (!shouldRetryArrivalDelivery(res.status)) {
          delivered += 1
        } else {
          remaining.push(payload)
        }
      } catch {
        remaining.push(payload)
      }
    }
    try {
      if (remaining.length === 0) localStorage.removeItem(QUEUED_ARRIVALS_KEY)
      else localStorage.setItem(QUEUED_ARRIVALS_KEY, JSON.stringify(remaining))
    } catch {
      // Storage may be unavailable; the in-memory count still reflects reality.
    }
    setQueuedArrivalCount(remaining.length)
    if (delivered > 0) {
      showToast(
        'success',
        `${delivered} offline check-in update${delivered > 1 ? 's' : ''} sent to Regional Command.`,
      )
      void fetchAssignment(true)
    }
  }, [fetchAssignment, readQueuedArrivals, showToast])

  // Monitor network status and flush queued offline payloads on reconnect
  const flushQueuedSos = useCallback(async () => {
    if (typeof window === 'undefined') return
    try {
      const raw = localStorage.getItem(QUEUED_SOS_KEY)
      if (!raw) {
        setQueuedSosCount(0)
        return
      }
      const queue: any[] = JSON.parse(raw)
      if (!Array.isArray(queue) || queue.length === 0) {
        setQueuedSosCount(0)
        return
      }

      const remaining: any[] = []
      for (const payload of queue) {
        try {
          const res = await fetch('/api/incidents', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
          if (!res.ok) remaining.push(payload)
        } catch {
          remaining.push(payload)
        }
      }

      if (remaining.length === 0) {
        localStorage.removeItem(QUEUED_SOS_KEY)
        setQueuedSosCount(0)
        setIsSosActive(true)
        showToast('success', 'Queued SOS alert transmitted to Regional Command upon reconnect.')
      } else {
        localStorage.setItem(QUEUED_SOS_KEY, JSON.stringify(remaining))
        setQueuedSosCount(remaining.length)
      }
    } catch {
      // ignore storage errors
    }
  }, [showToast])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const sos = JSON.parse(localStorage.getItem(QUEUED_SOS_KEY) || '[]')
        if (Array.isArray(sos)) setQueuedSosCount(sos.length)
      } catch {
        setQueuedSosCount(0)
      }
      setQueuedArrivalCount(readQueuedArrivals().length)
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
    if (navigator.onLine) void flushQueuedArrivals()
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [flushQueuedArrivals, flushQueuedSos, readQueuedArrivals])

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
      isInside = distanceMeters <= geofenceRadius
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
        if (!res.ok && (isOffline || res.status >= 500)) queueArrival(payload)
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
    ],
  )

  useEffect(() => {
    const venueId = activeVenue?.code || 'none'
    if (!activeVenue || liveCoords === null || distanceMeters === null) {
      insideSinceRef.current = null
      return
    }
    const inside = distanceMeters <= geofenceRadius
    if (inside) {
      if (insideSinceRef.current === null) insideSinceRef.current = Date.now()
      const dwellMs = Date.now() - insideSinceRef.current
      const key = `${new Date().toISOString().slice(0, 10)}:${venueId}`
      if (dwellMs >= 120_000 && arrivalPostedRef.current !== key) {
        arrivalPostedRef.current = key
        void postArrival('detect_arrival', venueId)
      }
      return
    }
    const wasInside = insideSinceRef.current !== null
    if (wasInside && departurePostedRef.current !== venueId) {
      departurePostedRef.current = venueId
      void postArrival('done', venueId)
    }
    insideSinceRef.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveCoords, activeVenue, distanceMeters, geofenceRadius, postArrival])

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
  const handleCheckIn = async () => {
    if (!isInside || !session?.userId) return
    if (isOffline) {
      showToast('error', 'Network offline. Reconnect to verify and record your check-in.')
      return
    }

    try {
      const res = await fetch('/api/field/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          officerId: session.userId,
          action: 'CHECK_IN',
          lat: effectiveUserLat,
          lng: effectiveUserLng,
          distanceMeters: distanceMeters ?? 0,
          battery: batteryLevel,
          accuracyMeters: liveCoords?.accuracy,
          isTestMode: false,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast('error', data.error || 'Unable to verify check-in at this time.')
        return
      }
      setIsCheckedIn(true)
      setCheckInTimestamp(data.checkInTimeFormatted || 'Just now')
      setShiftSeconds(0)
      // Mirror the tap into the arrivals ledger so HQ sees the one-tap confirm
      void fetch('/api/field/arrival', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'confirm' }),
      }).catch(() => {})
      showToast('success', 'Attendance verified on site and synced with Regional Command.')
      void fetchAssignment(true)
    } catch {
      showToast('error', 'Connection error while submitting check-in.')
    }
  }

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

  // Dispatch Emergency SOS Incident to Neon DB (or queue offline)
  const dispatchSosIncident = useCallback(
    async (notes?: string) => {
      if (!session?.userId) return
      logTelemetry({
        eventType: 'action',
        route: window.location.pathname,
        message: 'SOS triggered',
        metadata: { offline: isOffline, centerName: centerVenue },
      })
      const payload = {
        reportedBy: session.userId,
        centerCode,
        centerName: centerVenue,
        lat: effectiveUserLat,
        lng: effectiveUserLng,
        battery: batteryLevel,
        distanceMeters,
        isSos: true,
        category: 'SOS',
        severity: 'CRITICAL',
        description:
          notes?.trim() ||
          `Field officer ${officerName} triggered an immediate emergency SOS distress signal at ${centerVenue}.`,
      }

      if (isOffline) {
        if (typeof window !== 'undefined') {
          try {
            const existing = JSON.parse(localStorage.getItem(QUEUED_SOS_KEY) || '[]')
            const next = Array.isArray(existing) ? [...existing, payload] : [payload]
            localStorage.setItem(QUEUED_SOS_KEY, JSON.stringify(next))
            setQueuedSosCount(next.length)
          } catch {
            setQueuedSosCount((prev) => prev + 1)
          }
        }
        return
      }

      try {
        const res = await fetch('/api/incidents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (res.ok) {
          setIsSosActive(true)
        } else {
          const err = await res.json().catch(() => ({}))
          showToast('error', err.error || 'Failed to log SOS incident.')
        }
      } catch {
        showToast('error', 'Network error dispatching SOS signal.')
      }
    },
    [
      session?.userId,
      centerCode,
      centerVenue,
      effectiveUserLat,
      effectiveUserLng,
      batteryLevel,
      distanceMeters,
      officerName,
      isOffline,
      showToast,
    ],
  )

  const handleTriggerSos = async () => {
    await dispatchSosIncident()
    setIsSosActive(true)
    setSosModalOpen(true)
  }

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
      showToast('success', 'Emergency SOS alert stood down and verified.')
      void fetchAssignment(true)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Network error verifying stand-down PIN.' }
    }
  }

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
    setSession((prev) => (prev ? { ...prev, ...updated } : null))
    showToast('success', 'Profile details saved to database.')
    return true
  }

  const handleLogout = () => {
    signOutEverywhere().finally(() => {
      router.push('/login')
    })
  }

  const paperAssignment: PaperAssignment | null = assignment.paper
  const todayTimeline: TimelineItem[] = assignment.timeline

  // ── Home screen derivation (hero / today card / team row / dock) ──────────
  const [selfPickerOpen, setSelfPickerOpen] = useState(false)
  const [mapExpanded, setMapExpanded] = useState(false)
  const [confirmDone, setConfirmDone] = useState(false)

  const parseClockMinutes = (raw?: string | null): number | null => {
    if (!raw) return null
    const m = String(raw).match(/(\d{1,2}):(\d{2})/)
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null
  }
  const nowMinutes = new Date(nowTick).getHours() * 60 + new Date(nowTick).getMinutes()
  const currentPaper =
    assignment.papers.find((p) => {
      const end = parseClockMinutes(p.endTime)
      return end === null || end >= nowMinutes
    }) || null
  const paperEndMinutes = parseClockMinutes(currentPaper?.endTime)
  const paperEnded = paperEndMinutes !== null && nowMinutes >= paperEndMinutes
  const paperEndLabel =
    paperEndMinutes !== null
      ? `${String(Math.floor(paperEndMinutes / 60)).padStart(2, '0')}:${String(paperEndMinutes % 60).padStart(2, '0')}`
      : null

  const arrivedToday = Boolean(assignment.today?.arrival)
  const departedToday = Boolean(assignment.today?.departure?.at)
  const pendingArrival = assignment.today?.arrival || null

  const distanceLabel =
    distanceMeters === null
      ? null
      : distanceMeters >= 1000
        ? `${(distanceMeters / 1000).toFixed(1)} km away`
        : `${distanceMeters} m away`

  type HeroKind =
    | 'loading'
    | 'enroute'
    | 'arrived'
    | 'onduty'
    | 'finished'
    | 'needshelp'
    | 'noschool'
  const heroKind: HeroKind = isAssignmentLoading
    ? 'loading'
    : isSosActive
      ? 'needshelp'
      : departedToday
        ? 'finished'
        : isCheckedIn
          ? paperEnded
            ? 'finished'
            : 'onduty'
          : !activeVenue
            ? 'noschool'
            : pendingArrival || isInside
              ? 'arrived'
              : 'enroute'

  const teamHereCount = (teamMembers || []).filter((m) => Boolean(m.arrival)).length
  const heroChips: string[] =
    heroKind === 'onduty'
      ? [
          ...(paperEndLabel && !paperEnded ? [`Paper ends ${paperEndLabel}`] : []),
          ...(teamMembers && teamMembers.length > 0
            ? [`${teamHereCount} of ${teamMembers.length} team here`]
            : []),
        ]
      : heroKind === 'arrived'
        ? [
            pendingArrival?.at
              ? `Arrived ${new Date(pendingArrival.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })}`
              : 'You are at the centre',
            ...(distanceMeters !== null ? [`${distanceLabel} from centre`] : []),
          ]
        : heroKind === 'enroute'
          ? [
              ...(distanceLabel ? [distanceLabel] : []),
              ...(currentPaper?.startTime ? [`Be there by ${currentPaper.startTime}`] : []),
            ]
          : []

  const heroSentence: string | null =
    heroKind === 'noschool'
      ? 'Your leader will choose one, or you can choose one yourself.'
      : heroKind === 'enroute'
        ? liveCoords
          ? 'Head to your school now so you arrive on time.'
          : 'Finding your location…'
        : heroKind === 'arrived'
          ? 'We noted your arrival. Tap “I’m here” to start your duty.'
          : heroKind === 'onduty'
            ? `Since ${checkInTimestamp ? checkInTimestamp.replace(/\s*GMT$/, '') : 'this morning'}`
            : heroKind === 'finished'
              ? 'You have finished for today. Thank you.'
              : heroKind === 'needshelp'
                ? 'Regional Command has your location. Stay where you are if it is safe.'
                : null

  const heroCard =
    heroKind === 'loading' ? (
      <div className="w-full space-y-3 rounded-2xl border border-[#1E273E] bg-[#0D1019] p-4" aria-label="Loading your day">
        <div className="h-7 w-40 animate-pulse rounded-lg bg-white/10" />
        <div className="h-4 w-64 max-w-full animate-pulse rounded-lg bg-white/10" />
        <div className="flex gap-2 pt-1">
          <div className="h-8 w-28 animate-pulse rounded-full bg-white/10" />
          <div className="h-8 w-24 animate-pulse rounded-full bg-white/10" />
        </div>
      </div>
    ) : (
      <HeroStatusCard variant={heroKind} sentence={heroSentence} chips={heroChips} />
    )

  const keepOpenNote =
    heroKind === 'enroute' && activeDetection !== 'native-background' ? (
      <div
        role="note"
        className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-sm font-medium text-amber-200"
      >
        <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
        Keep this page open so we can see you arrive.
      </div>
    ) : null

  const planSourceLabel: string | null = (() => {
    const plan = assignment.plan as
      | { source?: string | null; assignedByRole?: string | null }
      | null
    if (!plan) return null
    const role = (plan.assignedByRole || '').toUpperCase()
    if (['ADMIN', 'SUPER_ADMIN', 'REGIONAL_COORD', 'SUPERVISOR'].includes(role)) {
      return 'Assigned by HQ Admin'
    }
    if (plan.source === 'leader') return 'Chosen by your leader'
    if (plan.source === 'officer') return 'Chosen by you'
    return null
  })()

  const todayCard =
    activeVenue || paperAssignment ? (
      <TodayCard
        schoolName={activeVenue?.name || 'No school chosen yet'}
        sourceLabel={planSourceLabel}
        paperName={paperAssignment?.title || null}
        paperTimes={
          paperAssignment
            ? paperAssignment.timeRange.replace(/\s*GMT$/, '')
            : null
        }
        onChange={() => setSelfPickerOpen(true)}
      />
    ) : null

  const tomorrowStr = (() => {
    const d = new Date()
    d.setUTCDate(d.getUTCDate() + 1)
    return d.toISOString().slice(0, 10)
  })()

  const myTeamRow =
    teamMembers && teamMembers.length > 0 ? (
      <MyTeamRow
        members={teamMembers}
        groupName={teamMeta.groupName || session?.group}
        regionName={teamMeta.regionName || session?.region}
        rosterDate={rosterDate}
        today={todayGmt()}
        tomorrow={tomorrowStr}
        onRosterDateChange={setRosterDate}
      />
    ) : null

  const openDirections = () => {
    if (!activeVenue) return
    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${activeVenue.lat},${activeVenue.lng}`,
      '_blank',
    )
  }

  const primaryAction = (() => {
    const base =
      'flex h-[60px] w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold transition select-none'
    if (isAssignmentLoading) {
      return (
        <button
          type="button"
          disabled
          aria-disabled="true"
          className={`${base} cursor-not-allowed border border-dashed border-[#283556] bg-[#0D111D]/80 text-slate-400`}
        >
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Loading your day…
        </button>
      )
    }
    if (!activeVenue) {
      return (
        <button
          type="button"
          onClick={() => setSelfPickerOpen(true)}
          className={`${base} cursor-pointer bg-[#3B57F0] text-white shadow-lg shadow-[#3B57F0]/30 hover:bg-[#314BD6] active:scale-[0.99]`}
        >
          <MapPin className="size-5" aria-hidden="true" />
          Choose my school
        </button>
      )
    }
    if (!liveCoords) {
      return (
        <button
          type="button"
          disabled
          aria-disabled="true"
          className={`${base} cursor-not-allowed border border-dashed border-[#283556] bg-[#0D111D]/80 text-slate-400`}
        >
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Finding your location…
        </button>
      )
    }
    if (departedToday) {
      return (
        <button
          type="button"
          disabled
          aria-disabled="true"
          className={`${base} cursor-not-allowed border border-dashed border-[#283556] bg-[#0D111D]/80 text-slate-400`}
        >
          You&apos;re done for today
        </button>
      )
    }
    if (isCheckedIn) {
      if (confirmDone) {
        return (
          <div className="flex w-full items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmDone(false)
                void handleCheckOut()
              }}
              className="h-[60px] flex-1 rounded-2xl bg-rose-600 text-base font-semibold text-white cursor-pointer hover:bg-rose-500"
            >
              Yes, I&apos;m done
            </button>
            <button
              type="button"
              onClick={() => setConfirmDone(false)}
              className="h-[60px] rounded-2xl border border-[#2A3048] bg-[#12192A] px-5 text-base font-semibold text-slate-200 cursor-pointer"
            >
              Back
            </button>
          </div>
        )
      }
      if (paperEndLabel && !paperEnded) {
        return (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className={`${base} cursor-not-allowed border border-dashed border-[#283556] bg-[#0D111D]/80 text-slate-400 flex-col !gap-0.5 py-1.5`}
          >
            <span className="leading-tight">I&apos;m done</span>
            <span className="text-sm font-medium leading-tight text-slate-500">
              I&apos;m done opens when the paper ends ({paperEndLabel})
            </span>
          </button>
        )
      }
      return (
        <button
          type="button"
          onClick={() => setConfirmDone(true)}
          className={`${base} cursor-pointer border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15 active:scale-[0.99]`}
        >
          <Check className="size-5" aria-hidden="true" />
          I&apos;m done
        </button>
      )
    }
    if (pendingArrival || isInside) {
      return (
        <button
          type="button"
          onClick={() => void handleCheckIn()}
          className={`${base} cursor-pointer bg-[#3B57F0] text-white shadow-lg shadow-[#3B57F0]/30 hover:bg-[#314BD6] active:scale-[0.99]`}
        >
          I&apos;m here
          <Check className="size-5" aria-hidden="true" />
        </button>
      )
    }
    return (
      <button
        type="button"
        onClick={openDirections}
        className={`${base} cursor-pointer bg-[#3B57F0] text-white shadow-lg shadow-[#3B57F0]/30 hover:bg-[#314BD6] active:scale-[0.99]`}
      >
        <Navigation className="size-5" aria-hidden="true" />
        Get directions
      </button>
    )
  })()

  const selfPicker = (
    <SchoolPickerSheet
      open={selfPickerOpen}
      title="Choose my school"
      subtitle={session?.region ? `For today · ${session.region}` : 'For today'}
      centers={centerOptions}
      defaultRegion={session?.region || undefined}
      busy={teamBusy}
      onClose={() => setSelfPickerOpen(false)}
      onPick={(centerId) => {
        setSelfPickerOpen(false)
        if (session?.userId) void handleSetSchool(session.userId, centerId, todayGmt())
      }}
    />
  )

  const mapCardMobile = activeVenue ? (
    <div className="relative h-[146px] w-full shrink-0 overflow-hidden rounded-2xl">
      <FieldMap
        centerName={centerVenue}
        centerCode={centerCode}
        centerLat={activeVenue.lat}
        centerLng={activeVenue.lng}
        radiusMeters={geofenceRadius}
        isInside={isInside}
        distanceMeters={distanceMeters}
        userLat={effectiveUserLat}
        userLng={effectiveUserLng}
        hideCenterLabel
        onExpand={() => setMapExpanded(true)}
      />
    </div>
  ) : (
    <div className="flex h-[146px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-[#1A2035] bg-[#0C101A] p-6 text-center">
      {isAssignmentLoading ? (
        <div className="h-full w-full animate-pulse rounded-xl bg-white/5" aria-label="Loading map" />
      ) : (
        <>
          <Building2 className="size-7 text-slate-500" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-300">No school chosen yet</p>
          <p className="text-sm text-slate-500">Choose your school below to see it here.</p>
        </>
      )}
    </div>
  )

  const expandedMap = mapExpanded && activeVenue && (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full-screen map"
      className="fixed inset-0 z-[80] flex flex-col bg-[#070913]"
    >
      <div className="flex h-16 shrink-0 items-center justify-between px-4">
        <p className="truncate text-base font-semibold text-white">{centerVenue}</p>
        <button
          type="button"
          onClick={() => setMapExpanded(false)}
          aria-label="Close full-screen map"
          className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white cursor-pointer"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 px-4 pb-4">
        <FieldMap
          centerName={centerVenue}
          centerCode={centerCode}
          centerLat={activeVenue.lat}
          centerLng={activeVenue.lng}
          radiusMeters={geofenceRadius}
          isInside={isInside}
          distanceMeters={distanceMeters}
          userLat={effectiveUserLat}
          userLng={effectiveUserLng}
        />
      </div>
    </div>
  )


  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#070913] font-sans text-zinc-100 antialiased select-none">
      {/* App chrome — banners and header stay pinned while the officer scrolls */}
      <div className="sticky top-0 z-30 shrink-0">
        <OfflineBanner isOffline={isOffline} queuedCount={queuedSosCount + queuedArrivalCount} />

        {deviceWarnings.length > 0 ? (
          <div
            role="status"
            className="w-full border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-sm leading-snug text-amber-200"
          >
            <strong>Phone check:</strong> {deviceWarnings.join(' ')}
          </div>
        ) : null}

        {isSosActive && (
          <div className="flex w-full items-center justify-between border-b border-red-500/40 bg-red-600/20 px-4 py-2 text-sm text-red-200">
            <div className="flex items-center gap-2 font-semibold">
              <Radio className="size-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>Help has been called — Regional Command has your location</span>
            </div>
            <button
              type="button"
              onClick={() => setSosModalOpen(true)}
              className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-red-500 cursor-pointer"
            >
              View alert
            </button>
          </div>
        )}

        <FieldHeader
          session={session}
          gpsState={
            gpsStatus === 'active' && liveCoords
              ? 'good'
              : gpsStatus === 'denied' || gpsStatus === 'off'
                ? 'off'
                : 'searching'
          }
          onOpenProfile={() => setShowProfileModal(true)}
        />

        {fieldFeedback && (
          <div
            role="status"
            className={`flex items-center gap-2 border-b px-4 py-2.5 text-sm font-medium ${
              fieldFeedback.type === 'error'
                ? 'border-rose-500/40 bg-[#1A0D12] text-rose-200'
                : 'border-emerald-500/35 bg-[#0C1814] text-emerald-200'
            }`}
          >
            {fieldFeedback.type === 'error' ? (
              <AlertTriangle className="size-4 shrink-0 text-rose-400" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-400" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">{fieldFeedback.message}</span>
            <button
              type="button"
              onClick={() => setFieldFeedback(null)}
              className="shrink-0 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
      </div>

      {/* ── MOBILE (<1024px): scrolling middle, fixed bottom dock ─────────── */}
      <div className="min-h-0 flex-1 overflow-y-auto lg:hidden">
        <div className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 pt-4 pb-[calc(10rem_+_env(safe-area-inset-bottom,0px))]">
          {heroCard}
          {keepOpenNote}
          {mapCardMobile}
          {todayCard}
          {myTeamRow}
        </div>
      </div>

      {/* Mobile dock — exactly two buttons: primary action + Hold for SOS */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#1A2035] bg-[#0A0D18] lg:hidden">
        <div className="mx-auto w-full max-w-md space-y-2.5 px-4 pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom,0px))]">
          {primaryAction}
          {flagEnabled('sos_alerts') ? (
            <SosHoldButton onTriggerSos={handleTriggerSos} isOffline={isOffline} />
          ) : null}
        </div>
      </div>

      {/* ── DESKTOP (≥1024px): map left, panel right ───────────────────────── */}
      <div className="hidden min-h-0 flex-1 gap-5 lg:flex w-full max-w-7xl mx-auto p-5">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {isDesktop && activeVenue ? (
            <FieldMap
              centerName={centerVenue}
              centerCode={centerCode}
              centerLat={activeVenue.lat}
              centerLng={activeVenue.lng}
              radiusMeters={geofenceRadius}
              isInside={isInside}
              distanceMeters={distanceMeters}
              userLat={effectiveUserLat}
              userLng={effectiveUserLng}
              onExpand={() => setMapExpanded(true)}
            />
          ) : isDesktop ? (
            <div className="flex size-full min-h-[330px] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-[#1A2035] bg-[#0C101A] p-8 text-center">
              <Building2 className="size-10 text-slate-500" aria-hidden="true" />
              <p className="text-base font-semibold text-slate-200">
                {isAssignmentLoading ? 'Loading your duty assignment…' : 'No school chosen yet'}
              </p>
              <p className="max-w-sm text-sm text-slate-400">
                Your leader will choose one, or you can choose one yourself.
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex w-[460px] shrink-0 flex-col gap-3.5 self-stretch overflow-y-auto">
          {heroCard}
          {keepOpenNote}
          {todayCard}
          {myTeamRow}
          {todayTimeline.length > 0 && <DayTimeline items={todayTimeline} />}
          <div className="mt-auto space-y-2.5 pt-2">
            {primaryAction}
            {flagEnabled('sos_alerts') ? (
              <SosHoldButton onTriggerSos={handleTriggerSos} isOffline={isOffline} />
            ) : null}
          </div>
        </div>
      </div>

      {selfPicker}
      {expandedMap}

      {/* Emergency SOS confirmation / stand-down */}
      <EmergencySosModal
        isOpen={sosModalOpen}
        onClose={() => setSosModalOpen(false)}
        initialTriggered={isSosActive}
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
                acc: liveCoords ? `±${liveCoords.accuracy}m` : 'Simulated',
              }
            : { lat: '--', lng: '--', acc: 'Acquiring' }
        }
        batteryLevel={typeof batteryLevel === 'number' ? `${batteryLevel}%` : '--%'}
        onDispatchSos={dispatchSosIncident}
        onStandDown={handleStandDownSos}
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
