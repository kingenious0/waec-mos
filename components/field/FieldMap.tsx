'use client'

import React, { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import { MapPin, Crosshair, Expand } from 'lucide-react'

type MapMode = 'map' | 'satellite'

interface FieldMapProps {
  centerName: string
  centerCode?: string
  centerLat: number
  centerLng: number
  radiusMeters?: number
  isInside?: boolean
  distanceMeters?: number | null
  userLat?: number
  userLng?: number
  /** Compact home card: hide the centre-name label (school named once, in Today card). */
  hideCenterLabel?: boolean
  /** When set, an expand button opens the full-screen map. */
  onExpand?: () => void
}

export default function FieldMap({
  centerName,
  centerCode = '',
  centerLat,
  centerLng,
  radiusMeters = 150,
  isInside = false,
  distanceMeters = null,
  userLat,
  userLng,
  hideCenterLabel = false,
  onExpand,
}: FieldMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<any>(null)
  const overlayLayerRef = useRef<any>(null)
  const tileLayerRef = useRef<any>(null)
  const hasFittedRef = useRef(false)
  const [mapMode, setMapMode] = useState<MapMode>('map')

  const createTileLayer = (L: any, mode: MapMode) =>
    mode === 'satellite'
      ? L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          { maxZoom: 19, attribution: '&copy; Esri, Maxar, Earthstar Geographics' },
        )
      : L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          subdomains: ['a', 'b', 'c'],
        })

  const hasOfficerCoords = userLat !== undefined && userLng !== undefined
  const officerLat = hasOfficerCoords ? userLat! : centerLat
  const officerLng = hasOfficerCoords ? userLng! : centerLng

  const distanceFormatted =
    distanceMeters === null || distanceMeters === undefined
      ? 'Acquiring GPS'
      : distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toFixed(1)} km from centre`
      : `${distanceMeters} m from centre`

  const fitView = (map: any, L: any) => {
    if (!map || !L) return
    if (hasOfficerCoords) {
      map.fitBounds(
        L.latLngBounds([
          [centerLat, centerLng],
          [officerLat, officerLng],
        ]),
        { padding: [60, 60], maxZoom: isInside ? 17 : 16 },
      )
    } else {
      map.setView([centerLat, centerLng], 16)
    }
  }

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current) return
    let isCancelled = false
    let ro: ResizeObserver | null = null

    import('leaflet').then((m) => {
      if (isCancelled || !containerRef.current) return
      const L = m.default || m
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }

      const map = L.map(containerRef.current, {
        center: [centerLat, centerLng],
        zoom: 16,
        zoomControl: false,
        attributionControl: false,
      })
      mapInstanceRef.current = map

      tileLayerRef.current = createTileLayer(L, 'map').addTo(map)

      overlayLayerRef.current = L.layerGroup().addTo(map)

      setTimeout(() => {
        if (!isCancelled && mapInstanceRef.current) {
          mapInstanceRef.current.invalidateSize()
          fitView(mapInstanceRef.current, L)
          hasFittedRef.current = true
        }
      }, 100)

      if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
        ro = new ResizeObserver(() => mapInstanceRef.current?.invalidateSize())
        ro.observe(containerRef.current)
      }
    })

    return () => {
      isCancelled = true
      hasFittedRef.current = false
      ro?.disconnect()
      mapInstanceRef.current?.remove()
      mapInstanceRef.current = null
      overlayLayerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Map / Satellite switch — swap only the tile layer, keep pins and view.
  useEffect(() => {
    if (!mapInstanceRef.current) return
    let cancelled = false
    import('leaflet').then((m) => {
      if (cancelled || !mapInstanceRef.current) return
      const L = m.default || m
      if (tileLayerRef.current) mapInstanceRef.current.removeLayer(tileLayerRef.current)
      tileLayerRef.current = createTileLayer(L, mapMode).addTo(mapInstanceRef.current)
      tileLayerRef.current.bringToBack()
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMode])

  // Update dynamic venue geofence, officer marker, and vector line without tearing down tiles
  useEffect(() => {
    if (!mapInstanceRef.current || !overlayLayerRef.current) return
    let isCancelled = false

    import('leaflet').then((m) => {
      if (isCancelled || !mapInstanceRef.current || !overlayLayerRef.current) return
      const L = m.default || m
      const group = overlayLayerRef.current
      group.clearLayers()

      L.circle([centerLat, centerLng], {
        radius: radiusMeters,
        color: '#3B57F0',
        weight: 2,
        fillColor: '#3B57F0',
        fillOpacity: 0.16,
      }).addTo(group)

      const venueIcon = L.divIcon({
        className: 'custom-venue-pin',
        html: '<div style="width:20px;height:20px;border-radius:50%;background:#F6D300;border:3px solid #111420;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>',
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      })
      L.marker([centerLat, centerLng], { icon: venueIcon }).addTo(group)

      if (hasOfficerCoords) {
        const officerIcon = L.divIcon({
          className: 'custom-officer-dot',
          html: `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
 <div style="position:absolute;width:24px;height:24px;border-radius:50%;background:rgba(59,87,240,0.28);"></div>
 <div style="width:12px;height:12px;border-radius:50%;background:#3B57F0;border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(0,0,0,0.3);"></div>
 </div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        })
        L.marker([officerLat, officerLng], { icon: officerIcon }).addTo(group)

        L.polyline(
          [
            [centerLat, centerLng],
            [officerLat, officerLng],
          ],
          {
            color: isInside ? '#10B981' : '#F59E0B',
            weight: 2.5,
            dashArray: isInside ? undefined : '6, 6',
          },
        ).addTo(group)
      }

      if (!hasFittedRef.current || hasOfficerCoords) {
        fitView(mapInstanceRef.current, L)
        hasFittedRef.current = true
      }
    })

    return () => {
      isCancelled = true
    }
  }, [centerLat, centerLng, officerLat, officerLng, radiusMeters, isInside, hasOfficerCoords])

  const handleRecenter = () => {
    if (!mapInstanceRef.current) return
    import('leaflet').then((m) => {
      const L = m.default || m
      mapInstanceRef.current.invalidateSize()
      fitView(mapInstanceRef.current, L)
    })
  }

  return (
    <div className="relative w-full h-full flex-1 rounded-2xl overflow-hidden border border-[#1A2035] bg-[#E3E7EC] select-none shadow-inner">
      <div ref={containerRef} className="absolute inset-0 z-0 w-full h-full" />
      {!hideCenterLabel && (
        <div className="absolute top-3 left-3 z-[400] flex max-w-[calc(100%_-_1.5rem)] items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0B0F1A]/90 border border-[#1E273E] text-xs font-semibold text-white shadow-lg ">
          <MapPin className="size-3.5 text-[#F6D300] shrink-0" />
          <span className="min-w-0 truncate">{centerName}</span>
          <span className="shrink-0 text-xs font-medium text-[#F6D300] bg-[#1A2035] px-1.5 py-0.5 rounded border border-[#27324B] tabular-nums">
            {centerCode}
          </span>
        </div>
      )}
      <div className="absolute bottom-3 left-3 z-[400] flex max-w-[calc(100%_-_4.5rem)] items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0B0F1A]/90 border border-[#1E273E] text-xs font-semibold text-white shadow-lg tabular-nums">
        <span
          className={`size-2 rounded-full shrink-0 ${
            hasOfficerCoords ? (isInside ? 'bg-emerald-400' : 'bg-[#F6D300]') : 'bg-sky-400'
          }`}
        />
        <span className="min-w-0 truncate">{distanceFormatted}</span>
      </div>
      <div
        role="group"
        aria-label="Map style"
        className="absolute top-3 right-3 z-[400] flex items-center rounded-full bg-[#0B0F1A]/90 border border-[#1E273E] p-1 shadow-lg text-xs font-sans"
      >
        {(
          [
            { id: 'map', label: 'Map' },
            { id: 'satellite', label: 'Satellite' },
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => setMapMode(option.id)}
            aria-pressed={mapMode === option.id}
            className={`min-h-8 px-3 rounded-full transition cursor-pointer ${
              mapMode === option.id
                ? 'bg-[#1E2B7B] text-white font-semibold shadow'
                : 'text-slate-400 hover:text-white font-medium'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="absolute bottom-3 right-3 z-[400] flex flex-col gap-2">
        {onExpand && (
          <button
            type="button"
            onClick={onExpand}
            aria-label="Expand map to full screen"
            title="Expand map"
            className="flex size-10 items-center justify-center rounded-full bg-[#0B0F1A]/90 border border-[#1E273E] text-white hover:text-[#F6D300] shadow-lg transition cursor-pointer"
          >
            <Expand className="size-5" />
          </button>
        )}
        <button
          type="button"
          onClick={handleRecenter}
          aria-label="Recenter map on venue and officer"
          title="Recenter"
          className="flex size-10 items-center justify-center rounded-full bg-[#0B0F1A]/90 border border-[#1E273E] text-[#F6D300] hover:text-white shadow-lg transition cursor-pointer"
        >
          <Crosshair className="size-5" />
        </button>
      </div>
    </div>
  )
}
