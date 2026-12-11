/**
 * Region-name normalisation — one place that decides how a region is labelled.
 *
 * Region names arrive in several shapes across the app and stored data:
 *   "Ashanti"                    (imported centre rows)
 *   "Ashanti Region"             (regions table / session)
 *   "Ashanti Region Regional Hub" (legacy map pill template)
 * All of them mean the same region and must display as "Ashanti Region" —
 * never "Ashanti Region Region" and never with a "Regional Hub" suffix.
 */

/** Strip suffixes like "Region", "Regional Hub", "Regional Zone" until stable. */
export function regionBaseName(raw?: string | null): string {
  let name = (raw || '').trim().replace(/\s+/g, ' ')
  // Repeatedly peel a trailing label so "Ashanti Region Regional Hub" fully unwraps.
  for (;;) {
    const stripped = name.replace(/\s+(regional\s+(hub|zone)|region|hub|zone)$/i, '').trim()
    if (stripped === name) break
    name = stripped
  }
  return name
}

/** Clean display label: "Ashanti" -> "Ashanti Region", never doubled. */
export function formatRegionLabel(raw?: string | null): string {
  const base = regionBaseName(raw)
  return base ? `${base} Region` : ''
}

/** Case-insensitive match key so "Ashanti" and "Ashanti Region" compare equal. */
export function regionKey(raw?: string | null): string {
  return regionBaseName(raw).toLowerCase()
}

/** True when two region strings refer to the same region. */
export function sameRegion(a?: string | null, b?: string | null): boolean {
  const ka = regionKey(a)
  const kb = regionKey(b)
  return ka !== '' && ka === kb
}
