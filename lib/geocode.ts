export interface GeocodeHit {
  lat: number
  lng: number
  display: string
  name?: string
  address?: Record<string, string>
}

export interface GeocodeResult {
  hit: GeocodeHit | null
  queryUsed: string
  fallback: 'none' | 'district'
  warning?: string
}

const ABBREV: Array<[RegExp, string]> = [
  [/\bSnr\.?\b/gi, 'Senior'],
  [/\bCath\.?\b/gi, 'Catholic'],
  [/\bComm\.?\b/gi, 'Community'],
  [/\bTech\.?\b/gi, 'Technical'],
  [/\bMem\.?\b/gi, 'Memorial'],
  [/\bPresby\.?\b/gi, 'Presbyterian'],
  [/\bMeth\.?\b/gi, 'Methodist'],
  [/\bSch\.?\b/gi, 'School'],
  [/\bInst\.?\b/gi, 'Institute'],
]

export function normalizeSchoolQuery(name: string): string {
  let q = String(name || '').trim()
  // Add spaces after periods if missing: "Cath.Senior" -> "Cath. Senior"
  q = q.replace(/\.(?=[A-Za-z])/g, '. ')
  for (const [pattern, replacement] of ABBREV) {
    q = q.replace(pattern, replacement)
  }
  q = q.replace(/\s+/g, ' ').trim()
  // Append "Senior High School" if "Senior High" is at the end without "School"
  if (/Senior High$/i.test(q) && !/Senior High School$/i.test(q)) {
    q = `${q} School`
  }
  return q
}

export function buildGeocodeQueries(name: string, district: string, region: string): string[] {
  const normalizedName = normalizeSchoolQuery(name)
  const d = String(district || '').trim()
  const r = String(region || '').trim().replace(/\s+Region$/i, '').trim()
  const rLabel = r ? `${r} Region` : ''
  const queries: string[] = []
  if (normalizedName) {
    const q1 = [normalizedName, d, rLabel, 'Ghana'].filter(Boolean).join(', ')
    const q2 = [normalizedName, 'Ghana'].filter(Boolean).join(', ')
    if (q1) queries.push(q1)
    if (q2 && q2 !== q1) queries.push(q2)
  }
  const q3 = [d, rLabel, 'Ghana'].filter(Boolean).join(', ')
  if (q3) queries.push(q3)
  return queries
}

export async function geocodeWithFallback(
  fetcher: (query: string) => Promise<GeocodeHit[]>,
  name: string,
  district: string,
  region: string,
): Promise<GeocodeResult> {
  const normalizedName = normalizeSchoolQuery(name)
  const d = String(district || '').trim()
  const r = String(region || '').trim().replace(/\s+Region$/i, '').trim()
  const rLabel = r ? `${r} Region` : ''

  const q1 = [normalizedName, d, rLabel, 'Ghana'].filter(Boolean).join(', ')
  const q2 = [normalizedName, 'Ghana'].filter(Boolean).join(', ')
  const q3 = [d, rLabel, 'Ghana'].filter(Boolean).join(', ')

  if (q1) {
    const hits = await fetcher(q1)
    if (hits[0]) return { hit: hits[0], queryUsed: q1, fallback: 'none' }
  }
  if (q2 && q2 !== q1) {
    const hits = await fetcher(q2)
    if (hits[0]) return { hit: hits[0], queryUsed: q2, fallback: 'none' }
  }
  if (q3) {
    const hits = await fetcher(q3)
    if (hits[0]) {
      const place = d || rLabel || 'district'
      return {
        hit: hits[0],
        queryUsed: q3,
        fallback: 'district',
        warning: `School pin not found — centered on ${place}. Drag pin to exact location.`,
      }
    }
  }

  return { hit: null, queryUsed: q1 || q2 || q3 || '', fallback: 'none' }
}
