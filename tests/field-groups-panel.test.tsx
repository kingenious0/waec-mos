// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FieldGroupsPanel, type FieldGroupsToast } from '@/components/admin/groups/FieldGroupsPanel'

interface MemberFixture {
  id: string
  name: string
}

const OFFICERS: MemberFixture[] = [
  { id: 'o1', name: 'Elliot Paakow' },
  { id: 'o2', name: 'Ama Serwaa' },
  { id: 'o3', name: 'Nana Boateng' },
]

const CENTRES = [
  { id: 'c1', name: 'Prempeh College', code: '001' },
  { id: 'c2', name: 'Bensemanan SHS', code: '002' },
]

function member(officer: MemberFixture) {
  return {
    id: officer.id,
    name: officer.name,
    phone: '0500000000',
    staffId: `WAEC-${officer.id.toUpperCase()}`,
    groupName: 'Group 1',
    regionId: 'r1',
    regionName: 'Ashanti',
    isGroupLeader: false,
    status: 'ACTIVE',
  }
}

function inputValue(element: HTMLElement) {
  return (element as HTMLSelectElement).value
}

function isDisabled(element: HTMLElement) {
  return (element as HTMLButtonElement).disabled
}

function fakeResponse(data: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => data,
  } as Response
}

interface Scenario {
  members: MemberFixture[]
  assignments: Array<[officerId: string, centerId: string]>
  failPost?: boolean
}

function createFetch(scenario: Scenario) {
  const assignments = new Map(scenario.assignments)
  const counts = { post: 0, delete: 0 }

  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method || 'GET'

    if (url.startsWith('/api/field/groups?') && method === 'GET') {
      const groupAssignments = scenario.members
        .filter((officer) => assignments.has(officer.id))
        .map((officer) => {
          const centerId = assignments.get(officer.id) || ''
          const centre = CENTRES.find((c) => c.id === centerId) || CENTRES[0]
          return {
            id: `a-${officer.id}`,
            groupId: 'g1',
            officerId: officer.id,
            centerId,
            centerName: centre.name,
            centerCode: centre.code,
            source: 'leader',
          }
        })
      return fakeResponse({
        success: true,
        isLiveDb: true,
        date: '2026-11-29',
        groups: [
          {
            id: 'g1',
            name: 'Group 1',
            regionId: 'r1',
            regionName: 'Ashanti',
            leaderOfficerId: null,
            leaderName: null,
            members: scenario.members.map(member),
            assignments: groupAssignments,
          },
        ],
        regions: [{ id: 'r1', name: 'Ashanti', code: 'ASH' }],
        officers: scenario.members.map(member),
        centers: CENTRES.map((centre) => ({ ...centre, regionId: 'r1', regionName: 'Ashanti' })),
      })
    }

    if (url === '/api/field/groups/assignments' && method === 'POST') {
      counts.post += 1
      if (scenario.failPost) return fakeResponse({ error: 'Could not save the school assignment.' }, false)
      const body = JSON.parse(String(init?.body)) as {
        officerId?: string
        centerId: string
      }
      if (body.officerId) assignments.set(body.officerId, body.centerId)
      else scenario.members.forEach((officer) => assignments.set(officer.id, body.centerId))
      return fakeResponse({ success: true })
    }

    if (url.startsWith('/api/field/groups/assignments?') && method === 'DELETE') {
      counts.delete += 1
      const officerId = new URL(url, 'http://localhost').searchParams.get('officerId')
      if (officerId) assignments.delete(officerId)
      return fakeResponse({ success: true })
    }

    return fakeResponse({ error: 'Unexpected request' }, false)
  })

  return { fetchMock, assignments, counts }
}

