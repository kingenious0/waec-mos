// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import FieldPage from '@/app/field/page'
import type { SosDeliveryStatus } from '@/lib/field/sos'

const mocks = vi.hoisted(() => ({
  router: {push: vi.fn(), replace: vi.fn()},
  flag: (name: string) => name === 'sos_alerts',
  session: {userId:'mock-officer', name:'Test Officer', staffId:'TEST', email:'test@example.invalid', role:'FIELD_OFFICER', status:'ACTIVE', assignedCenter:'Unassigned', assignedCenterCode:'',mustChangePassword:false, region:'Ashanti'},
}))
vi.mock('next/navigation', () => ({useRouter: () => mocks.router}))
vi.mock('next/dynamic', () => ({default: () => () => null}))
vi.mock('@/lib/auth/session', () => ({getClientSession:async () => mocks.session, signOutEverywhere:async () => {}}))
vi.mock('@/components/system/FeatureFlagProvider', () => ({useFeatureFlags: () => ({isEnabled:mocks.flag})}))
vi.mock('@/lib/telemetry', () => ({logTelemetry:vi.fn()}))
vi.mock('@/lib/client/data-events', () => ({announceDataChanged:vi.fn(), subscribeToDataChanges: () => () => {}}))
// Gesture is covered by the real SosHoldButton tests; exercise the actual page
// handler and real emergency modal using an isolated, purely in-memory fixture.
vi.mock('@/components/field/SosHoldButton', () => ({SosHoldButton: ({onTriggerSos}:{onTriggerSos:()=>Promise<SosDeliveryStatus>}) => <button onClick={()=>void onTriggerSos()}>Mock emergency hold</button>}))
vi.mock('@/lib/field/native', async (importOriginal) => ({...await importOriginal<typeof import('@/lib/field/native')>(), isNativeFieldApp:()=>false, detectionMode:()=> 'web-foreground'}))

const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json'}})
function setup(mode: 'failed'|'sent', online: boolean) {
  let onlineNow = online
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(()=>onlineNow)
  const incident = vi.fn(() => mode === 'sent' ? json({success:true,incident:{id:'mock-record'}},201) : json({error:'mock failure'},503))
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input)
    if(path === '/api/incidents' && init?.method === 'POST') return incident()
    if(path.startsWith('/api/field/duty')) return json({success:true,venue:null,isSosActive:false,isCheckedIn:false})
    if(path.startsWith('/api/field/team')) return json({members:[]})
    if(path.startsWith('/api/field/inspections')) return json({visits:[]})
    if(path.startsWith('/api/centers')) return json({centers:[]})
    if(path.startsWith('/api/field/photo-request')) return json({requests:[]})
    return json({ok:true})
  }))
  return {incident, reconnect: () => {onlineNow = true; fireEvent(window,new Event('online'))}}
}
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals()})

describe('field page emergency integration (mock network)',()=>{
  it('does not activate the SOS beacon when the backend rejects the request',async()=>{
    const {incident}=setup('failed',true)
    render(<FieldPage/>)
    await waitFor(()=>expect(screen.getAllByText('Choose your school first').length).toBeGreaterThan(0))
    fireEvent.click(screen.getByRole('button',{name:'Mock emergency hold'}))
    expect(await screen.findByRole('heading',{name:'SOS delivery not confirmed'})).toBeTruthy()
    expect(incident).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/SOS recorded by Regional Command — response not confirmed/)).toBeNull()
    expect(screen.queryByText('Help is on the way.')).toBeNull()
  })
  it('persists an offline SOS as pending and only marks it active after a server receipt on reconnect',async()=>{
    const {incident,reconnect}=setup('sent',false)
    render(<FieldPage/>)
    await waitFor(()=>expect(screen.getAllByText('Choose your school first').length).toBeGreaterThan(0))
    fireEvent.click(screen.getByRole('button',{name:'Mock emergency hold'}))
    expect(await screen.findByRole('heading',{name:'SOS not delivered yet'})).toBeTruthy()
    expect(incident).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem('waec_mos_queued_sos') || '[]')).toHaveLength(1)
    await act(async()=>reconnect())
    expect(await screen.findByRole('heading',{name:'SOS recorded.'})).toBeTruthy()
    expect(incident).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('waec_mos_queued_sos')).toBeNull()
  })
})
