/**
 * Normalise drizzle neon-http `db.execute()` results.
 *
 * The neon-http driver returns a NeonHttpQueryResult object shaped
 * `{ rows: [...], rowCount, command, ... }` — NOT a plain array — so reading
 * `result[0]` silently yields undefined. This helper tolerates both shapes.
 */
export function executeRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) {
    const first = result[0] as { rows?: unknown } | undefined
    if (first && Array.isArray(first.rows)) {
      return first.rows as Array<Record<string, unknown>>
    }
    return result as Array<Record<string, unknown>>
  }
  const r = result as { rows?: unknown } | null
  if (r && Array.isArray(r.rows)) {
    return r.rows as Array<Record<string, unknown>>
  }
  return []
}

export function executeNum(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
