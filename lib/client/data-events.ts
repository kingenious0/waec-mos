/**
 * Tiny browser-only event bus for "the database changed".
 *
 * The admin console has several independent data owners (dashboard polling,
 * field groups, timetable deployments). A completed school assignment must
 * refresh all of them without coupling the components together.
 */
export const DATA_CHANGED_EVENT = 'waec:data-changed'

export function announceDataChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(DATA_CHANGED_EVENT))
}

export function subscribeToDataChanges(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(DATA_CHANGED_EVENT, listener)
  return () => window.removeEventListener(DATA_CHANGED_EVENT, listener)
}
