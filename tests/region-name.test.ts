import { describe, it, expect } from 'vitest'
import {
  regionBaseName,
  formatRegionLabel,
  regionKey,
  sameRegion,
} from '@/lib/region-name'

describe('region-name normalisation', () => {
  it('strips the redundant "Regional Hub" suffix', () => {
    expect(regionBaseName('Ashanti Region Regional Hub')).toBe('Ashanti')
    expect(formatRegionLabel('Ashanti Region Regional Hub')).toBe('Ashanti Region')
  })

  it('adds "Region" to a bare region name exactly once', () => {
    expect(formatRegionLabel('Ashanti')).toBe('Ashanti Region')
    expect(formatRegionLabel('Greater Accra')).toBe('Greater Accra Region')
  })

  it('never doubles the word "Region"', () => {
    expect(formatRegionLabel('Bono East Region')).toBe('Bono East Region')
    expect(formatRegionLabel('Bono East')).toBe('Bono East Region')
  })

  it('matches stored variants of the same region', () => {
    expect(sameRegion('Ashanti', 'Ashanti Region')).toBe(true)
    expect(sameRegion('ashanti region', 'Ashanti Region Regional Hub')).toBe(true)
    expect(sameRegion('Ashanti', 'Greater Accra Region')).toBe(false)
    expect(sameRegion('', 'Ashanti')).toBe(false)
    expect(regionKey('Central Region')).toBe('central')
  })

  it('handles empty input', () => {
    expect(formatRegionLabel('')).toBe('')
    expect(formatRegionLabel(null)).toBe('')
    expect(regionBaseName(undefined)).toBe('')
  })
})
