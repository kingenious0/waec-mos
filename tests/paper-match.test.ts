import { describe, it, expect } from 'vitest'
import { matchPaperAt, papersAllowedOn, parseClockMinutes } from '@/lib/field/paper-match'

const PAPERS = [
  { paperName: 'Core Mathematics', startTime: '08:30', endTime: '11:30', sessionSlot: 'MORNING' },
  { paperName: 'Integrated Science', startTime: '13:00', endTime: '15:00', sessionSlot: 'AFTERNOON' },
  { paperName: 'Orals (arranged)', startTime: null, endTime: null, sessionSlot: 'MORNING' },
]

describe('paper matching', () => {
  it('parses clock times defensively', () => {
    expect(parseClockMinutes('08:30')).toBe(510)
    expect(parseClockMinutes('9.00 a.m.')).toBeNull()
    expect(parseClockMinutes(null)).toBeNull()
    expect(parseClockMinutes('25:99')).toBeNull()
  })

  it('matches the paper in session at that minute', () => {
    expect(matchPaperAt(PAPERS, { cycleType: 'WASSCE', utcDay: 2, nowMinutes: 600 })?.paperName).toBe(
      'Core Mathematics',
    )
    expect(matchPaperAt(PAPERS, { cycleType: 'WASSCE', utcDay: 2, nowMinutes: 780 })?.paperName).toBe(
      'Integrated Science',
    )
    expect(matchPaperAt(PAPERS, { cycleType: 'WASSCE', utcDay: 2, nowMinutes: 720 })).toBeNull()
  })

  it('honours the series weekend toggle for any cycle type', () => {
    expect(papersAllowedOn('WASSCE', 6, true)).toBe(true)
    expect(
      matchPaperAt(PAPERS, {
        cycleType: 'WASSCE',
        includeWeekends: true,
        utcDay: 6,
        nowMinutes: 600,
      })?.paperName,
    ).toBe('Core Mathematics')
  })

  it('never matches weekend papers except in NOVDEC', () => {
    expect(papersAllowedOn('WASSCE', 6)).toBe(false)
    expect(papersAllowedOn('BECE', 0)).toBe(false)
    expect(papersAllowedOn('NOVDEC', 6)).toBe(true)
    expect(papersAllowedOn('WASSCE', 3)).toBe(true)
    expect(
      matchPaperAt(PAPERS, { cycleType: 'WASSCE', utcDay: 6, nowMinutes: 600 }),
    ).toBeNull()
    expect(
      matchPaperAt(PAPERS, { cycleType: 'NOVDEC', utcDay: 6, nowMinutes: 600 })?.paperName,
    ).toBe('Core Mathematics')
  })
})
