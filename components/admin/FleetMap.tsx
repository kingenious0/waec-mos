'use client'

import React, { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import {
  Plus,
  Minus,
  Crosshair,
  Users,
  Layers,
  Map as MapIcon,
  Satellite,
  Check,
  ChevronDown,
} from 'lucide-react'
import { formatRelativeTime, formatTooltipTime } from '@/lib/relative-time'
import { isOfficerAtCentre, effectiveRadius } from '@/lib/presence'
import { formatRegionLabel, regionBaseName } from '@/lib/region-name'

export interface OfficerCheckpoint {
  id: string
  action: string
  label: string
  time: string
  iso?: string | null
  tone: 'critical' | 'ok' | 'info'
}

export interface FleetOfficer {
  id: string
  name: string
  phone: string
  staffId: string
  group: string
  /** Region name of the officer's posting (for the Group & Region card). */
  region?: string
  /** Paper being written when the officer checked in, if matched. */
  paperName?: string | null
  isLeader?: boolean
  accountStatus?: string
  assignedCenter: string
  centerCode: string
  centerRadius?: number
  status: 'ON_SITE' | 'PENDING' | 'SOS'
  assignmentStatus?: string
  verifiedTime?: string
  distanceFromDatum: number | null // meters, null if no telemetry ping yet
  battery: number | null
  speedKmh?: number | null
  accuracyMeters?: number | null
  lastPingAt?: string | null
  hasLiveTelemetry?: boolean
  isOnline?: boolean
  todayArrival?: {
    at: string | null
    /** Device clock, when different from the server receive time. */
    phoneTime?: string | null
    confirmedAt: string | null
    accuracyTier: string | null
  } | null
  todayDeparture?: {
    at: string | null
    phoneTime?: string | null
    duringPaper: boolean
  } | null
  /** Where the officer was supposed to go today (day plan, else deployment). */
  plannedSchool?: string | null
  /** Centre id behind plannedSchool, so HQ can correct the assignment. */
  plannedCenterId?: string | null
  /** Where today's arrival was actually recorded. */
  arrivalSchool?: string | null
  lat: number
  lng: number
  sosDetails?: string
  sosIncidentId?: string
  sosIncidentNumber?: string
  sosStatus?: string
  checkpoints?: OfficerCheckpoint[]
}

/** An exception-only line for HQ — see lib/field/exceptions.ts. */
export interface FleetException {
  officerId: string
  officerName: string
  kind: string
  message: string
  tone: 'warning' | 'critical'
}

export interface ArrivalsSummary {
  assigned: number
  arrived: number
  confirmed: number
  unconfirmed: number
  enRoute: number
}

export interface ExamCenter {
  id?: string
  name: string
  code: string | null
  lat: number
  lng: number
  radius: number
  depotLocked: boolean
  totalMonitors: number
  onSiteMonitors?: number
  openIncidentsCount?: number
  supervisorContact?: string
  districtId?: string
  districtName?: string
  regionName?: string
  verificationStatus?: string
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }
  return value.replace(/[&<>"']/g, (ch) => entities[ch])
}

/**
 * The point with the most other points within ~40 km. Used to frame a tight,
 * readable default view when centers are spread far apart (e.g. Kumasi vs
 * Winneba) — fitting everything just zooms out to a useless country view.
 */
function densestCluster<T extends { lat: number; lng: number }>(points: T[]): T {
  let best = points[0]
  let bestCount = -1
  for (const p of points) {
    let count = 0
    for (const q of points) {
      const dx = (q.lng - p.lng) * 111.32 * Math.cos((p.lat * Math.PI) / 180)
      const dy = (q.lat - p.lat) * 110.57
      if (Math.hypot(dx, dy) <= 40) count++
    }
    if (count > bestCount) {
      bestCount = count
      best = p
    }
  }
  return best
}

/** Telemetry older than 5 minutes renders as a grey hollow dot. */
const STALE_TELEMETRY_MS = 5 * 60 * 1000
function isTelemetryStale(officer: Pick<FleetOfficer, 'lastPingAt'>): boolean {
  if (!officer.lastPingAt) return true
  const ts = Date.parse(officer.lastPingAt)
  if (Number.isNaN(ts)) return true
  return Date.now() - ts > STALE_TELEMETRY_MS
}

export function getOfficerUnitCode(officer: Pick<FleetOfficer, 'staffId' | 'name' | 'id'>): string {
  const parts = (officer.staffId || '').split('-').filter(Boolean)
  const tail = parts[parts.length - 1]
  if (tail && /^\d+$/.test(tail)) {
    return tail
  }
  const initials = (officer.name || '')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  return initials || officer.id.slice(-2).toUpperCase()
}

/** Strip a leading honorific so only the given + family name renders. */
const HONORIFICS = /^(?:dr|mr|mrs|ms|eng|prof|rev|wnd|engr|alhaji|alhajiya)\.?(?:\s+)?/i
function displayNameMinusTitle(name: string): string {
  return String(name || '')
    .replace(HONORIFICS, '')
    .trim()
}

/** Line 1 of the marker label: full name when it fits, otherwise "First L." */
function markerLineName(name: string): string {
  const clean = displayNameMinusTitle(name)
  if (!clean) return 'Officer'
  if (clean.length <= 22) return clean
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

/** "at the centre" when inside the geofence radius, otherwise "450 m from the centre". */
function lastSeenWhere(o: FleetOfficer): string {
  const hasCentre = Boolean((o.assignedCenter && o.assignedCenter !== 'Unassigned') || o.centerCode)
  if (!hasCentre) return ''
  const d =
    typeof o.distanceFromDatum === 'number' && !Number.isNaN(o.distanceFromDatum)
      ? o.distanceFromDatum
      : null
  if (d === null) return 'at the centre'
  if (d <= effectiveRadius(o.centerRadius)) return 'at the centre'
  return `${Math.max(1, Math.round(d))} m from the centre`
}

/**
 * A signed-in officer is confirmed even when only the duty check-in reached
 * HQ. Never call that arrival "unconfirmed" on the map or in a drawer.
 */
export function officerArrivalConfirmed(o: FleetOfficer): boolean {
  if (o.todayArrival?.confirmedAt) return true
  if (o.status !== 'ON_SITE' && o.assignmentStatus !== 'ON_SITE') return false
  return Boolean(o.verifiedTime)
}

/** Meta line under the name. SOS always overrides; stale replaces status. */
function markerMetaLine(o: FleetOfficer): string {
  if (o.status === 'SOS') return 'Needs help now'
  if (o.todayArrival && !officerArrivalConfirmed(o)) {
    return `Arrived ${timeOfDay(o.todayArrival.at)} — not signed in`
  }
  if (o.todayDeparture) {
    const note = o.todayDeparture.duringPaper ? 'Left early' : 'Finished'
    return `${note} ${timeOfDay(o.todayDeparture.at)}`
  }
  if (!o.lastPingAt) return 'No check-in yet'
  if (isTelemetryStale(o)) {
    const rel = formatRelativeTime(o.lastPingAt) // e.g. "16 hours ago"
    const where = lastSeenWhere(o)
    return where ? `Last seen ${where} · ${rel}` : `Last seen ${rel}`
  }
  const status = isOfficerAtCentre(o) ? 'At the centre' : 'On the way'
  const battery = typeof o.battery === 'number' ? `${o.battery}% battery` : 'no battery data'
  const rel = formatRelativeTime(o.lastPingAt)
  return `${status} · ${battery} · Updated ${rel.charAt(0).toLowerCase()}${rel.slice(1)}`
}

/** "07:58" — Ghana is GMT year-round. */
function timeOfDay(iso?: string | null): string {
  if (!iso) return '--:--'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return '--:--'
  return new Date(ts).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Accra',
  })
}

interface FleetMapProps {
  officers: FleetOfficer[]
  centers: ExamCenter[]
  selectedOfficer: FleetOfficer | null
  onSelectOfficer: (officer: FleetOfficer | null) => void
  onCallOfficer: (phone: string) => void
  onNavigate: (lat: number, lng: number) => void
  focusTarget: { lat: number; lng: number; zoom?: number } | null
  /**
   * Region switcher (top-left pill). `regionOptions` carry display labels
   * ("Ashanti Region") with centre counts; `selectedRegion` is 'ALL' for the
   * nationwide view or the region's base name ("Ashanti"). The parent owns
   * filtering — centres/officers passed in are already scoped, and this map
   * pans/zooms to the selected region. `regionLocked` hides the chevron and
   * disables switching (regional supervisors stay on their own region).
   */
  regionOptions?: { label: string; count: number }[]
  selectedRegion?: string
  onRegionChange?: (region: string) => void
  regionLocked?: boolean
  statusFilter?: 'all' | 'onsite' | 'enroute' | 'sos'
  onStatusFilterChange?: (filter: 'all' | 'onsite' | 'enroute' | 'sos') => void
  /** Whole-fleet arrivals totals for today (never filtered by the map chips). */
  summary?: ArrivalsSummary | null
  /** Exception-only lines — what deserves a controller's attention. */
  exceptions?: FleetException[]
}

export default function FleetMap({
  officers,
  centers,
  selectedOfficer,
  onSelectOfficer,
  focusTarget,
  regionOptions = [],
  selectedRegion = 'ALL',
  onRegionChange,
  regionLocked = false,
  statusFilter = 'all',
  onStatusFilterChange,
  summary = null,
  exceptions = [],
}: FleetMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<any>(null)
  const tileLayerRef = useRef<any>(null)
  const centersLayerRef = useRef<any>(null)
  const officersLayerRef = useRef<any>(null)
  const trailLayerRef = useRef<any>(null)
  const [mapLoaded, setMapLoaded] = useState(false)
  const [mapMode, setMapMode] = useState<'map' | 'satellite'>('map')
  const [legendOpen, setLegendOpen] = useState(false)
  const [regionMenuOpen, setRegionMenuOpen] = useState(false)
  const [dayPanelOpen, setDayPanelOpen] = useState(false)
  const [layersOpen, setLayersOpen] = useState(false)
  const [isDesktop, setIsDesktop] = useState(false)
  const [zoomLow, setZoomLow] = useState(true)
  const zoomInFlightRef = useRef(false)
  const pendingRebuildRef = useRef(false)
  const rebuildRef = useRef<() => void>(() => {})
  const checksumRef = useRef('')

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const update = () => setIsDesktop(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  // Default framing is intentionally tight: exam centres sit close together
  // across Kumasi, so a wider view just scatters the labels off-screen.
  // Centre name pills only appear once the map is properly zoomed into a
  // centre (or when a pin is hovered/tapped); below this the pins stand alone.
  const BASE_ZOOM = 14
  const SATELLITE_MIN_ZOOM = 15
  const CENTRE_PILLS_MIN_ZOOM = 15

  const createTileLayer = (L: any, mode: 'map' | 'satellite') => {
    if (mode === 'satellite') {
      return L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 19,
          attribution: '&copy; Esri, Maxar, Earthstar Geographics',
        },
      )
    }

    // OpenStreetMap tiles (free, no API key) darkened via CSS filter to match the console theme
    return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: ['a', 'b', 'c'],
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    })
  }

  // Initialize Leaflet map once
  useEffect(() => {
    let isCancelled = false

    async function initMap() {
      if (!mapContainerRef.current) return
      const L = (await import('leaflet')).default
      await import('leaflet.markercluster')
      if (isCancelled || !mapContainerRef.current || mapInstanceRef.current) return

      const map = L.map(mapContainerRef.current, {
        center: [6.6924, -1.6241],
        zoom: BASE_ZOOM,
        zoomControl: false,
        // Keep the tile providers' existing attribution visible.
        attributionControl: true,
      })

      tileLayerRef.current = createTileLayer(L, mapMode).addTo(map)
      centersLayerRef.current = L.layerGroup().addTo(map)

      // Officer markers cluster when they overlap; unclustered from zoom 15 up
      // so a selected officer's label is always visible after the fly-to.
      // Bubble is red when the cluster contains an SOS marker, otherwise neutral.
      officersLayerRef.current = L.markerClusterGroup({
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: true,
        maxClusterRadius: 45,
        disableClusteringAtZoom: 15,
        iconCreateFunction: (cluster: any) => {
          const children = cluster.getAllChildMarkers() as any[]
          const containsSos = children.some((m) => Boolean(m.options && m.options.sos))
          const count = cluster.getChildCount()
          // Co-location badge: one shared venue is named, otherwise say how
          // many venues are mixed into this group. Tap the bubble to spread them.
          const centreNames = Array.from(
            new Set(
              children.map((m) => String(m?.options?.centerName || '').trim()).filter(Boolean),
            ),
          ) as string[]
          const venue =
            centreNames.length === 1
              ? centreNames[0]
              : centreNames.length > 1
              ? `${centreNames.length} centres`
              : 'Officers'
          const badge = escapeHtml(`${venue} · ${count} officer${count === 1 ? '' : 's'}`)
          const bubble = containsSos
            ? `width:42px;height:42px;border-radius:9999px;background:#B91C1C;border:2px solid #FCA5A5;color:#FFF;box-shadow:0 4px 14px rgba(0,0,0,0.5), 0 0 0 3px rgba(239,68,68,0.35);`
            : `width:42px;height:42px;border-radius:9999px;background:rgba(12,15,23,0.92);border:2px solid rgba(148,163,184,0.45);color:#E2E8F0;box-shadow:0 4px 14px rgba(0,0,0,0.55), 0 0 0 2px rgba(0,0,0,0.35);`
          const html = `<div style="position:relative;width:42px;height:42px;">
 <div title="Tap to see these officers" style="${bubble}position:relative;z-index:2;display:flex;align-items:center;justify-content:center;font:800 13px/1 var(--font-sans), system-ui, sans-serif;font-variant-numeric:tabular-nums;">${count}</div>
 <span style="position:absolute;top:46px;left:50%;transform:translateX(-50%);z-index:3;pointer-events:none;white-space:nowrap;border-radius:9999px;border:1px solid rgba(148,163,184,0.45);background:rgba(15,23,42,0.95);padding:3px 8px;font:700 10px/1.3 var(--font-sans), system-ui, sans-serif;color:#E2E8F0;box-shadow:0 3px 10px rgba(0,0,0,0.6);">${badge}</span>
 </div>`
          // Lift the whole cluster (bubble + badge) above individual officer
          // markers so a nearby pin can never sit on top of the label.
          cluster.options.zIndexOffset = 1000
          return L.divIcon({
            html,
            className: 'waec-cluster-icon',
            iconSize: [42, 42],
            iconAnchor: [21, 21],
          })
        },
      })
      map.addLayer(officersLayerRef.current)
      trailLayerRef.current = L.layerGroup().addTo(map)

      // Never rebuild markers mid-zoom — it crashes Leaflet's zoom transition.
      map.on('zoomstart', () => {
        zoomInFlightRef.current = true
      })
      map.on('zoomend', () => {
        zoomInFlightRef.current = false
        setZoomLow(map.getZoom() < CENTRE_PILLS_MIN_ZOOM)
        if (pendingRebuildRef.current) {
          pendingRebuildRef.current = false
          rebuildRef.current()
        }
      })

      mapInstanceRef.current = map
      setZoomLow(map.getZoom() < CENTRE_PILLS_MIN_ZOOM)
      setMapLoaded(true)
    }

    initMap()

    return () => {
      isCancelled = true
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
      centersLayerRef.current = null
      officersLayerRef.current = null
      trailLayerRef.current = null
      setMapLoaded(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Handle Map / Satellite mode toggle without rebuilding map
  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return
    import('leaflet').then((leafletModule) => {
      if (!mapInstanceRef.current) return
      const L = leafletModule.default
      if (tileLayerRef.current) {
        mapInstanceRef.current.removeLayer(tileLayerRef.current)
      }
      tileLayerRef.current = createTileLayer(L, mapMode).addTo(mapInstanceRef.current)

      // Satellite imagery reads much better a notch closer in — nudge the
      // view tighter when switching, but never yank a zoomed-out map back.
      const targetZoom = mapMode === 'satellite' ? SATELLITE_MIN_ZOOM : BASE_ZOOM
      if (mapInstanceRef.current.getZoom() < targetZoom) {
        mapInstanceRef.current.setZoom(targetZoom, { animate: true })
      }
    })
  }, [mapMode, mapLoaded])

  // Render / update Examination Center geofence circles smoothly when centers change
  useEffect(() => {
    if (!mapInstanceRef.current || !centersLayerRef.current || !mapLoaded) return
    import('leaflet').then((leafletModule) => {
      if (!centersLayerRef.current) return
      const L = leafletModule.default
      const group = centersLayerRef.current
      group.clearLayers()

      centers.forEach((center) => {
        if (Number.isNaN(center.lat) || Number.isNaN(center.lng)) return

        if (!isDesktop) {
          // Mobile: small pin + dashed yellow geofence. A dark underlay ring
          // gives the dash contrast on light tiles (roads, parks, water).
          L.circle([center.lat, center.lng], {
            radius: center.radius,
            color: '#0C0F17',
            weight: 4,
            opacity: 0.55,
            fill: false,
          }).addTo(group)
          L.circle([center.lat, center.lng], {
            radius: center.radius,
            color: '#F6D300',
            weight: 2,
            opacity: 0.95,
            fillColor: '#F6D300',
            fillOpacity: 0.1,
            dashArray: '7, 7',
          }).addTo(group)

          const pinIcon = L.divIcon({
            className: 'custom-center-marker',
            html: `<div style="
 width: 14px; height: 14px; border-radius: 50%;
 background: #F6D300; border: 2.5px solid #0C0F17;
 box-shadow: 0 0 0 1px rgba(246,211,0,0.6), 0 2px 6px rgba(0,0,0,0.6);
 "></div>`,
            iconSize: [14, 14],
            iconAnchor: [7, 7],
          })
          const pin = L.marker([center.lat, center.lng], { icon: pinIcon })
          pin.on('click', () => {
            mapInstanceRef.current?.flyTo([center.lat, center.lng], 16, { duration: 0.8 })
          })
          pin.addTo(group)
          return
        }

        const hasBreach = (center.openIncidentsCount || 0) > 0
        const color = hasBreach ? '#EF4444' : '#38bdf8'

        L.circle([center.lat, center.lng], {
          radius: center.radius,
          color,
          weight: 2,
          opacity: 0.9,
          fillColor: color,
          fillOpacity: 0.2,
          dashArray: '5, 5',
        }).addTo(group)

        // Full name, never truncated — wraps to two lines inside the pill.
        // The pill hides below zoom 15 (pins only) and on hover at any zoom.
        // The code is always labelled "Centre code" so a controller knows what it is.
        const codeLabel = center.code ? `Centre code ${escapeHtml(center.code)}` : 'No centre code — click Edit to add'
        const centerIcon = L.divIcon({
          className: 'custom-center-marker',
          html: `
 <div class="waec-centre-marker" role="button" tabindex="0" title="${escapeHtml(
   `${center.name} — ${center.code ? `Centre code ${center.code}` : 'No centre code'}`,
 )}" aria-label="${escapeHtml(`${center.name}, ${center.code ? `centre code ${center.code}` : 'no centre code'}`)}">
 <div class="waec-centre-pin${hasBreach ? ' is-breach' : ''}"></div>
 <div class="waec-centre-pill${hasBreach ? ' is-breach' : ''}">
 <span class="waec-centre-pill-dot" aria-hidden="true"></span>
 <span class="waec-centre-pill-body">
 <span class="waec-centre-pill-name">${escapeHtml(center.name)}</span>
 <span class="waec-centre-pill-code">${codeLabel}</span>
 </span>
 </div>
 </div>
 `,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        })

        // Clicking a center flies straight into it
        const marker = L.marker([center.lat, center.lng], { icon: centerIcon })
        marker.on('click', () => {
          mapInstanceRef.current?.flyTo([center.lat, center.lng], 16, { duration: 0.8 })
        })
        marker.addTo(group)
      })
    })
  }, [centers, mapLoaded, isDesktop])

  // On the national view, frame all visible centres. For a specific region
  // retain the existing local-first framing and dense-cluster fallback.
  const getValidCenters = () => centers.filter((c) => !Number.isNaN(c.lat) && !Number.isNaN(c.lng))

  const frameDefaultView = async (animate: boolean) => {
    const map = mapInstanceRef.current
    if (!map) return
    const L = (await import('leaflet')).default
    if (!mapInstanceRef.current) return

    const valid = getValidCenters()
    if (valid.length === 0) {
      map.setView([6.6924, -1.6241], BASE_ZOOM, { animate })
      return
    }

    if (selectedRegion === 'ALL') {
      map.fitBounds(L.latLngBounds(valid.map((c) => [c.lat, c.lng])), {
        padding: [70, 70],
        maxZoom: 15,
        animate,
      })
      return
    }

    // Dominant region = the one holding the most centers (e.g. Ashanti) —
    // outliers in other regions (Winneba, etc.) stay out of the initial frame.
    const byRegion = new Map<string, typeof valid>()
    for (const c of valid) {
      const key = (c.regionName || 'Other').trim()
      const bucket = byRegion.get(key)
      if (bucket) bucket.push(c)
      else byRegion.set(key, [c])
    }
    const dominant = [...byRegion.values()].sort((a, b) => b.length - a.length)[0]
    const target = dominant.length >= 1 ? dominant : valid

    const padding: [number, number] = [70, 70]
    const bounds = L.latLngBounds(target.map((c) => [c.lat, c.lng]))
    const fitZoom = Math.min(map.getBoundsZoom(bounds, false, padding), 15)

    if (fitZoom >= 11 || target.length === 1) {
      map.fitBounds(bounds, { padding, maxZoom: 15, animate })
    } else {
      const hub = densestCluster(target)
      map.setView([hub.lat, hub.lng], BASE_ZOOM, { animate })
    }
  }

  const didInitialFitRef = useRef(false)
  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded || didInitialFitRef.current) return
    if (getValidCenters().length === 0) return
    didInitialFitRef.current = true
    void frameDefaultView(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centers, mapLoaded])

  // Region-switcher framing: a specific region fits its (already filtered)
  // centre pins; 'ALL' zooms out to the whole of Ghana. The first run is
  // skipped — the initial-fit effect above already framed the default view.
  const GHANA_BOUNDS: [[number, number], [number, number]] = [
    [4.6, -3.4],
    [11.0, 1.3],
  ]
  const frameRegionView = async (region: string) => {
    const map = mapInstanceRef.current
    if (!map) return
    const L = (await import('leaflet')).default
    if (!mapInstanceRef.current) return

    if (region === 'ALL') {
      map.fitBounds(L.latLngBounds(GHANA_BOUNDS), {
        padding: [40, 40],
        animate: true,
      })
      return
    }

    const valid = getValidCenters()
    if (valid.length === 1) {
      map.flyTo([valid[0].lat, valid[0].lng], 14, { duration: 1.1 })
      return
    }
    if (valid.length === 0) return
    map.fitBounds(L.latLngBounds(valid.map((c) => [c.lat, c.lng])), {
      padding: [60, 60],
      maxZoom: 12,
      animate: true,
    })
  }

  const prevRegionRef = useRef<string | null>(null)
  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return
    if (prevRegionRef.current === null) {
      prevRegionRef.current = selectedRegion
      return
    }
    if (prevRegionRef.current === selectedRegion) return
    prevRegionRef.current = selectedRegion
    void frameRegionView(selectedRegion)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRegion, mapLoaded])

  // Track how many centers are inside the current viewport so we can offer a
  // "Show all" chip when some are outside the current viewport.
  const [viewStats, setViewStats] = useState({ visible: 0, total: 0 })
  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map || !mapLoaded) return
    let disposed = false
    let handler: (() => void) | null = null

    import('leaflet').then((leafletModule) => {
      if (disposed || !mapInstanceRef.current) return
      const L = leafletModule.default
      handler = () => {
        const m = mapInstanceRef.current
        if (!m) return
        const valid = centers.filter((c) => !Number.isNaN(c.lat) && !Number.isNaN(c.lng))
        const bounds = m.getBounds()
        const visible = valid.filter((c) => bounds.contains(L.latLng(c.lat, c.lng))).length
        setViewStats({ visible, total: valid.length })
      }
      map.on('moveend', handler)
      handler()
    })

    return () => {
      disposed = true
      if (handler) map.off('moveend', handler)
    }
  }, [centers, mapLoaded])

  // Render / update Officer Markers & Active Corridor Trail without touching tile/center layers.
  // Deferred while a zoom animation is in flight — rebuilding markers mid-zoom
  // is what crashed Leaflet's `_onZoomTransitionEnd` (`_leaflet_pos`).
  useEffect(() => {
    if (!mapInstanceRef.current || !officersLayerRef.current || !mapLoaded) return

    const rebuild = () => {
      import('leaflet').then((leafletModule) => {
        if (!officersLayerRef.current) return
        const L = leafletModule.default
        const group = officersLayerRef.current
        group.clearLayers()

        // 16px status dots (24px invisible hit area) with a 2px white ring and a
        // soft shadow; selected officers grow to 22px with a blue outer ring.
        // Labels show only on hover/focus/tap, for the selected officer, or for
        // SOS officers — and never for anyone else while one officer is selected.
        const mapCenterLng = mapInstanceRef.current?.getCenter()?.lng ?? Infinity
        // Only officers with an actual signal TODAY get a live pin: a check-in
        // (arrival) or a ping received today. Officers with no check-in yet
        // belong in the sidebar's Pending Check-In list, not on the map.
        // SOS officers are always shown regardless of telemetry.
        const todayKey = new Date().toISOString().slice(0, 10)
        const hasSignalToday = (o: FleetOfficer) => {
          if (o.todayArrival?.at) return true
          if (!o.lastPingAt) return false
          const ts = Date.parse(o.lastPingAt)
          if (Number.isNaN(ts)) return false
          return new Date(ts).toISOString().slice(0, 10) === todayKey
        }
        const visibleOfficers = officers.filter((officer) => {
          if (officer.status !== 'SOS' && !hasSignalToday(officer)) return false
          if (statusFilter === 'onsite') return isOfficerAtCentre(officer)
          if (statusFilter === 'enroute')
            return !isOfficerAtCentre(officer) && officer.status !== 'SOS'
          if (statusFilter === 'sos') return officer.status === 'SOS'
          return true
        })
        const markers: any[] = []
        visibleOfficers.forEach((officer) => {
          const isSelected = selectedOfficer?.id === officer.id
          const isSos = officer.status === 'SOS'
          const atCentre = isOfficerAtCentre(officer)
          const stale = isTelemetryStale(officer)
          const arrivedUnconfirmed = Boolean(
            officer.todayArrival && !officerArrivalConfirmed(officer),
          )
          const departedToday = Boolean(officer.todayDeparture)
          const lineName = markerLineName(officer.name || '')
          const meta = markerMetaLine(officer)
          const labelSide = (officer.lng ?? 0) <= mapCenterLng ? 'label-right' : 'label-left'
          const batteryWord =
            typeof officer.battery === 'number' ? `${officer.battery}% battery` : 'no battery data'

          let dotClass = 'waec-officer-dot waec-officer-dot--way'
          if (isSos) dotClass = 'waec-officer-dot waec-officer-dot--sos'
          else if (arrivedUnconfirmed) dotClass = 'waec-officer-dot waec-officer-dot--arrived'
          else if (departedToday || stale) dotClass = 'waec-officer-dot waec-officer-dot--stale'
          else if (atCentre) dotClass = 'waec-officer-dot waec-officer-dot--onsite'

          const sosIcon = isSos
            ? `<svg viewBox="0 0 24 24" width="9" height="9" aria-hidden="true" focusable="false">
 <path d="M12 3.2 2.6 20.3h18.8L12 3.2z" fill="#FFFFFF"></path>
 <path d="M12 8.4v5.4" stroke="#B91C1C" stroke-width="1.9" stroke-linecap="round"></path>
 <circle cx="12" cy="17.1" r="1.15" fill="#B91C1C"></circle>
 </svg>`
            : ''

          const isStale = isTelemetryStale(officer)
          const metaClass = isSos
            ? 'waec-officer-label-meta waec-officer-label-meta--sos'
            : arrivedUnconfirmed
            ? 'waec-officer-label-meta waec-officer-label-meta--arrived'
            : isStale
            ? 'waec-officer-label-meta waec-officer-label-meta--stale'
            : 'waec-officer-label-meta'
          const metaIcon =
            arrivedUnconfirmed && !isSos
              ? '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true" focusable="false" style="display:inline;margin-right:4px;vertical-align:baseline;stroke:currentColor;fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>'
              : isSos
              ? '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true" focusable="false" style="display:inline;margin-right:4px;vertical-align:baseline;"><path d="M12 3.2 2.6 20.3h18.8L12 3.2z" fill="currentColor"></path></svg>'
              : isStale
              ? '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true" focusable="false" style="display:inline;margin-right:4px;vertical-align:baseline;stroke:currentColor;fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>'
              : ''

          const markerHtml = `
 <div role="button" tabindex="0" class="waec-officer-marker${isSelected ? ' is-selected' : ''}${
            isSos ? ' is-sos' : ''
          }${isStale && !isSos ? ' is-stale' : ''} ${labelSide}" title="Last update ${escapeHtml(
            formatTooltipTime(officer.lastPingAt),
          )}" aria-label="${escapeHtml(`${lineName}, ${meta}, ${batteryWord}`)}">
 ${
   isSos
     ? '<span class="waec-officer-ping waec-officer-ping--reduced" aria-hidden="true"></span>'
     : ''
 }
 <span class="${dotClass}" aria-hidden="true">${sosIcon}</span>
 <span class="waec-officer-label" role="status">
 <span class="waec-officer-label-name">${escapeHtml(lineName)}</span>
 <span class="${metaClass}">${metaIcon}${escapeHtml(meta)}</span>
 </span>
 </div>
 `

          const icon = L.divIcon({
            className: 'waec-officer-marker-icon',
            html: markerHtml,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          })

          const marker = L.marker([officer.lat, officer.lng], {
            icon,
            keyboard: false,
            sos: isSos,
            // Used by the co-location cluster badge ("Prempeh College · 3 officers").
            centerName: officer.plannedSchool || officer.assignedCenter || '',
          } as any)

          // Rich pin tooltip: identity, school & paper, check-in time, photo.
          const checkedAt = officer.todayArrival?.at || officer.verifiedTime || officer.lastPingAt
          const checkedLabel = checkedAt
            ? `Checked in today at ${new Date(checkedAt).toLocaleTimeString('en-GB', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
                timeZone: 'Africa/Accra',
              })}`
            : 'No check-in yet'
          const school = officer.arrivalSchool || officer.plannedSchool || officer.assignedCenter
          const popupHtml = `
 <div style="font-family:inherit;min-width:220px;max-width:280px;">
  <p style="margin:0;font-weight:700;font-size:13px;color:#0F172A;">${escapeHtml(officer.name)}</p>
  <p style="margin:2px 0 6px;font-size:11px;color:#64748B;">
   ${escapeHtml(officer.group || 'Unassigned Group')}${officer.isLeader ? ' (Leader)' : ''}${
     officer.region ? ` · ${escapeHtml(officer.region)}` : ''
   }
  </p>
  <p style="margin:0;font-size:12px;color:#0F172A;font-weight:600;">${escapeHtml(school || 'No school yet')}</p>
  <p style="margin:2px 0 0;font-size:11px;color:#64748B;">
   ${escapeHtml(officer.paperName || 'No paper scheduled')}
  </p>
  <p style="margin:4px 0 0;font-size:11px;color:${checkedAt ? '#047857' : '#B45309'};font-weight:600;">
   ${escapeHtml(checkedLabel)}
  </p>
  <a href="/api/field/evidence?latest=1&officerId=${encodeURIComponent(officer.id)}"
     target="_blank" rel="noopener noreferrer"
     style="display:block;margin-top:8px;">
   <img src="/api/field/evidence?latest=1&officerId=${encodeURIComponent(officer.id)}"
        alt="Photo proof"
        style="width:100%;max-height:110px;object-fit:cover;border-radius:8px;border:1px solid #CBD5E1;"
        onerror="this.style.display='none';this.parentNode.style.display='none'" />
  </a>
  <button type="button" data-open-officer="${escapeHtml(officer.id)}"
   style="margin-top:8px;width:100%;min-height:36px;border-radius:8px;border:1px solid #3b57f0;background:#3b57f0;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">
   Open full details
  </button>
 </div>`
          marker.bindPopup(popupHtml, {
            maxWidth: 300,
            className: 'waec-officer-popup',
            autoPanPadding: [24, 96],
          })
          marker.on('popupopen', () => {
            const el = marker.getPopup()?.getElement()
            el?.querySelector('[data-open-officer]')?.addEventListener('click', () =>
              onSelectOfficer(officer),
            )
          })
          marker.on('add', () => {
            const el = marker.getElement()
            if (!el) return
            el.setAttribute(
              'aria-label',
              (el.querySelector('[aria-label]') as HTMLElement | null)?.getAttribute(
                'aria-label',
              ) || '',
            )
            el.addEventListener('keydown', (e: KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelectOfficer(officer)
              }
            })
          })
          markers.push(marker)
        })

        group.addLayers(markers)

        // Corridor trail for the selected officer
        const trail = trailLayerRef.current
        if (trail) {
          trail.clearLayers()
          if (selectedOfficer) {
            const matchingCenter =
              centers.find(
                (c) =>
                  c.code === selectedOfficer.centerCode ||
                  c.name === selectedOfficer.assignedCenter,
              ) || centers[0]

            if (matchingCenter) {
              L.polyline(
                [
                  [selectedOfficer.lat, selectedOfficer.lng],
                  [matchingCenter.lat, matchingCenter.lng],
                ],
                {
                  color: selectedOfficer.status === 'SOS' ? '#ef4444' : '#bef264',
                  weight: 2.5,
                  opacity: 0.85,
                  dashArray: '6, 8',
                },
              ).addTo(trail)
            }
          }
        }
      })
    }

    // The ref always holds the LATEST closure, even when a rebuild is deferred.
    rebuildRef.current = rebuild

    if (zoomInFlightRef.current) {
      pendingRebuildRef.current = true
      return
    }

    const checksum =
      officers
        .map((o) =>
          [o.id, o.lat?.toFixed(5), o.lng?.toFixed(5), o.status, o.lastPingAt, o.battery].join(':'),
        )
        .join('|') + `|${selectedOfficer?.id ?? ''}|${statusFilter}|${centers.length}`
    if (checksumRef.current === checksum) return
    checksumRef.current = checksum

    rebuild()
  }, [officers, selectedOfficer, centers, mapLoaded, onSelectOfficer, statusFilter])

  // Selecting an officer flies straight to them (zoom 15). Skip the very
  // first auto-selection on load so the region framing isn't yanked.
  const didInitialSelectionRef = useRef(false)
  useEffect(() => {
    const id = selectedOfficer?.id || null
    if (!id) return
    if (!didInitialSelectionRef.current) {
      didInitialSelectionRef.current = true
      return
    }
    if (!mapInstanceRef.current || !selectedOfficer) return
    mapInstanceRef.current.flyTo([selectedOfficer.lat, selectedOfficer.lng], 15, {
      duration: 0.9,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOfficer?.id])

  // "Show on map": the map may mount fresh for this navigation, so wait for
  // mapLoaded before flying (the old [focusTarget]-only effect ran before
  // Leaflet existed and the focus was silently lost).
  useEffect(() => {
    if (!mapInstanceRef.current || !focusTarget || !mapLoaded) return
    mapInstanceRef.current.flyTo([focusTarget.lat, focusTarget.lng], focusTarget.zoom || 15, {
      duration: 1.2,
    })
  }, [focusTarget, mapLoaded])

  const handleZoomIn = () => mapInstanceRef.current?.zoomIn()
  const handleZoomOut = () => mapInstanceRef.current?.zoomOut()
  const handleResetView = () => {
    void frameDefaultView(true)
  }
  const handleShowAllCenters = () => {
    const map = mapInstanceRef.current
    if (!map) return
    const valid = getValidCenters()
    if (valid.length === 0) return
    import('leaflet').then((leafletModule) => {
      if (!mapInstanceRef.current) return
      const L = leafletModule.default
      mapInstanceRef.current.fitBounds(L.latLngBounds(valid.map((c) => [c.lat, c.lng])), {
        padding: [70, 70],
        maxZoom: 15,
        animate: true,
      })
    })
  }

  const handleFitAllOfficers = () => {
    const map = mapInstanceRef.current
    if (!map) return
    const valid = officers.filter((o) => !Number.isNaN(o.lat) && !Number.isNaN(o.lng))
    if (valid.length === 0) return
    import('leaflet').then((leafletModule) => {
      if (!mapInstanceRef.current) return
      const L = leafletModule.default
      mapInstanceRef.current.fitBounds(L.latLngBounds(valid.map((o) => [o.lat, o.lng])), {
        padding: [70, 70],
        maxZoom: 15,
        animate: true,
      })
    })
  }

  // Whole-fleet arrivals line. The server's numbers win (they cover every
  // officer); the fallback counts what is on screen if no summary arrived.
  const daySummary: ArrivalsSummary = summary ?? {
    assigned: officers.length,
    arrived: officers.filter((o) => Boolean(o.todayArrival)).length,
    confirmed: officers.filter((o) => Boolean(o.todayArrival) && officerArrivalConfirmed(o)).length,
    unconfirmed: officers.filter((o) => Boolean(o.todayArrival) && !officerArrivalConfirmed(o))
      .length,
    enRoute: 0,
  }
  const arrivedPct =
    daySummary.assigned > 0 ? Math.round((daySummary.arrived / daySummary.assigned) * 100) : 0
  const hasActiveSos = officers.some((o) => o.status === 'SOS')

  // Region-switcher labels: clean names only ("Ashanti Region", never
  // "Ashanti Region Regional Hub"), with the centre count beside the name.
  const regionTotalCount = regionOptions.reduce((sum, o) => sum + o.count, 0)
  const selectedRegionLabel =
    selectedRegion === 'ALL' ? 'All Regions' : formatRegionLabel(selectedRegion)
  const selectedRegionCount =
    selectedRegion === 'ALL'
      ? regionTotalCount
      : (regionOptions.find((o) => o.label === selectedRegionLabel)?.count ?? 0)
  const centreWord = (n: number) => (n === 1 ? 'centre' : 'centres')
  const pickRegion = (region: string) => {
    setRegionMenuOpen(false)
    onRegionChange?.(region)
  }

  const dayPill = (
    <button
      type="button"
      onClick={() => setDayPanelOpen((v) => !v)}
      aria-expanded={dayPanelOpen}
      aria-label={`${daySummary.arrived} of ${daySummary.assigned} officers checked in — open today's list`}
      className="flex w-full flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-3.5 py-2 rounded-full bg-[#0C0F17]/92 border border-[#22263C] shadow-2xl font-sans cursor-pointer hover:border-slate-600 transition"
    >
      <span className="text-xs font-semibold text-white whitespace-nowrap">
        {daySummary.arrived} of {daySummary.assigned} checked in
      </span>
      <span className="h-1.5 w-16 sm:w-24 rounded-full bg-white/10 overflow-hidden shrink-0">
        <span
          className="block h-full rounded-full bg-emerald-400 transition-all"
          style={{ width: `${arrivedPct}%` }}
        />
      </span>
      <span className="text-xs font-semibold text-slate-400 whitespace-nowrap">
        {daySummary.confirmed} confirmed
      </span>
      {exceptions.length > 0 && (
        <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-200 whitespace-nowrap">
          {exceptions.length} to check
        </span>
      )}
    </button>
  )

  const dayPanel = dayPanelOpen ? (
    <div className="absolute top-full mt-2 left-0 lg:left-1/2 lg:-translate-x-1/2 z-30 w-[min(360px,calc(100vw-24px))] max-h-64 overflow-y-auto rounded-xl bg-[#0C0F17]/97 border border-[#22263C] shadow-2xl p-2 space-y-1.5">
      <span className="block px-1.5 pb-0.5 text-xs font-semibold text-slate-500">
        Needs attention today
      </span>
      {exceptions.length === 0 ? (
        <p className="px-1.5 py-2 text-xs font-medium text-slate-400">
          Nothing needs attention right now.
        </p>
      ) : (
        exceptions.map((ex, i) => (
          <button
            key={`${ex.officerId}-${ex.kind}-${i}`}
            type="button"
            onClick={() => {
              const target = officers.find((o) => o.id === ex.officerId)
              if (target) onSelectOfficer(target)
              setDayPanelOpen(false)
            }}
            className="w-full text-left rounded-lg border border-transparent px-2.5 py-2 hover:bg-white/5 hover:border-[#22263C] transition cursor-pointer"
          >
            <span className="flex items-start gap-2">
              <span
                className={`mt-1 size-1.5 shrink-0 rounded-full ${
                  ex.tone === 'critical' ? 'bg-rose-500' : 'bg-amber-400'
                }`}
              />
              <span className="text-xs leading-snug font-medium text-slate-200">{ex.message}</span>
            </span>
          </button>
        ))
      )}
    </div>
  ) : null

  return (
    <div
      className={`relative size-full min-h-[300px] overflow-hidden bg-[#090A0F] select-none font-sans ${
        selectedOfficer ? 'map-has-selection' : ''
      } ${zoomLow ? 'map-zoom-low' : 'map-zoom-high'}`}
    >
      <div ref={mapContainerRef} className="size-full z-0" />

      {/* Mobile status filter chips — horizontally scrollable, never clipped */}
      <div className="lg:hidden absolute top-3 left-3 right-3 z-20 flex gap-2 overflow-x-auto pr-6 pb-1 no-scrollbar [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {(
          [
            { id: 'all', label: `All (${officers.length})` },
            {
              id: 'onsite',
              label: `Checked In (${officers.filter(isOfficerAtCentre).length})`,
            },
            {
              id: 'enroute',
              label: `Pending Check-In (${
                officers.filter((o) => !isOfficerAtCentre(o) && o.status !== 'SOS').length
              })`,
            },
            { id: 'sos', label: `SOS (${officers.filter((o) => o.status === 'SOS').length})` },
          ] as const
        ).map((chip) => {
          const isActive = statusFilter === chip.id
          const activeClass =
            chip.id === 'sos'
              ? 'border-rose-500/60 bg-rose-600 text-white shadow-md'
              : 'border-[#3B57F0] bg-[#1E2B7B] text-white shadow-md'
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => onStatusFilterChange?.(chip.id)}
              aria-pressed={isActive}
              className={`h-9 shrink-0 rounded-full border px-4 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                isActive ? activeClass : 'border-[#2A3048] bg-[#0C0F17]/92 text-slate-300'
              }`}
            >
              {chip.label}
            </button>
          )
        })}
      </div>

      {/* Day arrivals line — desktop, centred between the zone pill and the map switch */}
      <div className="hidden lg:flex absolute top-3.5 left-1/2 -translate-x-1/2 z-20 pointer-events-auto flex-col items-center">
        {dayPanelOpen && (
          <button
            type="button"
            aria-label="Close today's list"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setDayPanelOpen(false)}
          />
        )}
        <div className="relative z-20 w-[min(430px,42vw)]">{dayPill}</div>
        {dayPanel}
      </div>

      {/* Day arrivals line — mobile, under the filter chips. Steps aside for an
 active SOS banner, which owns that space when an emergency is live. */}
      {!hasActiveSos && (
        <div className="lg:hidden absolute top-[72px] left-3 right-3 z-20 pointer-events-auto flex flex-col mt-3">
          {dayPanelOpen && (
            <button
              type="button"
              aria-label="Close today's list"
              className="fixed inset-0 z-10 cursor-default"
              onClick={() => setDayPanelOpen(false)}
            />
          )}
          <div className="relative z-20">{dayPill}</div>
          {dayPanel}
        </div>
      )}

      {/* Top-Left Region Switcher Pill — desktop only. Locked (no chevron)
          for regional staff tied to one region; a dropdown for national HQ. */}
      <div
        className="hidden lg:block absolute top-3.5 left-3.5 sm:top-4 sm:left-4 z-30 pointer-events-auto"
        data-region-switcher
      >
        {regionMenuOpen && (
          <button
            type="button"
            aria-label="Close region menu"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setRegionMenuOpen(false)}
          />
        )}
        <div className="relative z-20">
          {regionLocked ? (
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0C0F17]/90 border border-[#22263C] shadow-xl text-xs font-sans">
              <span className="size-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="font-semibold text-white tracking-tight whitespace-nowrap">
                {selectedRegionLabel}
              </span>
              <span className="font-medium text-slate-400 tabular-nums whitespace-nowrap">
                {selectedRegionCount} {centreWord(selectedRegionCount)}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setRegionMenuOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={regionMenuOpen}
              aria-label={`Region: ${selectedRegionLabel}. Change region`}
              className="flex items-center gap-2 pl-3.5 pr-2.5 py-1.5 rounded-full bg-[#0C0F17]/90 border border-[#22263C] shadow-xl text-xs font-sans hover:border-slate-500/60 transition cursor-pointer"
            >
              <span className="size-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="font-semibold text-white tracking-tight whitespace-nowrap">
                {selectedRegionLabel}
              </span>
              <span className="font-medium text-slate-400 tabular-nums whitespace-nowrap">
                {selectedRegionCount} {centreWord(selectedRegionCount)}
              </span>
              <ChevronDown
                className={`size-3.5 shrink-0 text-slate-400 transition-transform ${regionMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>
          )}

          {regionMenuOpen && !regionLocked && (
            <div
              role="listbox"
              aria-label="Choose a region"
              className="absolute top-full left-0 mt-2 w-64 max-h-[min(60vh,420px)] overflow-y-auto rounded-xl bg-[#0C0F17]/97 border border-[#22263C] shadow-2xl py-1.5 animate-in fade-in slide-in-from-top-1"
            >
              <button
                type="button"
                role="option"
                aria-selected={selectedRegion === 'ALL'}
                onClick={() => pickRegion('ALL')}
                className={`w-full flex items-center gap-2 px-3.5 py-2 text-xs transition cursor-pointer ${
                  selectedRegion === 'ALL'
                    ? 'bg-[#1E2B7B]/40 text-white'
                    : 'text-slate-200 hover:bg-white/5'
                }`}
              >
                <span className="flex-1 text-left font-semibold">All Regions</span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {regionTotalCount} {centreWord(regionTotalCount)}
                </span>
                {selectedRegion === 'ALL' ? (
                  <Check className="size-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <span className="size-3.5 shrink-0" />
                )}
              </button>
              <div className="my-1 border-t border-[#22263C]" />
              {regionOptions.length === 0 ? (
                <p className="px-3.5 py-2 text-xs text-slate-500">No centres loaded yet.</p>
              ) : (
                regionOptions.map((option) => {
                  const isSelected = formatRegionLabel(selectedRegion) === option.label
                  return (
                    <button
                      key={option.label}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => pickRegion(regionBaseName(option.label))}
                      className={`w-full flex items-center gap-2 px-3.5 py-2 text-xs transition cursor-pointer ${
                        isSelected
                          ? 'bg-[#1E2B7B]/40 text-white'
                          : 'text-slate-200 hover:bg-white/5'
                      }`}
                    >
                      <span className="flex-1 text-left font-semibold">{option.label}</span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {option.count} {centreWord(option.count)}
                      </span>
                      {isSelected ? (
                        <Check className="size-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <span className="size-3.5 shrink-0" />
                      )}
                    </button>
                  )
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Map / Satellite Switcher — desktop only (mobile uses Layers) */}
      <div className="hidden lg:block absolute top-3.5 right-3.5 sm:top-4 sm:right-4 z-10 pointer-events-auto">
        <div className="flex items-center rounded-full bg-[#0C0F17]/90 border border-[#22263C] p-1 shadow-xl text-xs font-sans">
          <button
            type="button"
            onClick={() => setMapMode('map')}
            className={`px-3 py-1 rounded-full text-xs transition cursor-pointer ${
              mapMode === 'map'
                ? 'bg-[#1E2B7B] text-white font-semibold shadow-xs'
                : 'text-slate-400 hover:text-white font-medium'
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => setMapMode('satellite')}
            className={`px-3 py-1 rounded-full text-xs transition cursor-pointer ${
              mapMode === 'satellite'
                ? 'bg-[#1E2B7B] text-white font-semibold shadow-xs'
                : 'text-slate-400 hover:text-white font-medium'
            }`}
          >
            Satellite
          </button>
        </div>
      </div>

      {/* Bottom-Left Legend — collapsed into a button that opens a popover */}
      <div className="absolute bottom-6 left-3.5 sm:left-4 z-20 hidden md:block">
        {legendOpen && (
          <button
            type="button"
            aria-label="Close legend"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setLegendOpen(false)}
          />
        )}
        {legendOpen && (
          <div className="absolute bottom-full left-0 mb-2 z-20 flex flex-col gap-1.5 rounded-xl bg-[#0C0F17]/95 border border-[#22263C] px-3 py-2.5 shadow-2xl font-sans w-52">
            <span className="text-xs font-semibold text-slate-500 mb-0.5">Map Legend</span>
            <LegendItem color="#10B981" label="Officer on site" />
            <LegendItem color="#F59E0B" label="Arrived — not signed in" />
            <LegendItem color="#38bdf8" label="Officer en route" />
            <LegendSosItem />
            <LegendStaleItem />
            <LegendItem color="#F6D300" label="Selected officer" />
            <LegendItem color="#38bdf8" label="Check-in area (radius)" dashed />
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300 whitespace-nowrap">
              <span className="size-4 shrink-0 rounded-full border border-sky-400/50 bg-[#0C0F17] flex items-center justify-center text-[8px] font-semibold text-sky-300">
                5
              </span>
              <span>Clustered officers</span>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setLegendOpen((v) => !v)}
          aria-expanded={legendOpen}
          className="relative z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0C0F17]/90 border border-[#22263C] shadow-xl text-xs font-sans font-semibold text-slate-300 hover:text-white hover:border-slate-600 transition cursor-pointer"
        >
          <span className="flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            <span className="size-1.5 rounded-full bg-sky-400" />
            <span className="size-1.5 rounded-full bg-amber-400" />
            <span className="size-1.5 rounded-full bg-rose-500" />
          </span>
          Legend
        </button>
      </div>

      {/* Bottom-Center "centers outside view" chip — appears only when some
 centres are outside the current viewport. */}
      {viewStats.total > 0 && viewStats.visible < viewStats.total && (
        <div className="hidden md:block absolute bottom-6 left-1/2 -translate-x-1/2 z-10 pointer-events-auto">
          <button
            type="button"
            onClick={handleShowAllCenters}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0C0F17]/90 border border-sky-500/30 shadow-xl text-xs font-sans cursor-pointer hover:border-sky-400/60 hover:bg-[#0C0F17] transition"
          >
            <span className="size-1.5 rounded-full bg-sky-400 shrink-0 " />
            <span className="text-slate-300 font-medium whitespace-nowrap">
              {viewStats.visible} of {viewStats.total} centers in view
            </span>
            <span className="text-sky-400 font-semibold whitespace-nowrap">Show all</span>
          </button>
        </div>
      )}

      {/* Bottom-Right Vertical Floating Tool Cluster */}
      <div className="absolute bottom-6 right-3.5 sm:bottom-6 sm:right-4 z-10 flex flex-col items-center gap-2 pointer-events-auto">
        <div className="hidden lg:flex flex-col rounded-xl bg-[#0C0F17]/90 border border-[#22263C] shadow-2xl overflow-hidden divide-y divide-[#22263C]">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="p-2.5 text-slate-300 hover:text-white hover:bg-white/5 active:bg-white/10 transition cursor-pointer"
            title="Zoom in"
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="p-2.5 text-slate-300 hover:text-white hover:bg-white/5 active:bg-white/10 transition cursor-pointer"
            title="Zoom out"
          >
            <Minus className="size-4" />
          </button>
        </div>

        {/* Layers — dark map / satellite */}
        <div className="relative">
          {layersOpen && (
            <>
              <button
                type="button"
                aria-label="Close layers"
                className="fixed inset-0 z-20 cursor-default"
                onClick={() => setLayersOpen(false)}
              />
              <div className="absolute right-full bottom-0 mr-2 z-30 w-44 overflow-hidden rounded-2xl border border-[#22263C] bg-[#0F121E] shadow-2xl py-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMapMode('map')
                    setLayersOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-white/5 hover:text-white transition cursor-pointer"
                >
                  <MapIcon className="size-4 shrink-0 text-slate-400" />
                  <span className="flex-1 text-left">Dark map</span>
                  {mapMode === 'map' && <Check className="size-4 text-indigo-300" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMapMode('satellite')
                    setLayersOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-white/5 hover:text-white transition cursor-pointer"
                >
                  <Satellite className="size-4 shrink-0 text-slate-400" />
                  <span className="flex-1 text-left">Satellite</span>
                  {mapMode === 'satellite' && <Check className="size-4 text-indigo-300" />}
                </button>
              </div>
            </>
          )}
          <button
            type="button"
            onClick={() => setLayersOpen((v) => !v)}
            aria-label="Map layers"
            title="Map layers"
            aria-expanded={layersOpen}
            className="size-11 rounded-xl bg-[#0C0F17]/90 border border-[#22263C] text-slate-300 hover:text-white hover:bg-white/5 active:bg-white/10 flex items-center justify-center shadow-2xl transition cursor-pointer"
          >
            <Layers className="size-4.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleFitAllOfficers}
          aria-label="Fit all officers"
          className="size-11 rounded-xl bg-[#0C0F17]/90 border border-[#22263C] text-slate-300 hover:text-white hover:bg-white/5 active:bg-white/10 flex items-center justify-center shadow-2xl transition cursor-pointer"
          title="Fit all officers"
        >
          <Users className="size-4.5" />
        </button>

        <button
          type="button"
          onClick={handleResetView}
          aria-label="Center view"
          className="size-11 rounded-xl bg-[#0C0F17]/90 border border-[#22263C] text-slate-300 hover:text-white hover:bg-white/5 active:bg-white/10 flex items-center justify-center shadow-2xl transition cursor-pointer"
          title="Recenter Map"
        >
          <Crosshair className="size-4.5" />
        </button>
      </div>
    </div>
  )
}

function LegendItem({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-xs font-medium text-slate-300 whitespace-nowrap">
      {dashed ? (
        <span
          className="size-3 shrink-0 rounded-full border-2 border-dashed"
          style={{ borderColor: color }}
        />
      ) : (
        <span
          className="size-2.5 shrink-0 rounded-full border border-white/70"
          style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
        />
      )}
      <span>{label}</span>
    </div>
  )
}

function LegendSosItem() {
  return (
    <div className="flex items-center gap-2 text-xs font-medium text-slate-300 whitespace-nowrap">
      <span className="relative flex size-2.5 shrink-0 items-center justify-center">
        <span className="absolute inline-flex size-full rounded-full bg-status-sos opacity-60 " />
        <span className="relative inline-flex size-2.5 rounded-full border border-white/70 bg-status-sos" />
      </span>
      <span>SOS emergency</span>
    </div>
  )
}

function LegendStaleItem() {
  return (
    <div className="flex items-center gap-2 text-xs font-medium text-slate-300 whitespace-nowrap">
      <span
        className="size-2.5 shrink-0 rounded-full border-2 border-slate-400 bg-transparent"
        title="Telemetry older than 5 minutes"
      />
      <span>Stale telemetry (&gt;5 min)</span>
    </div>
  )
}
