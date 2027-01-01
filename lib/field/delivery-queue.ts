/** Durable, account-scoped client queue helpers. No production requests here. */
export type QueuePayload = Record<string, unknown>
export type QueueOutcome = 'delivered' | 'retry' | 'rejected'
type QueueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readDeliveryQueue(storage: QueueStorage, key: string): QueuePayload[] {
  const raw = storage.getItem(key)
  if (!raw) return []
  const queue: unknown = JSON.parse(raw)
  if (!Array.isArray(queue) || queue.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) {
    throw new Error('Unreadable offline queue')
  }
  return queue as QueuePayload[]
}

export function appendDeliveryQueue(storage: QueueStorage, key: string, payload: QueuePayload) {
  const next = [...readDeliveryQueue(storage, key), payload]
  storage.setItem(key, JSON.stringify(next))
  return next
}

/** Remove only entries explicitly settled in this run, preserving entries for
 * other officers and items added while a request was in flight. */
export async function flushDeliveryQueue(
  storage: QueueStorage,
  key: string,
  belongsToOfficer: (payload: QueuePayload) => boolean,
  send: (payload: QueuePayload) => Promise<QueueOutcome>,
) {
  const settled = new Map<string, number>()
  let delivered = 0
  let rejected = 0
  for (const payload of readDeliveryQueue(storage, key).filter(belongsToOfficer)) {
    let outcome: QueueOutcome = 'retry'
    try { outcome = await send(payload) } catch { /* retain on connectivity errors */ }
    if (outcome === 'retry') continue
    if (outcome === 'delivered') delivered += 1
    else rejected += 1
    const serialized = JSON.stringify(payload)
    settled.set(serialized, (settled.get(serialized) ?? 0) + 1)
  }
  const remaining = readDeliveryQueue(storage, key).filter((payload) => {
    const serialized = JSON.stringify(payload)
    const count = settled.get(serialized) ?? 0
    if (!count) return true
    settled.set(serialized, count - 1)
    return false
  })
  if (delivered + rejected > 0) {
    if (remaining.length) storage.setItem(key, JSON.stringify(remaining))
    else storage.removeItem(key)
  }
  return { delivered, rejected, pending: remaining.filter(belongsToOfficer).length }
}