async function renderPanel(scenario: Scenario) {
  const harness = createFetch(scenario)
  vi.stubGlobal('fetch', harness.fetchMock)
  const toasts: FieldGroupsToast[] = []
  const view = render(<FieldGroupsPanel onToast={(toast) => toasts.push(toast)} />)
  const user = userEvent.setup()
  // Groups are compact summary cards now: open the drawer, then the schools tab.
  const opener = await screen.findByRole(
    'button',
    { name: /Manage Team & Schools/ },
    { timeout: 5000 },
  )
  await user.click(opener)
  await user.click(screen.getByRole('tab', { name: /Daily School Assignment/ }))
  await screen.findByRole(
    'combobox',
    { name: /Choose one school for the whole Group 1/ },
    { timeout: 5000 },
  )
  return { ...view, ...harness, toasts, user }
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: () => {},
  })
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = ((callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(0), 0)) as typeof window.requestAnimationFrame
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Field groups school assignment panel', () => {
  it('disables Save until the chosen school differs from the saved school', async () => {
    const { user } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
      assignments: [['o1', 'c1']],
    })

    const unsavedSave = screen.getByRole('button', {
      name: 'Save school for Ama Serwaa',
    })
    expect(isDisabled(unsavedSave)).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Change school for Elliot Paakow' }))
    const savedSelect = screen.getByRole('combobox', { name: 'School for Elliot Paakow' })
    expect(inputValue(savedSelect)).toBe('c1')
    expect(
      isDisabled(screen.getByRole('button', { name: 'Save school for Elliot Paakow' })),
    ).toBe(true)

    await user.selectOptions(savedSelect, 'c2')
    expect(
      isDisabled(screen.getByRole('button', { name: 'Save school for Elliot Paakow' })),
    ).toBe(false)
  })

  it('sends one request for a double click on Save', async () => {
    const { counts, user } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1], OFFICERS[2]],
      assignments: [['o1', 'c1']],
    })
    const select = screen.getByRole('combobox', { name: 'School for Ama Serwaa' })
    await user.selectOptions(select, 'c2')
    const save = screen.getByRole('button', { name: 'Save school for Ama Serwaa' })

    fireEvent.click(save)
    fireEvent.click(save)
    await waitFor(() => expect(counts.post).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(counts.post).toBe(1)
  })

  it('closes and returns focus to the opener after the last officer is saved', async () => {
    const { user } = await renderPanel({
      members: [OFFICERS[0]],
      assignments: [],
    })
    const opener = screen.getByRole('button', { name: /Manage Team & Schools/ })
    await user.selectOptions(screen.getByRole('combobox', { name: 'School for Elliot Paakow' }), 'c1')
    await user.click(screen.getByRole('button', { name: 'Save school for Elliot Paakow' }))

    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: /Choose one school for the whole/ })).toBeNull(),
    )
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })

  it('stays open and focuses the next officer when someone still needs a school', async () => {
    const { user } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1], OFFICERS[2]],
      assignments: [['o1', 'c1']],
    })
    await user.selectOptions(screen.getByRole('combobox', { name: 'School for Ama Serwaa' }), 'c2')
    await user.click(screen.getByRole('button', { name: 'Save school for Ama Serwaa' }))

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('combobox', { name: 'School for Nana Boateng' }),
      ),
    )
    expect(screen.getByRole('combobox', { name: /Choose one school for the whole/ })).toBeTruthy()
  })

  it('keeps the entered school and shows Try again when the save fails', async () => {
    const { toasts, user } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
      assignments: [['o1', 'c1']],
      failPost: true,
    })
    const select = screen.getByRole('combobox', { name: 'School for Ama Serwaa' })
    await user.selectOptions(select, 'c2')
    await user.click(screen.getByRole('button', { name: 'Save school for Ama Serwaa' }))

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy()
    expect(inputValue(select)).toBe('c2')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(toasts).toHaveLength(0)
  })

  it('Undo restores the previous school through the API', async () => {
    const { assignments, counts, toasts, user } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
      assignments: [['o1', 'c1']],
    })
    await user.selectOptions(screen.getByRole('combobox', { name: 'School for Ama Serwaa' }), 'c2')
    await user.click(screen.getByRole('button', { name: 'Save school for Ama Serwaa' }))

    await waitFor(() => expect(toasts.some((toast) => /Undo/.test(toast.message))).toBe(true))
    const undoToast = toasts.find((toast) => /Undo/.test(toast.message))
    undoToast?.action?.onClick()
    await waitFor(() => expect(counts.delete).toBe(1))
    expect(assignments.has('o2')).toBe(false)

    // Saving the last officer closed the drawer; reopen it — the row is
    // back to unassigned after Undo.
    await user.click(screen.getByRole('button', { name: /Manage Team & Schools/ }))
    await waitFor(() =>
      expect(inputValue(screen.getByRole('combobox', { name: 'School for Ama Serwaa' }))).toBe(''),
    )
  })

  it('asks before leaving an unsaved row and keeps the edit on Stay', async () => {
    const { user } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
      assignments: [['o1', 'c1']],
    })
    const select = screen.getByRole('combobox', { name: 'School for Ama Serwaa' })
    await user.selectOptions(select, 'c2')
    await user.click(screen.getByRole('button', { name: /Close Group 1/ }))

    expect(await screen.findByText('Leave without saving?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Stay' }))
    expect(inputValue(screen.getByRole('combobox', { name: 'School for Ama Serwaa' }))).toBe('c2')
  })

  it('supports keyboard-only open, Escape and focus restoration', async () => {
    await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
      assignments: [['o1', 'c1']],
    })
    const user = userEvent.setup()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: /Choose one school for the whole/ })).toBeNull(),
    )

    const opener = screen.getByRole('button', { name: /Manage Team & Schools/ })
    await waitFor(() => expect(document.activeElement).toBe(opener))
    await user.keyboard('{Enter}')
    expect(screen.getByRole('combobox', { name: 'School for Ama Serwaa' })).toBeTruthy()
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('keeps the grid compact: no officer or school controls until the drawer opens', async () => {
    const harness = createFetch({
      members: [OFFICERS[0], OFFICERS[1]],
      assignments: [['o1', 'c1']],
    })
    vi.stubGlobal('fetch', harness.fetchMock)
    const user = userEvent.setup()
    render(<FieldGroupsPanel onToast={() => {}} />)

    // Summary card: progress pill + CTA only, no expanded lists.
    expect(await screen.findByText('1/2 assigned')).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: /Choose an officer to add/ })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'School for Ama Serwaa' })).toBeNull()

    await user.click(screen.getByRole('button', { name: /Manage Team & Schools/ }))
    expect(screen.getByRole('tab', { name: /Officers & Leader/ })).toBeTruthy()
    expect(screen.getByText('Officers in this group')).toBeTruthy()
  })

  it('hides the 3-step guide once groups exist, behind the How groups work toggle', async () => {
    const harness = createFetch({ members: [OFFICERS[0]], assignments: [] })
    vi.stubGlobal('fetch', harness.fetchMock)
    const user = userEvent.setup()
    render(<FieldGroupsPanel onToast={() => {}} />)

    await screen.findByRole('button', { name: /Manage Team & Schools/ })
    expect(screen.queryByText('Create the group')).toBeNull()
    await user.click(screen.getByRole('button', { name: /How groups work/ }))
    expect(screen.getByText('Create the group')).toBeTruthy()
    expect(screen.getByText('Pick the schools')).toBeTruthy()
  })

  it('closes an empty group drawer immediately — nothing to finish first', async () => {
    const harness = createFetch({ members: [], assignments: [] })
    vi.stubGlobal('fetch', harness.fetchMock)
    const user = userEvent.setup()
    render(<FieldGroupsPanel onToast={() => {}} />)

    await user.click(
      await screen.findByRole('button', { name: /Manage Team & Schools/ }),
    )
    expect(screen.getByText('No officers added yet. Choose one below to add them to Group 1.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Close Group 1/ }))
    await waitFor(() =>
      expect(screen.queryByText('Officers in this group')).toBeNull(),
    )
    expect(screen.queryByText('Leave without saving?')).toBeNull()
  })
})
