// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SosHoldButton } from '@/components/field/SosHoldButton'
import { EmergencySosModal } from '@/components/emergency/EmergencySosModal'
import { SchoolPickerSheet } from '@/components/field/SchoolPickerSheet'
import { CheckInButton } from '@/components/field/CheckInButton'
import { FieldHeader } from '@/components/field/FieldHeader'
import { ProfileModal } from '@/components/profile/ProfileModal'
import type { SessionData } from '@/lib/auth/session'
import type { SosDeliveryStatus } from '@/lib/field/sos'

const session: SessionData = { userId: 'test', staffId: 'TEST-1', email: 'test@example.invalid', name: 'Mr. Test Officer', phone: '0500000000', role: 'FIELD_OFFICER', status: 'ACTIVE', assignedCenter: 'Unassigned', assignedCenterCode: '', mustChangePassword: false, group: 'Group 1' }
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function startHold(button: HTMLElement) {
  let frame: FrameRequestCallback | undefined
  vi.spyOn(performance, 'now').mockReturnValue(0)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1 })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  fireEvent.keyDown(button, { code: 'Space' })
  expect(frame).toBeDefined()
  return () => act(() => frame?.(1000))
}

describe('officer SOS UI', () => {
  it.each(['sent', 'queued', 'failed'] as const)('waits for the actual %s result after a completed hold', async (result) => {
    let resolve!: (status: SosDeliveryStatus) => void
    const onTriggerSos = vi.fn(() => new Promise<SosDeliveryStatus>(r => { resolve = r }))
    render(<SosHoldButton onTriggerSos={onTriggerSos} />)
    const button = screen.getByRole('button', { name: /Emergency SOS/ })
    startHold(button)()
    expect(onTriggerSos).toHaveBeenCalledTimes(1)
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByText(/SOS recorded by Regional Command/)).toBeNull()
    await act(async () => resolve(result))
    const expected = result === 'sent' ? /SOS recorded by Regional Command/ : result === 'queued' ? /not sent yet/ : /delivery not confirmed/i
    expect(screen.getByRole('status').textContent).toMatch(expected)
    expect(button.getAttribute('aria-busy')).toBe('false')
  })
  it('cancels an interrupted hold without dispatching', () => {
    const onTriggerSos = vi.fn(async () => 'sent' as const)
    render(<SosHoldButton onTriggerSos={onTriggerSos} />)
    const button = screen.getByRole('button', { name: /Emergency SOS/ })
    const finish = startHold(button)
    fireEvent.keyUp(button, { code: 'Space' })
    finish()
    expect(onTriggerSos).not.toHaveBeenCalled()
  })
  it('shows a queued alert without claiming command or police received it', () => {
    render(<EmergencySosModal isOpen onClose={() => {}} deliveryStatus="queued" />)
    expect(screen.getByRole('heading', { name: 'SOS not delivered yet' })).toBeTruthy()
    expect(screen.queryByText(/Help is on the way/)).toBeNull()
    expect(screen.queryByText(/stand down/i)).toBeNull()
    expect(screen.getByRole('link', { name: /Call police/ }).getAttribute('href')).toBe('tel:191')
  })
  it('offers direct calling while the server receipt is pending without allowing duplicate dispatch', () => {
    render(<EmergencySosModal isOpen onClose={() => {}} sending />)
    expect(screen.getByRole('heading', { name: 'Sending emergency alert…' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Call police/ })).toBeTruthy()
    expect((screen.getByRole('button', { name: /Hold for one second/ }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('retains a direct call option and retry for a failed SOS', () => {
    render(<EmergencySosModal isOpen onClose={() => {}} deliveryStatus="failed" />)
    expect(screen.getByRole('heading', {name:'SOS delivery not confirmed'})).toBeTruthy()
    expect(screen.getByRole('button',{name:/Hold for one second/})).toBeTruthy()
    expect(screen.getByRole('link',{name:/Call police/})).toBeTruthy()
  })
  it('does not announce emergency service arrival for a confirmed alert', () => {
    render(<EmergencySosModal isOpen initialTriggered onClose={() => {}} />)
    expect(screen.getByRole('heading', {name:'SOS recorded.'})).toBeTruthy()
    expect(screen.queryByText(/Help is on the way|police have your location/)).toBeNull()
    expect(screen.getByText(/not confirmation that anyone has read/)).toBeTruthy()
  })
})

describe('officer workflow clarity', () => {
  it('requires explicit roster confirmation before invoking save and preserves search', async () => {
    const onPick = vi.fn(), user = userEvent.setup()
    render(<SchoolPickerSheet open title="Choose my school" centers={[{id:'1',name:'Example School',code:'123',region:'Ashanti'}]} requireConfirmation onClose={()=>{}} onPick={onPick} />)
    expect((screen.getByRole('button',{name:'Confirm school selection'}) as HTMLButtonElement).disabled).toBe(true)
    await user.type(screen.getByRole('textbox',{name:'Search schools'}),'123')
    await user.click(screen.getByRole('button',{name:/Example School/}))
    expect(onPick).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button',{name:'Confirm school selection'}))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('1')
  })
  it('restores focus after a picker closes via Escape', async () => {
    function Harness(){ const [open,setOpen] = React.useState(false); return <><button onClick={()=>setOpen(true)}>Open picker</button><SchoolPickerSheet open={open} title="Choose my school" centers={[]} onClose={()=>setOpen(false)} onPick={()=>{}}/></> }
    const user = userEvent.setup()
    render(<Harness />)
    const opener = screen.getByRole('button',{name:'Open picker'})
    await user.click(opener)
    expect(document.activeElement).toBe(screen.getByRole('textbox',{name:'Search schools'}))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
  it('explains that an unassigned officer must choose a school and really disables check-in', () => {
    const onCheckIn = vi.fn()
    render(<CheckInButton isInside={false} distanceMeters={null} isCheckedIn={false} hasAssignedCentre={false} onCheckIn={onCheckIn}/>)
    const button = screen.getByRole('button',{name:'Choose your school first'}) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(onCheckIn).not.toHaveBeenCalled()
  })
  it('exposes GPS online/offline status as text including mobile', () => {
    const view = render(<FieldHeader session={session} isGpsActive={false} batteryLevel={null} onOpenProfile={()=>{}} onLogout={()=>{}}/>)
    expect(screen.getAllByText('GPS offline').length).toBe(2)
    expect(view.container.textContent).toContain('Battery --%')
  })
  it('labels profile inputs, keeps PIN blank and preserves titles on save', async () => {
    const user = userEvent.setup(), onSave = vi.fn(async (_updated: Partial<SessionData>) => true)
    render(<ProfileModal isOpen onClose={()=>{}} session={{...session,pin:'1111'}} onSave={onSave}/>)
    expect(screen.getByRole('dialog',{name:'Officer Profile'})).toBeTruthy()
    expect((screen.getByLabelText('First Name') as HTMLInputElement).value).toBe('Test')
    expect((screen.getByLabelText('Last Name') as HTMLInputElement).value).toBe('Officer')
    expect((screen.getByLabelText('New login PIN (optional)') as HTMLInputElement).value).toBe('')
    expect(screen.getByLabelText('Staff ID')).toBeTruthy()
    expect(screen.getByLabelText('Email Address')).toBeTruthy()
    expect(screen.getByLabelText('Phone Number')).toBeTruthy()
    expect(screen.getByLabelText('About / Notes')).toBeTruthy()
    await user.click(screen.getByRole('button',{name:'Save Changes'}))
    await waitFor(()=>expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({name:'Mr. Test Officer'})
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('pin')
  })
})
