// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { VisitCheckInSheet } from '@/components/field/VisitCheckInSheet'
import config from '../next.config.mjs'

const centre = {id:'c1',name:'Example School',code:'001',region:'Ashanti',lat:6,lng:-1,radius:150}
const gps = {lat:6, lng:-1, accuracyM:10, inside:true, distanceM:5}
const close = vi.fn()
const submit = vi.fn()
function fixture(open=true) { return <VisitCheckInSheet open={open} centers={[centre]} initialCenterId="c1" defaultRegion="Ashanti" gps={gps} onClose={close} onSubmit={submit}/> }

afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:undefined});submit.mockClear()})

describe('field camera permission',()=>{
  it('permits camera only on the field document and denies microphone everywhere', async()=>{
    const rules = await config.headers()
    const policy = (source:string)=>rules.find((r: {source:string})=>r.source===source)?.headers.find((h:{key:string})=>h.key==='Permissions-Policy')?.value
    expect(policy('/(.*)')).toBe('camera=(), microphone=(), geolocation=(self)')
    expect(policy('/field/:path*')).toBe('camera=(self), microphone=(), geolocation=(self)')
    expect(rules[rules.length-1].source).toBe('/field/:path*')
  })
  it('requires a live photo for normal check-in and explicitly labels missing GPS as review', async()=>{
    const stop=vi.fn(), stream={getTracks:()=>[{stop}]} as unknown as MediaStream
    const getUserMedia=vi.fn(async()=>stream)
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia}})
    vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue()
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn()} as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/jpeg;base64,mocked')
    const view=render(fixture())
    const button=screen.getByRole('button',{name:'Submit check-in'}) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(view.container.querySelector('input[type="file"]')).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Take a live photo'}))
    await screen.findByRole('button',{name:'Capture photo'})
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({audio:false}))
    const video=view.container.querySelector('video')!
    Object.defineProperty(video,'videoWidth',{value:1280})
    Object.defineProperty(video,'videoHeight',{value:960})
    fireEvent.click(screen.getByRole('button',{name:'Capture photo'}))
    expect(await screen.findByAltText('Captured school photo')).toBeTruthy()
    expect(stop).toHaveBeenCalled()
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    expect(submit).toHaveBeenCalledExactlyOnceWith('c1','data:image/jpeg;base64,mocked')
    view.rerender(<VisitCheckInSheet open centers={[centre]} initialCenterId="c1" defaultRegion="Ashanti" gps={null} onClose={close} onSubmit={submit}/>)
    expect(screen.getByRole('button',{name:'Submit for command review'})).toBeTruthy()
    expect(screen.getByText(/GPS unavailable/)).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Submit check-in'})).toBeNull()
  })
  it('recomputes distance and requires a fresh capture when the selected school changes', async () => {
    const stop=vi.fn()
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({getTracks:()=>[{stop}]})}})
    vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue()
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn()} as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/jpeg;base64,mocked')
    const other = {...centre,id:'c2',name:'Different School',code:'002',lat:6.01}
    const view=render(<VisitCheckInSheet open centers={[centre,other]} initialCenterId="c1" defaultRegion="Ashanti" gps={gps} onClose={close} onSubmit={submit}/>)
    fireEvent.click(screen.getByRole('button',{name:'Take a live photo'}))
    await screen.findByRole('button',{name:'Capture photo'})
    const video=view.container.querySelector('video')!
    Object.defineProperty(video,'videoWidth',{value:1280})
    Object.defineProperty(video,'videoHeight',{value:960})
    fireEvent.click(screen.getByRole('button',{name:'Capture photo'}))
    expect(await screen.findByAltText('Captured school photo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Change'}))
    fireEvent.click(screen.getByRole('button',{name:/Different School/}))
    expect(screen.queryByAltText('Captured school photo')).toBeNull()
    expect(screen.getByText(/Review: outside boundary/)).toBeTruthy()
    expect((screen.getByRole('button',{name:'Submit for command review'}) as HTMLButtonElement).disabled).toBe(true)
    expect(submit).not.toHaveBeenCalled()
  })
  it('releases any camera stream that arrives after the sheet closes',async()=>{
    const stop=vi.fn(); let resolve!: (s: MediaStream)=>void
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>new Promise<MediaStream>(r=>{resolve=r})}})
    const view=render(fixture())
    fireEvent.click(screen.getByRole('button',{name:'Take a live photo'}))
    view.rerender(fixture(false))
    await act(async()=>resolve({getTracks:()=>[{stop}]} as unknown as MediaStream))
    expect(stop).toHaveBeenCalledExactlyOnceWith()
    expect(submit).not.toHaveBeenCalled()
  })
  it('keeps check-in blocked and shows a useful error when camera permission fails',async()=>{
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{throw Error('permission denied')}}})
    render(fixture())
    fireEvent.click(screen.getByRole('button',{name:'Take a live photo'}))
    await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('Allow camera access'))
    expect((screen.getByRole('button',{name:'Submit check-in'}) as HTMLButtonElement).disabled).toBe(true)
  })
})
