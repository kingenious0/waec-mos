/**
 * Presentation-only aliases for confirmed district spelling variants.
 * Ghana Local Government Service: https://lgs.gov.gh/ashanti/
 * Keep stored district IDs and centre assignments intact. Do not fuzzy-match
 * unrelated district names or use these groups in the create/edit forms.
 */
const DISTRICT_ALIASES = new Map<string, string>([
  ['sekuyere east', 'Sekyere East'],
  ['sekyere east', 'Sekyere East'],
  ['sekyere kumawiu', 'Sekyere Kumawu'],
  ['sekyere kumawy', 'Sekyere Kumawu'],
  ['sekyere kumawu', 'Sekyere Kumawu'],
])

export function formatDistrictName(raw?: string | null): string {
  const name = (raw || '').trim().replace(/\s+/g, ' ')
  return DISTRICT_ALIASES.get(name.toLowerCase()) ?? name
}

interface DistrictRow {
  id: string
  name: string
  regionId: string
}

export interface DistrictFilterOption {
  id: string
  name: string
  districtIds: string[]
}

/** Collapse duplicate display names within a known region; retain every underlying ID. */
export function groupDistrictFilterOptions(rows: readonly DistrictRow[]): DistrictFilterOption[] {
  const groups = new Map<string, DistrictFilterOption>()

  // Sort by ID for a stable select value across different API row orderings.
  for (const row of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    const name = formatDistrictName(row.name) || row.id
    const key = row.regionId
      ? JSON.stringify([row.regionId, name.toLowerCase()])
      : JSON.stringify(['unknown-region', row.id])
    const existing = groups.get(key)
    if (existing) {
      if (!existing.districtIds.includes(row.id)) existing.districtIds.push(row.id)
    } else {
      groups.set(key, { id: row.id, name, districtIds: [row.id] })
    }
  }

  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export function matchesDistrictFilter(
  districtId: string | undefined,
  selectedId: string,
  options: readonly DistrictFilterOption[],
): boolean {
  if (selectedId === 'ALL') return true
  if (!districtId) return false
  const group = options.find((option) => option.id === selectedId)
  return group ? group.districtIds.includes(districtId) : districtId === selectedId
}
