'use client'

/**
 * Officer emergency trigger — dock button only (nothing floats over content).
 *
 * Press and hold 1.5s with a progress ring; a full-screen "Keep holding"
 * overlay mirrors the hold (role="alertdialog"). Release cancels. Keyboard
 * Space/Enter hold works the same. Vibration on start/complete/cancel.
 * Offline completes queue the SOS on the page side.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import {
  SOS_HOLD_MS,
  SOS_RESET_MS,
  sosHoldProgress,
  sosResultLabel,
} from '@/lib/field/sos'

interface SosHoldButtonProps {
  onTriggerSos: () => Promise<void> | void
  isOffline?: boolean
}

type Phase = 'idle' | 'sent' | 'cancelled'

const RING_RADIUS = 18
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const OVERLAY_RING_RADIUS = 84
const OVERLAY_CIRCUMFERENCE = 2 * Math.PI * OVERLAY_RING_RADIUS
const CANCEL_RESET_MS = 2000

function vibrate(pattern: number | number[]) {
  if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return
  try {
    navigator.vibrate(pattern)
  } catch {
    // Haptics are a bonus, never a requirement.
  }
}

export function SosHoldButton({ onTriggerSos, isOffline = false }: SosHoldButtonProps) {
  const [progress, setProgress] = useState(0)
  const [holding, setHolding] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const startRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
    }
  }, [])

  const reset = useCallback(() => {
    setProgress(0)
    setHolding(false)
    setPhase('idle')
    startRef.current = null
  }, [])

  const complete = useCallback(async () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    startRef.current = null
    setHolding(false)
    setProgress(1)
    setPhase('sent')
    vibrate([140, 70, 240])
    try {
      await onTriggerSos()
    } catch {
      // The page shows a toast if dispatch fails; never leave the button stuck.
    }
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
    resetTimerRef.current = setTimeout(() => {
      if (mountedRef.current) reset()
    }, SOS_RESET_MS)
  }, [onTriggerSos, reset])

  const step = useCallback(
    (now: number) => {
      if (startRef.current === null) return
      const next = sosHoldProgress(now - startRef.current)
      setProgress(next)
      if (next >= 1) {
        void complete()
        return
      }
      frameRef.current = requestAnimationFrame(step)
    },
    [complete],
  )

  const start = useCallback(() => {
    if (phase !== 'idle' || holding) return
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
    setHolding(true)
    setProgress(0)
    startRef.current = performance.now()
    vibrate(35)
    frameRef.current = requestAnimationFrame(step)
  }, [holding, phase, step])

  const cancel = useCallback(() => {
    if (!holding || phase !== 'idle') return
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    startRef.current = null
    setHolding(false)
    setProgress(0)
    setPhase('cancelled')
    vibrate(45)
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
    resetTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setPhase('idle')
    }, CANCEL_RESET_MS)
  }, [holding, phase])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if ((event.code === 'Space' || event.code === 'Enter') && !event.repeat) {
      event.preventDefault()
      start()
    }
  }

  const handleKeyUp = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      cancel()
    }
  }

  const feedback =
    phase === 'sent'
      ? sosResultLabel(isOffline)
      : phase === 'cancelled'
        ? 'Cancelled — hold again to send help'
        : null

  const subLabel =
    phase === 'sent'
      ? 'Regional Command alerted'
      : holding
        ? 'Keep holding…'
        : isOffline
          ? 'Hold to save — sends when back online'
          : 'Press and hold 1.5 seconds'

  const remainingSeconds = Math.max(0, (1 - progress) * (SOS_HOLD_MS / 1000))

  const ring = (
    <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
      <circle
        cx="22"
        cy="22"
        r={RING_RADIUS}
        fill="none"
        stroke="rgba(255,255,255,0.24)"
        strokeWidth="3"
      />
      <circle
        cx="22"
        cy="22"
        r={RING_RADIUS}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
        className="transition-[stroke-dashoffset] duration-75 ease-linear motion-reduce:transition-none"
      />
    </svg>
  )

  return (
    <div className="relative w-full">
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute left-0 right-0 -top-11 z-10 mx-auto w-max max-w-[90vw] rounded-xl px-3 py-2 text-center text-sm font-medium shadow-lg ${
            phase === 'sent' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-[#1A1204]'
          }`}
        >
          {feedback}
        </div>
      )}

      <button
        type="button"
        aria-label="Emergency SOS. Press and hold for 1.5 seconds to send your location to Regional Command."
        onPointerDown={(event) => {
          event.preventDefault()
          event.currentTarget.focus()
          start()
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onPointerLeave={cancel}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        style={{ touchAction: 'none' }}
        className={`flex h-[60px] w-full items-center gap-3 rounded-2xl border-2 px-4 transition select-none cursor-pointer active:scale-[0.99] motion-reduce:transition-none ${
          holding
            ? 'border-rose-500 bg-rose-600/20 text-rose-100'
            : 'border-rose-500/70 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15'
        }`}
      >
        <span className="relative flex size-11 shrink-0 items-center justify-center">
          {ring}
          {phase === 'sent' ? (
            <Check className="relative z-10 size-5 text-white" strokeWidth={3} />
          ) : (
            <AlertTriangle className="relative z-10 size-5 text-rose-300" />
          )}
        </span>
        <span className="min-w-0 flex-1 text-left leading-tight">
          <span className="block text-base font-semibold">Hold for SOS</span>
          <span className="block text-sm text-rose-200/70">{subLabel}</span>
        </span>
      </button>

      {holding && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={`Keep holding. Sending SOS in ${remainingSeconds.toFixed(1)} seconds.`}
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-5 bg-[#1A0508]/92 px-6 text-center font-sans"
        >
          <span className="relative flex size-48 items-center justify-center">
            <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 200 200" aria-hidden="true">
              <circle
                cx="100"
                cy="100"
                r={OVERLAY_RING_RADIUS}
                fill="none"
                stroke="rgba(255,255,255,0.18)"
                strokeWidth="7"
              />
              <circle
                cx="100"
                cy="100"
                r={OVERLAY_RING_RADIUS}
                fill="none"
                stroke="#F87171"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={OVERLAY_CIRCUMFERENCE}
                strokeDashoffset={OVERLAY_CIRCUMFERENCE * (1 - progress)}
                className="transition-[stroke-dashoffset] duration-75 ease-linear motion-reduce:transition-none"
              />
            </svg>
            <AlertTriangle className="size-16 text-rose-300" aria-hidden="true" />
          </span>
          <p className="text-2xl font-bold text-white">Keep holding</p>
          <p className="max-w-xs text-base leading-relaxed text-rose-100/85">
            Sending SOS in {remainingSeconds.toFixed(1)} seconds. Your controller will get your
            location.
          </p>
          <button
            type="button"
            onClick={cancel}
            onPointerDown={cancel}
            className="min-h-12 rounded-xl border border-white/30 bg-white/5 px-6 text-base font-semibold text-white cursor-pointer"
          >
            Let go to cancel
          </button>
        </div>
      )}
    </div>
  )
}
