/**
 * Pure state rules for the admin school-assignment panel.
 *
 * These functions contain no React and no data access. They are shared by the
 * panel component and its tests so the five row states, the undo decision, the
 * dirty-close guard and the day labels behave identically everywhere.
 */

export type SchoolRowState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

export interface SchoolRowDraft {
  /** The school currently chosen in the select. */
  chosenId: string
  /** The school the database holds for this officer on this day. */
  savedId: string | null
  state: SchoolRowState
  /** Plain-language failure message, shown inline, never as a green toast. */
  error?: string
}

export interface AssignmentPanelState {
  /** Group whose panel is open; null means no panel is open. */
  groupId: string | null
  /** Key of the control that opened the panel, so focus can return there. */
  openerKey: string | null
  rows: Record<string, SchoolRowDraft>
}

export type AssignmentPanelAction =
  | {
      type: 'open'
      groupId: string
      openerKey: string
      rows: Array<{ key: string; savedId: string | null }>
    }
  | { type: 'edit'; key: string }
  | { type: 'change'; key: string; centerId: string }
  | { type: 'save-start'; key: string }
  | { type: 'save-ok'; key: string; savedId: string }
  | { type: 'save-fail'; key: string; message: string }
  | { type: 'sync'; rows: Array<{ key: string; savedId: string | null }> }
  | { type: 'close' }

export const initialAssignmentPanelState: AssignmentPanelState = {
  groupId: null,
  openerKey: null,
  rows: {},
}

/** A row is dirty only when the chosen school really differs from the saved one. */
export function isRowDirty(row: SchoolRowDraft | undefined): boolean {
  if (!row || row.state === 'saving') return false
  return row.chosenId !== '' && row.chosenId !== row.savedId
}

/** One guard used by both the row and the reducer: no double submits. */
export function canSaveRow(row: SchoolRowDraft | undefined): boolean {
  return Boolean(row && row.state !== 'saving' && isRowDirty(row))
}

export function hasUnsavedChanges(state: AssignmentPanelState): boolean {
  return Object.values(state.rows).some((row) => isRowDirty(row))
}

/** 'confirm' means "Leave without saving?" must be asked before closing. */
export function panelCloseDecision(state: AssignmentPanelState): 'close' | 'confirm' {
  return hasUnsavedChanges(state) ? 'confirm' : 'close'
}

export function assignmentPanelReducer(
  state: AssignmentPanelState,
  action: AssignmentPanelAction,
): AssignmentPanelState {
  switch (action.type) {
    case 'open': {
      const rows: Record<string, SchoolRowDraft> = { ...state.rows }
      for (const { key, savedId } of action.rows) {
        rows[key] = {
          chosenId: savedId || '',
          savedId,
          state: savedId ? 'saved' : 'idle',
        }
      }
      return { groupId: action.groupId, openerKey: action.openerKey, rows }
    }
    case 'edit': {
      const row = state.rows[action.key]
      if (!row || row.state === 'saving') return state
      return {
        ...state,
        rows: {
          ...state.rows,
          [action.key]: {
            chosenId: row.savedId || '',
            savedId: row.savedId,
            state: row.savedId ? 'idle' : 'idle',
            error: undefined,
          },
        },
      }
    }
    case 'change': {
      const row = state.rows[action.key]
      if (!row || row.state === 'saving') return state
      const next: SchoolRowDraft = {
        ...row,
        chosenId: action.centerId,
        state: 'idle',
        error: undefined,
      }
      next.state = isRowDirty(next) ? 'dirty' : 'idle'
      return { ...state, rows: { ...state.rows, [action.key]: next } }
    }
    case 'save-start': {
      const row = state.rows[action.key]
      if (!row || !canSaveRow(row)) return state
      return {
        ...state,
        rows: { ...state.rows, [action.key]: { ...row, state: 'saving', error: undefined } },
      }
    }
    case 'save-ok': {
      const row = state.rows[action.key]
      if (!row) return state
      return {
        ...state,
        rows: {
          ...state.rows,
          [action.key]: {
            chosenId: action.savedId,
            savedId: action.savedId,
            state: 'saved',
            error: undefined,
          },
        },
      }
    }
    case 'save-fail': {
      const row = state.rows[action.key]
      if (!row) return state
      // Keep the entered value: the admin must not retype a school after a
      // dropped connection.
      return {
        ...state,
        rows: {
          ...state.rows,
          [action.key]: { ...row, state: 'error', error: action.message },
        },
      }
    }
    case 'sync': {
      const rows = { ...state.rows }
      for (const { key, savedId } of action.rows) {
        const row = rows[key]
        if (!row || row.state === 'saving') continue
        // Never overwrite an edit the admin is still making.
        if (isRowDirty(row) || row.state === 'error') continue
        rows[key] = {
          chosenId: savedId || '',
          savedId,
          state: savedId ? 'saved' : 'idle',
          error: undefined,
        }
      }
      return { ...state, rows }
    }
    case 'close':
      return { ...state, groupId: null, openerKey: null }
  }
}

export interface PanelAfterSave {
  closePanel: boolean
  focusKey: string | null
}

/**
 * After one officer is saved: close the panel when the whole group is covered,
 * otherwise keep it open and point keyboard focus at the next officer who
 * still needs a school.
 */
export function panelAfterSave(
  groupId: string,
  officerIds: string[],
  assignedOfficerIds: string[],
): PanelAfterSave {
  const assigned = new Set(assignedOfficerIds)
  const next = officerIds.find((id) => !assigned.has(id))
  if (!next) return { closePanel: true, focusKey: null }
  return { closePanel: false, focusKey: `${groupId}:${next}` }
}

export type UndoSchoolChange =
  | { kind: 'set'; centerId: string }
  | { kind: 'remove' }

/** Undo puts back the exact school that was there before, or clears it. */
export function undoSchoolChange(previousCenterId: string | null): UndoSchoolChange {
  return previousCenterId ? { kind: 'set', centerId: previousCenterId } : { kind: 'remove' }
}

function addDaysUtc(dateKey: string, days: number): string {
  const parsed = new Date(`${dateKey}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return dateKey
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

export function tomorrowGmt(todayKey: string): string {
  return addDaysUtc(todayKey, 1)
}

/** 'Today, 29 Nov' / 'Tomorrow, 30 Nov' / 'Mon, 1 Dec' — always Ghana GMT. */
export function formatSchoolDate(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) {
    return `Today, ${formatDayMonth(dateKey)}`
  }
  if (dateKey === tomorrowGmt(todayKey)) {
    return `Tomorrow, ${formatDayMonth(dateKey)}`
  }
  const parsed = new Date(`${dateKey}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return dateKey
  const weekday = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(parsed)
  return `${weekday}, ${formatDayMonth(dateKey)}`
}

function formatDayMonth(dateKey: string): string {
  const parsed = new Date(`${dateKey}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return dateKey
  const day = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parsed)
  const month = new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    timeZone: 'UTC',
  }).format(parsed)
  return `${day} ${month}`
}
