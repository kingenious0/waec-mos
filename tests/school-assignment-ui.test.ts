import { describe, expect, it } from 'vitest'
import {
  canSaveRow,
  formatSchoolDate,
  hasUnsavedChanges,
  initialAssignmentPanelState,
  isRowDirty,
  panelAfterSave,
  panelCloseDecision,
  tomorrowGmt,
  undoSchoolChange,
  assignmentPanelReducer as reduce,
} from '@/lib/field/school-assignment-ui'

const opened = () =>
  reduce(initialAssignmentPanelState, {
    type: 'open',
    groupId: 'g1',
    openerKey: 'assign-g1',
    rows: [
      { key: 'g1:o1', savedId: 'c1' },
      { key: 'g1:o2', savedId: null },
    ],
  })

describe('school assignment row states', () => {
  it('starts saved rows read-only and unassigned rows idle', () => {
    const state = opened()
    expect(state.rows['g1:o1'].state).toBe('saved')
    expect(state.rows['g1:o2'].state).toBe('idle')
    expect(isRowDirty(state.rows['g1:o2'])).toBe(false)
    expect(canSaveRow(state.rows['g1:o2'])).toBe(false)
  })

  it('marks a real change dirty and disables Save until then', () => {
    let state = opened()
    state = reduce(state, { type: 'change', key: 'g1:o2', centerId: 'c2' })
    expect(state.rows['g1:o2'].state).toBe('dirty')
    expect(canSaveRow(state.rows['g1:o2'])).toBe(true)
    expect(hasUnsavedChanges(state)).toBe(true)
    expect(panelCloseDecision(state)).toBe('confirm')
  })

  it('choosing the saved school again is not dirty', () => {
    let state = opened()
    state = reduce(state, { type: 'change', key: 'g1:o1', centerId: 'c1' })
    expect(state.rows['g1:o1'].state).toBe('idle')
    expect(canSaveRow(state.rows['g1:o1'])).toBe(false)
  })

  it('blocks a second save while the first is still saving', () => {
    let state = opened()
    state = reduce(state, { type: 'change', key: 'g1:o2', centerId: 'c2' })
    state = reduce(state, { type: 'save-start', key: 'g1:o2' })
    expect(state.rows['g1:o2'].state).toBe('saving')
    expect(canSaveRow(state.rows['g1:o2'])).toBe(false)
    expect(reduce(state, { type: 'save-start', key: 'g1:o2' })).toBe(state)
  })

  it('keeps the edited school after a failed save', () => {
    let state = opened()
    state = reduce(state, { type: 'change', key: 'g1:o2', centerId: 'c2' })
    state = reduce(state, { type: 'save-start', key: 'g1:o2' })
    state = reduce(state, {
      type: 'save-fail',
      key: 'g1:o2',
      message: 'Couldn’t save. Check your connection.',
    })
    expect(state.rows['g1:o2'].state).toBe('error')
    expect(state.rows['g1:o2'].chosenId).toBe('c2')
    expect(state.rows['g1:o2'].error).toContain('Check your connection')
  })

  it('shows the saved school read-only after success', () => {
    let state = opened()
    state = reduce(state, { type: 'change', key: 'g1:o2', centerId: 'c2' })
    state = reduce(state, { type: 'save-start', key: 'g1:o2' })
    state = reduce(state, { type: 'save-ok', key: 'g1:o2', savedId: 'c2' })
    expect(state.rows['g1:o2'].state).toBe('saved')
    expect(state.rows['g1:o2'].chosenId).toBe('c2')
    expect(hasUnsavedChanges(state)).toBe(false)
  })

  it('never overwrites an unsaved edit during a background refresh', () => {
    let state = opened()
    state = reduce(state, { type: 'change', key: 'g1:o2', centerId: 'c2' })
    state = reduce(state, {
      type: 'sync',
      rows: [
        { key: 'g1:o1', savedId: 'c3' },
        { key: 'g1:o2', savedId: 'c4' },
      ],
    })
    expect(state.rows['g1:o1'].savedId).toBe('c3')
    expect(state.rows['g1:o2'].chosenId).toBe('c2')
    expect(state.rows['g1:o2'].state).toBe('dirty')
  })
})

describe('panel close and focus decisions', () => {
  it('closes when every officer has a school', () => {
    expect(panelAfterSave('g1', ['o1', 'o2'], ['o1', 'o2'])).toEqual({
      closePanel: true,
      focusKey: null,
    })
  })

  it('stays open and points focus at the next officer without a school', () => {
    expect(panelAfterSave('g1', ['o1', 'o2', 'o3'], ['o1'])).toEqual({
      closePanel: false,
      focusKey: 'g1:o2',
    })
  })
})

describe('undo and Ghana day labels', () => {
  it('puts back the previous school or removes a first school', () => {
    expect(undoSchoolChange('c1')).toEqual({ kind: 'set', centerId: 'c1' })
    expect(undoSchoolChange(null)).toEqual({ kind: 'remove' })
  })

  it('labels today, tomorrow and later dates plainly', () => {
    expect(tomorrowGmt('2026-11-30')).toBe('2026-12-01')
    expect(formatSchoolDate('2026-11-29', '2026-11-29')).toBe('Today, 29 Nov')
    expect(formatSchoolDate('2026-11-30', '2026-11-29')).toBe('Tomorrow, 30 Nov')
    expect(formatSchoolDate('2026-12-01', '2026-11-29')).toBe('Tue, 1 Dec')
  })
})
