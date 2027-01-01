import { describe, expect, it } from 'vitest'
import { formatDistrictName, groupDistrictFilterOptions, matchesDistrictFilter } from '@/lib/district-name'

const rows = [
  { id: 'kumawu-3', name: 'Sekyere Kumawy', regionId: 'ashanti' },
  { id: 'kumawu-1', name: 'Sekyere Kumawu', regionId: 'ashanti' },
  { id: 'kumawu-2', name: 'Sekyere Kumawiu', regionId: 'ashanti' },
  { id: 'east-1', name: 'Sekyere East', regionId: 'ashanti' },
  { id: 'east-2', name: 'Sekuyere East', regionId: 'ashanti' },
  { id: 'south-1', name: 'Sekyere South', regionId: 'ashanti' },
]

describe('centre district filter aliases', () => {
  it('normalises only confirmed spelling variants', () => {
    expect(formatDistrictName('  Sekyere   KUMAWIU ')).toBe('Sekyere Kumawu')
    expect(formatDistrictName('Sekuyere East')).toBe('Sekyere East')
    expect(formatDistrictName('Sekyere South')).toBe('Sekyere South')
    expect(formatDistrictName(undefined)).toBe('')
  })

  it('groups known aliases and preserves every original district ID', () => {
    const options = groupDistrictFilterOptions(rows)
    expect(options.map((o) => o.name)).toEqual(['Sekyere East', 'Sekyere Kumawu', 'Sekyere South'])
    expect(options.find((o) => o.name === 'Sekyere Kumawu')?.districtIds).toEqual([
      'kumawu-1', 'kumawu-2', 'kumawu-3',
    ])
    expect(groupDistrictFilterOptions([...rows].reverse())).toEqual(options)
    expect(rows[0].name).toBe('Sekyere Kumawy')
  })

  it('includes centres assigned to each variant without including another district', () => {
    const options = groupDistrictFilterOptions(rows)
    expect(matchesDistrictFilter('kumawu-1', 'kumawu-1', options)).toBe(true)
    expect(matchesDistrictFilter('kumawu-2', 'kumawu-1', options)).toBe(true)
    expect(matchesDistrictFilter('kumawu-3', 'kumawu-1', options)).toBe(true)
    expect(matchesDistrictFilter('east-2', 'kumawu-1', options)).toBe(false)
    expect(matchesDistrictFilter(undefined, 'ALL', options)).toBe(true)
    expect(matchesDistrictFilter(undefined, 'kumawu-1', options)).toBe(false)
    expect(matchesDistrictFilter('unknown-id', 'unknown-id', options)).toBe(true)
  })

  it('never merges equally named districts from different or unknown regions', () => {
    expect(groupDistrictFilterOptions([
      { id: 'a', name: 'Example', regionId: 'region-a' },
      { id: 'b', name: 'Example', regionId: 'region-b' },
      { id: 'c', name: 'Example', regionId: '' },
      { id: 'd', name: 'Example', regionId: '' },
    ])).toHaveLength(4)
  })
})
