import { describe, expect, it, vi } from 'vitest'
import { deliverSos, hasSosReceipt } from '@/lib/field/sos'
import { classifyArrivalDelivery } from '@/lib/field/event-time'
import { appendDeliveryQueue, flushDeliveryQueue, readDeliveryQueue } from '@/lib/field/delivery-queue'

const reply = (ok: boolean, body: unknown) => ({ ok, json: async () => body })
const receipt = () => reply(true, { success: true, incident: { id: 'mock-incident' } })
function fakeStorage() {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) }, removeItem: (key: string) => { data.delete(key) } }
}

describe('SOS delivery receipts', () => {
  it('accepts only a successful response containing the recorded incident', async () => {
    expect(await hasSosReceipt(receipt())).toBe(true)
    expect(await hasSosReceipt(reply(false, { success: true, incident: { id: 'x' } }))).toBe(false)
    expect(await hasSosReceipt(reply(true, { success: true }))).toBe(false)
    expect(await hasSosReceipt(reply(true, { error: 'failed' }))).toBe(false)
    expect(await hasSosReceipt({ ok: true, json: async () => { throw Error('bad JSON') } })).toBe(false)
  })
  it('never claims a rejected or unconfirmed response was sent', async () => {
    const save = vi.fn()
    expect(await deliverSos({ offline: false, save, send: async () => reply(false, {}) })).toBe('failed')
    expect(await deliverSos({ offline: false, save, send: async () => { throw Error('connection lost') } })).toBe('failed')
    expect(await deliverSos({ offline: false, save, send: async () => receipt() })).toBe('sent')
    expect(save).not.toHaveBeenCalled()
  })
  it('only acknowledges a queued SOS if storage succeeds', async () => {
    const send = vi.fn(receipt)
    expect(await deliverSos({ offline: true, save: vi.fn(), send: async () => send() })).toBe('queued')
    expect(await deliverSos({ offline: true, save: () => { throw Error('quota') }, send: async () => send() })).toBe('failed')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('offline arrival delivery', () => {
  it('separates recorded, retriable and permanently rejected HTTP status codes', () => {
    for (const status of [200, 201, 204]) expect(classifyArrivalDelivery(status)).toBe('delivered')
    for (const status of [401, 408, 429, 500, 503]) expect(classifyArrivalDelivery(status)).toBe('retry')
    for (const status of [400, 403, 404, 422]) expect(classifyArrivalDelivery(status)).toBe('rejected')
  })
  it('does not count rejected arrivals as delivered or erase another officer’s records', async () => {
    const storage = fakeStorage(), key = 'arrivals'
    for (const [id, owner] of [['yes','a'],['bad','a'],['retry','a'],['other','b'],['legacy', undefined]]) {
      appendDeliveryQueue(storage, key, { id, owner })
    }
    const result = await flushDeliveryQueue(storage, key, p => p.owner === 'a', async p => p.id === 'yes' ? 'delivered' : p.id === 'bad' ? 'rejected' : 'retry')
    expect(result).toEqual({ delivered: 1, rejected: 1, pending: 1 })
    expect(readDeliveryQueue(storage, key).map(p => p.id)).toEqual(['retry', 'other', 'legacy'])
  })
  it('preserves newly queued events across a reconnect and retains network failures', async () => {
    const storage = fakeStorage(), key = 'sos'
    appendDeliveryQueue(storage, key, { id: 'first' })
    appendDeliveryQueue(storage, key, { id: 'failed' })
    const result = await flushDeliveryQueue(storage, key, () => true, async p => {
      if (p.id === 'failed') throw Error('network')
      appendDeliveryQueue(storage, key, { id: 'new' })
      return 'delivered'
    })
    expect(result).toEqual({ delivered: 1, rejected: 0, pending: 2 })
    expect(readDeliveryQueue(storage, key).map(p => p.id)).toEqual(['failed', 'new'])
  })
  it('does not discard an unreadable existing queue', () => {
    const storage = fakeStorage(), key = 'sos'
    storage.setItem(key, '{bad')
    expect(() => appendDeliveryQueue(storage, key, { id: 'new' })).toThrow()
    expect(storage.getItem(key)).toBe('{bad')
  })
})
