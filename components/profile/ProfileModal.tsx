'use client'

import React, { useState, useEffect, useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import { SessionData } from '@/lib/auth/session'
import { useDialogFocus } from '@/hooks/use-dialog-focus'
import { X, Pencil, Eye, EyeOff, CheckCircle2, Star, LogOut, Building2 } from 'lucide-react'

interface ProfileModalProps {
  isOpen: boolean
  onClose: () => void
  session: SessionData | null
  onDutyStatus?: string
  onSave?: (updated: Partial<SessionData>) => Promise<boolean | void> | boolean | void
  onLogout?: () => void
  /**
   * The officer's centre for today, read from the database (daily school plan,
   * deployment or check-in). Falls back to session.assignedCenter when omitted.
   */
  currentCentre?: { name: string; code?: string } | null
}

export function ProfileModal({
  isOpen,
  onClose,
  session,
  onDutyStatus,
  onSave,
  onLogout,
  currentCentre,
}: ProfileModalProps) {
  const [mounted, setMounted] = useState(false)
  const [showPin, setShowPin] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [staffId, setStaffId] = useState('')
  const [pin, setPin] = useState('')
  const [bio, setBio] = useState('')
  const [photo, setPhoto] = useState<string>('')
  const [isSaved, setIsSaved] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const dialogRef = useDialogFocus(isOpen && mounted && Boolean(session), () => { if (!isSaving) onClose() })
  const [honorific, setHonorific] = useState('')

  useEffect(() => {
    setMounted(true)
  }, [])

  // Initialize form state when session changes or modal opens
  useEffect(() => {
    if (session) {
      const parts = (session.name || '').trim().split(/\s+/)
      const title = /^(Mr|Mrs|Ms|Miss|Dr|Prof|Rev)\.?$/i.test(parts[0] || '') ? parts.shift() || '' : ''
      setHonorific(title)
      setFirstName(parts[0] || '')
      setLastName(parts.slice(1).join(' ') || '')
      setEmail(session.email || '')
      setPhone(session.phone || '')
      setStaffId(session.staffId || '')
      setPin('')
      setShowPin(false)
      setPhoto(session.photo || '')
      setBio(session.bio || '')
      setIsSaved(false)
      setIsSaving(false)
      setSaveError('')
    }
  }, [session, isOpen])

  if (!isOpen || !session || !mounted) return null

  const initials = `${firstName[0] || ''}${lastName[0] || ''}`.toUpperCase() || 'OP'
  const isLeader = Boolean(session.isGroupLeader)
  const roleName = session.role === 'ADMIN' ? 'Headquarters Admin' : 'Field Officer'
  const statusLabel =
    onDutyStatus ||
    (session.status === 'ACTIVE' ? 'Active' : session.status === 'REVOKED' ? 'Blocked' : 'Offline')

  // Today's centre, straight from the database — never edited inside this modal.
  const sessionCentreName =
    session.assignedCenter && session.assignedCenter !== 'Unassigned' ? session.assignedCenter : ''
  const centreName = currentCentre?.name || sessionCentreName
  const centreCode = currentCentre?.code || session.assignedCenterCode || ''

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhoto(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const fullName = [honorific, firstName.trim(), lastName.trim()].filter(Boolean).join(' ')
    setIsSaving(true)
    setSaveError('')

    const payload: Partial<SessionData> = {
      name: fullName,
      email,
      phone,
      ...(session.role === 'FIELD_OFFICER' && pin ? { pin } : {}),
      photo,
      bio,
    }

    try {
      if (onSave) {
        const result = await onSave(payload)
        if (result === false) {
          setSaveError('Failed to save changes to database. Please try again.')
          setIsSaving(false)
          return
        }
      }

      // The session lives on the server now — nothing to persist client-side.
      setIsSaved(true)
      setIsSaving(false)
      setTimeout(() => {
        setIsSaved(false)
        onClose()
      }, 900)
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save changes to database.')
      setIsSaving(false)
    }
  }

  const modalContent = (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/85 p-3 sm:p-5 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-heading`}
        tabIndex={-1}
        className="relative w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl border border-[#22263C] bg-[#0E111D] text-slate-100 shadow-xl select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Title Bar matching screenshot */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <h2 id={`${id}-heading`} className="text-xl font-medium tracking-tight text-white font-sans">
            {session.role === 'FIELD_OFFICER' ? 'Officer Profile' : 'My Profile'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            data-initial-focus
            className="flex size-11 items-center justify-center rounded-full bg-[#181D2E] text-slate-400 hover:text-white hover:bg-[#222942] transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable Form Container */}
        <form onSubmit={handleSave} className="px-4 sm:px-6 pb-6 space-y-4">
          {/* Main Card Surface with Decorative Banner + Overlapping Avatar */}
          <div className="rounded-2xl border border-[#22263C] bg-[#121626] overflow-hidden">
            {/* Quiet solid header */}
            <div className="h-24 w-full border-b border-[#22263C] bg-[#121826]" />

            {/* Centered Overlapping Avatar (Uploadable & Replaceable) */}
            <div className="relative flex flex-col items-center -mt-12 sm:-mt-14 pb-4">
              <div className="relative group">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoChange}
                />

                {/* Circular Avatar */}
                <div
                  onClick={() => fileInputRef.current?.click()}
                  title="Click to change profile picture"
                  className="size-24 sm:size-28 rounded-full border border-white/10 bg-[#181D2E] flex items-center justify-center overflow-hidden text-2xl font-medium text-slate-300 cursor-pointer relative"
                >
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo} alt={session.name} className="size-full object-cover" />
                  ) : (
                    <span>{initials}</span>
                  )}

                  {/* Hover Overlay */}
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-xs text-white font-medium">
                    <Pencil className="size-4 mb-0.5 text-[#F6D300]" />
                    <span>Upload</span>
                  </div>
                </div>

                {/* Edit Pencil Badge Button */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload profile picture"
                  className="absolute bottom-0 right-1 size-8 rounded-full bg-[#3B57F0] border-2 border-[#121626] text-white hover:bg-[#324BDA] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Pencil className="size-3.5" />
                </button>
              </div>

              {/* Name & Role Tag below avatar */}
              <div className="text-center mt-2.5">
                <div className="flex items-center justify-center gap-1.5 font-medium text-base text-white">
                  <span>
                    {firstName} {lastName}
                  </span>
                  {isLeader && (
                    <span title="Leader" className="text-[#F6D300]">
                      <Star className="size-3.5 fill-[#F6D300]" />
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-center gap-2 mt-0.5 text-xs text-slate-400">
                  <span>{roleName}</span>
                  <span>•</span>
                  <span className="text-emerald-400 font-medium flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-emerald-400" />
                    {statusLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* 2-Column Clean Input Fields Form (Layout from Reference Image) */}
            <div className="p-4 sm:p-6 pt-2 space-y-4 border-t border-[#22263C]/80">
              {/* Row 1: First Name & Last Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${id}-field-0`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                    First Name
                  </label>
                  <input
                    id={`${id}-field-0`} autoComplete="given-name" type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First Name"
                    className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-hidden focus:border-sky-400 transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor={`${id}-field-1`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Last Name
                  </label>
                  <input
                    id={`${id}-field-1`} autoComplete="family-name" type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last Name"
                    className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-hidden focus:border-sky-400 transition-colors"
                  />
                </div>
              </div>

              {/* Row 2: Staff ID & Email Address */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${id}-field-2`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Staff ID
                  </label>
                  <input
                    id={`${id}-field-2`} type="text"
                    value={staffId}
                    readOnly
                    className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17]/60 px-3.5 py-2.5 text-xs text-slate-400 cursor-not-allowed font-sans"
                  />
                </div>
                <div>
                  <label htmlFor={`${id}-field-3`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id={`${id}-field-3`} autoComplete="email" type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@waec.org"
                    className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-hidden focus:border-sky-400 transition-colors font-sans"
                  />
                </div>
              </div>

              {/* Row 3: Phone Number & Login PIN (Assigned Center Removed) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${id}-field-4`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Phone Number
                  </label>
                  <input
                    id={`${id}-field-4`} autoComplete="tel" type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+233 24 000 0000"
                    className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-hidden focus:border-sky-400 transition-colors font-sans"
                  />
                </div>

                {/* Login PIN (Field Officers) or Operational Region (Admins) */}
                {session.role === 'FIELD_OFFICER' ? (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor={`${id}-field-5`} className="block text-xs font-semibold text-slate-300">
                        New login PIN (optional)
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPin(!showPin)}
                        className="text-xs text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {showPin ? (
                          <EyeOff className="size-3 text-sky-400" />
                        ) : (
                          <Eye className="size-3" />
                        )}
                        <span className={showPin ? 'text-sky-400 font-medium' : ''}>
                          {showPin ? 'Hide' : 'Show'}
                        </span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id={`${id}-field-5`} autoComplete="new-password" type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={4}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="••••"
                        className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17] pl-3.5 pr-10 py-2.5 text-sm font-sans font-medium text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-[#3B57F0] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin(!showPin)}
                        aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                        title={showPin ? 'Hide PIN' : 'Show PIN'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                      >
                        {showPin ? (
                          <EyeOff className="size-4 text-sky-400" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label htmlFor={`${id}-field-6`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Command Region
                    </label>
                    <input
                      id={`${id}-field-6`} type="text"
                      value={session.region || 'Ashanti Region'}
                      readOnly
                      className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17]/60 px-3.5 py-2.5 text-xs text-slate-300 cursor-not-allowed font-sans"
                    />
                  </div>
                )}
              </div>

              {/* Row 4: Account Status */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Account Status
                </label>
                {session.status === 'REVOKED' ? (
                  <div className="flex items-center h-10 px-3.5 rounded-xl border border-rose-500/30 bg-rose-950/30 text-xs font-medium text-rose-400 gap-2">
                    <span className="size-2 rounded-full bg-rose-400" />
                    <span>Access blocked</span>
                  </div>
                ) : (
                  <div className="flex items-center h-10 px-3.5 rounded-xl border border-[#22263C] bg-[#0A0D17]/60 text-xs font-medium text-emerald-400 gap-2">
                    <span className="size-2 rounded-full bg-emerald-400" />
                    <span>Active</span>
                  </div>
                )}
              </div>

              {/* Today's centre — read-only, resolved by HQ's daily school plan */}
              {session.role === 'FIELD_OFFICER' && (
                <div className="rounded-2xl border border-[#22263C] bg-[#0E1220] p-3.5 space-y-2">
                  <span className="text-xs font-medium text-slate-300 flex items-center gap-2">
                    <Building2 className="size-4" />
                    <span>Centre for today</span>
                  </span>
                  <div className="rounded-xl border border-[#22263C] bg-[#0A0D17] px-3 py-3 text-xs text-white">
                    {centreName ? (
                      <>
                        <span className="font-medium">{centreName}</span>
                        {centreCode ? <span className="text-slate-400"> ({centreCode})</span> : null}
                      </>
                    ) : (
                      <span className="text-slate-400">No centre assigned for today yet</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Your selected or assigned school appears here. Confirm your school in My Group after your leader’s instructions.
                  </p>
                </div>
              )}

              {/* Row 5: Notes / Bio (0/200 characters) */}
              <div>
                <label htmlFor={`${id}-field-7`} className="block text-xs font-semibold text-slate-300 mb-1.5">
                  About / Notes
                </label>
                <textarea
                  id={`${id}-field-7`} rows={3}
                  maxLength={200}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Add brief notes about your role or station..."
                  className="w-full rounded-xl border border-[#22263C] bg-[#0A0D17] p-3 text-xs text-white placeholder:text-slate-500 focus:outline-hidden focus:border-sky-400 transition-colors resize-none"
                />
                <div className="text-right text-xs text-slate-500 mt-1 font-sans">
                  {bio.length}/200 characters
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Action Buttons: Cancel & Save Changes */}
          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-3">
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-400 hover:text-red-300 transition-colors cursor-pointer"
                >
                  <LogOut className="size-3.5" />
                  <span>Log Out</span>
                </button>
              )}

              {saveError ? (
                <div className="text-xs text-rose-400 font-medium">{saveError}</div>
              ) : isSaved ? (
                <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                  <CheckCircle2 className="size-4" />
                  <span>Changes saved!</span>
                </div>
              ) : (
                <span className="hidden sm:inline text-xs text-slate-500">
                  WAEC Official Operations Account
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl border border-[#22263C] bg-[#121626] hover:bg-[#181D2E] disabled:opacity-50 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-[#1E2B7B] hover:bg-[#28389E] active:bg-[#152062] disabled:opacity-60 border border-white/10 text-xs font-medium text-white shadow-lg shadow-blue-950/40 transition-colors cursor-pointer"
              >
                {isSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )

  return createPortal(modalContent, document.body)
}
