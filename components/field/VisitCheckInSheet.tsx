'use client'

import React, { useEffect, useRef, useState } from 'react'
import { verifyVisit, visitVerificationLabel } from '@/lib/field/visit-verification'
import { useDialogFocus } from '@/hooks/use-dialog-focus'
import { Camera, Check, Loader2, MapPin, RefreshCw, X } from 'lucide-react'
import {
  SchoolPickerSheet,
  type PickerCenter,
} from '@/components/field/SchoolPickerSheet'

export interface VisitGpsState {
  lat: number
  lng: number
  accuracyM?: number | null
  inside: boolean
  distanceM: number | null
}

interface VisitCheckInSheetProps {
  open: boolean
  centers: PickerCenter[]
  initialCenterId?: string | null
  defaultRegion?: string | null
  gps: VisitGpsState | null
  busy?: boolean
  onClose: () => void
  onSubmit: (centerId: string, photoDataUrl: string) => void
}

function formatDistance(m: number | null): string {
  if (m === null) return ''
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km away` : `${m} m away`
}

/**
 * Arrival check-in sheet: choose/change the centre, confirm GPS inside or
 * outside the boundary, and capture a LIVE photo (in-app camera only —
 * gallery uploads are never offered). Submit is blocked until a photo
 * exists; the visit is then recorded server-side with the paper matched
 * at that moment.
 */
export function VisitCheckInSheet({
  open,
  centers,
  initialCenterId,
  defaultRegion,
  gps,
  busy = false,
  onClose,
  onSubmit,
}: VisitCheckInSheetProps) {
  const [selectedCenterId, setSelectedCenterId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const dialogRef = useDialogFocus(open, () => { if (!pickerOpen && !busy) onClose() })
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null)
  const [cameraLive, setCameraLive] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const cameraRequestRef = useRef(0)

  useEffect(() => {
    if (open) {
      setSelectedCenterId(initialCenterId || null)
      setPhotoDataUrl(null)
      setCameraError(null)
      setPickerOpen(false)
      stopCamera()
    } else {
      setPickerOpen(false)
      stopCamera()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => () => stopCamera(), [])

  function stopCamera() {
    cameraRequestRef.current += 1
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCameraLive(false)
    setStarting(false)
    if (videoRef.current) videoRef.current.srcObject = null
  }

  const startCamera = async () => {
    if (!open || starting) return
    stopCamera()
    const requestId = ++cameraRequestRef.current
    setCameraError(null)
    setStarting(true)
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable')
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      })
      // A late permission grant must not leave the camera running after close.
      if (cameraRequestRef.current !== requestId) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream
      setCameraLive(true)
    } catch {
      if (cameraRequestRef.current === requestId) setCameraError('Camera is not available. Allow camera access, then try again.')
    } finally {
      if (cameraRequestRef.current === requestId) setStarting(false)
    }
  }

  useEffect(() => {
    if (!cameraLive || !videoRef.current || !streamRef.current) return
    const video = videoRef.current
    video.srcObject = streamRef.current
    void video.play().catch(() => setCameraError('Camera preview could not start. Close the sheet and try again.'))
  }, [cameraLive, photoDataUrl])

  const capturePhoto = () => {
    const video = videoRef.current
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Camera is still starting. Wait for the preview, then try again.')
      return
    }
    try {
      const canvas = document.createElement('canvas')
      // Keep the capture within the existing server payload limit.
      const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Capture unavailable')
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      setPhotoDataUrl(canvas.toDataURL('image/jpeg', 0.85))
      setCameraError(null)
      stopCamera()
    } catch { setCameraError('Could not capture the photo. Try again.') }
  }

  const selectedCenter = centers.find((c) => c.id === selectedCenterId) || null
  const verification = selectedCenter ? verifyVisit(selectedCenter, initialCenterId || null, gps) : null
  const canSubmit = Boolean(selectedCenter && photoDataUrl && !busy)

  if (!open) return null

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Check in at your school"
      className="fixed inset-0 z-[65] font-sans"
    >
      <button
        type="button"
        aria-label="Close check-in"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/70 cursor-default animate-in fade-in"
      />
      <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-3xl border-t border-[#1E273E] bg-[#0B0E14] shadow-2xl animate-in slide-in-from-bottom duration-300">
        <div className="flex items-start justify-between gap-3 border-b border-[#1E2438] px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-white">Check in at your school</h3>
            <p className="mt-0.5 text-sm text-slate-400">
              Pick the centre, take a live photo, then submit.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            data-initial-focus
            className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          {/* Centre selection */}
          <div>
            <p className="mb-1.5 text-sm font-semibold text-slate-300">Your school</p>
            <div className="flex items-center gap-2 rounded-xl border border-[#2A3048] bg-[#0A0D17] px-3 py-2.5">
              <MapPin className="size-4 shrink-0 text-sky-400" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-100">
                  {selectedCenter ? selectedCenter.name : 'No school chosen yet'}
                </span>
                {selectedCenter?.code && (
                  <span className="block text-xs text-slate-500">
                    Centre code {selectedCenter.code}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="min-h-11 shrink-0 px-2 text-sm font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                Change
              </button>
            </div>
          </div>

          {/* GPS status */}
          <div>
            <p className="mb-1.5 text-sm font-semibold text-slate-300">Your location</p>
            {verification ? (
              <div role="status" className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
                verification.needsReview
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              }`}>
                <p>{verification.needsReview ? visitVerificationLabel(verification.status) : 'Inside the check-in area'}
                  {verification.distanceM !== null ? ` · ${formatDistance(verification.distanceM)}` : ''}</p>
                {verification.needsReview && (
                  <p className="mt-1 text-xs">Your photo visit will be recorded for command review. It will not confirm your attendance automatically.</p>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-400" role="status">Choose the school to check its location.</p>
            )}
          </div>

          {/* Live photo */}
          <div>
            <p className="mb-1.5 text-sm font-semibold text-slate-300">Live photo of the school</p>
            {photoDataUrl ? (
              <div className="space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoDataUrl}
                  alt="Captured school photo"
                  className="max-h-64 w-full rounded-xl border border-[#2A3048] object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPhotoDataUrl(null)
                    void startCamera()
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                  Take it again
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={
                    cameraLive
                      ? 'max-h-72 w-full rounded-xl border border-[#2A3048] bg-black object-cover'
                      : 'hidden'
                  }
                />
                {cameraLive ? (
                  <button
                    type="button"
                    onClick={capturePhoto}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#3B57F0] px-4 text-base font-semibold text-white hover:bg-[#4b65ff] cursor-pointer"
                  >
                    <Camera className="size-5" aria-hidden="true" />
                    Capture photo
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      disabled={starting || !selectedCenter || busy}
                      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#2A3048] bg-[#131823] px-4 text-base font-semibold text-white hover:bg-[#1A2035] disabled:opacity-50 cursor-pointer"
                    >
                      {starting ? (
                        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Camera className="size-5" aria-hidden="true" />
                      )}
                      Take a live photo
                    </button>
                    <p className="text-sm text-slate-500">
                      The photo is taken now, in this app — gallery uploads are not used.
                    </p>
                  </>
                )}
                {cameraError && <p role="alert" className="text-sm text-rose-300">{cameraError}</p>}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              if (selectedCenter && photoDataUrl) onSubmit(selectedCenter.id, photoDataUrl)
            }}
            className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#3B57F0] px-4 text-base font-semibold text-white hover:bg-[#4b65ff] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {busy ? (
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="size-5" aria-hidden="true" />
            )}
            {busy ? 'Saving your visit…' : verification?.needsReview ? 'Submit for command review' : 'Submit check-in'}
          </button>
          {!photoDataUrl && (
            <p className="text-center text-sm text-slate-500">
              Take a live photo to submit your check-in.
            </p>
          )}
        </div>
      </div>

      <SchoolPickerSheet
        open={pickerOpen}
        title="Choose your school"
        centers={centers}
        defaultRegion={defaultRegion}
        onClose={() => setPickerOpen(false)}
        onPick={(centerId) => {
          if (centerId !== selectedCenterId) {
            stopCamera()
            setPhotoDataUrl(null)
            setCameraError(null)
          }
          setSelectedCenterId(centerId)
          setPickerOpen(false)
        }}
      />
    </div>
  )
}
