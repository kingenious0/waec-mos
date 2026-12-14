/**
 * Timetable paper matching for inspection check-ins.
 *
 * On check-in we match the current GMT date/time against the active cycle's
 * timetable rows and log the exact paper being written at that moment.
 * Weekend rule: regular cycles (BECE/WASSCE) have no weekend papers; only
 * NOVDEC schedules weekend sittings.
 */

export interface TimetablePaperRow {
  paperName: string
  startTime: string | null
  endTime: string | null
  sessionSlot?: string | null
}

export interface MatchedPaper {
  paperName: string
  sessionSlot: string | null
}

export function parseClockMinutes(raw?: string | null): number | null {
  if (!raw) return null
  const m = String(raw).match(/(\d{1,2}):(\d{2})/)
  if (!m) return null
  const h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  if (Number.isNaN(h) || Number.isNaN(min) || h > 23 || min > 59) return null
  return h * 60 + min
}

/**
 * True when papers may be scheduled on this weekday.
 * Weekends are allowed when the series includes weekend sittings or when the
 * cycle is NOVDEC (private candidates historically sit at weekends).
 */
export function papersAllowedOn(
  cycleType: string | null | undefined,
  utcDay: number,
  includeWeekends = false,
): boolean {
  const isWeekend = utcDay === 0 || utcDay === 6
  if (!isWeekend) return true
  return includeWeekends || String(cycleType || '').toUpperCase() === 'NOVDEC'
}

/**
 * Find the paper in session at `nowMinutes` (GMT minutes since midnight).
 * A paper matches when start <= now <= end; rows without fixed times never
 * match. Weekend sittings are ignored unless the cycle allows them.
 */
export function matchPaperAt(
  papers: TimetablePaperRow[],
  opts: {
    cycleType?: string | null
    includeWeekends?: boolean
    utcDay: number
    nowMinutes: number
  },
): MatchedPaper | null {
  if (!papersAllowedOn(opts.cycleType, opts.utcDay, opts.includeWeekends)) return null
  for (const paper of papers) {
    const start = parseClockMinutes(paper.startTime)
    const end = parseClockMinutes(paper.endTime)
    if (start === null || end === null) continue
    if (opts.nowMinutes >= start && opts.nowMinutes <= end) {
      return { paperName: paper.paperName, sessionSlot: paper.sessionSlot || null }
    }
  }
  return null
}
