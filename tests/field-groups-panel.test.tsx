// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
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
  { id: 'o4', name: 'Yaw Darko' },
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

function fakeResponse(data: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => data,
  } as Response
}

interface Scenario {
  members: MemberFixture[]
}

function createFetch(scenario: Scenario) {
  const state = {
    memberIds: new Set(scenario.members.map((m) => m.id)),
    leaderId: null as string | null,
    regionId: 'r1',
    regionName: 'Ashanti',
    transfers: [] as Array<Record<string, unknown>>,
    memberCalls: [] as Array<Record<string, unknown>>,
  }

  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method || 'GET'

    if (url.startsWith('/api/field/groups?') && method === 'GET') {
      const members = OFFICERS.filter((o) => state.memberIds.has(o.id)).map(member)
      return fakeResponse({
        success: true,
        isLiveDb: true,
        date: '2026-11-29',
        groups: [
          {
            id: 'g1',
            name: 'Group 1',
            regionId: state.regionId,
            regionName: state.regionName,
            leaderOfficerId: state.leaderId,
            leaderName: OFFICERS.find((o) => o.id === state.leaderId)?.name || null,
            members,
            assignments: [],
          },
        ],
        regions: [
          { id: 'r1', name: 'Ashanti Region', code: 'AR' },
          { id: 'r2', name: 'Eastern Region', code: 'ER' },
        ],
        officers: OFFICERS.map(member),
        centers: [],
      })
    }

    if (url === '/api/field/groups/members' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      state.memberCalls.push(body)
      if (body.action === 'add') state.memberIds.add(String(body.officerId))
      if (body.action === 'remove') state.memberIds.delete(String(body.officerId))
      if (body.action === 'make-leader') state.leaderId = String(body.officerId)
      return fakeResponse({ success: true })
    }

    if (url === '/api/field/groups/transfer' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      state.transfers.push(body)
      state.regionId = String(body.toRegionId)
      state.regionName = body.toRegionId === 'r2' ? 'Eastern Region' : 'Ashanti Region'
      return fakeResponse({ success: true })
    }

    return fakeResponse({ error: 'Unexpected request' }, false)
  })

  return { fetchMock, state }
}

async function renderPanel(scenario: Scenario) {
  const harness = createFetch(scenario)
  vi.stubGlobal('fetch', harness.fetchMock)
  const toasts: FieldGroupsToast[] = []
  const view = render(<FieldGroupsPanel onToast={(toast) => toasts.push(toast)} />)
  const user = userEvent.setup()
  const opener = await screen.findByRole(
    'button',
    { name: /Manage Team & Schools/ },
    { timeout: 5000 },
  )
  return { ...view, ...harness, toasts, user, opener }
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

describe('Field groups drawer (verbal dispatch)', () => {
  it('keeps the grid compact and opens an officers-only drawer', async () => {
    const { user, opener } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
    })
    expect(screen.getByText('Group 1')).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: /Choose an officer to add/ })).toBeNull()

    await user.click(opener)
    expect(await screen.findByText('Officers in this group')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: /Daily School Assignment/ })).toBeNull()
    expect(screen.getByText('Transfer whole group')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: /Choose an officer to add/ })).toBeTruthy()
  }, 20000)

  it('adds an officer and makes a leader through the members API', async () => {
    const { user, opener, state } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
    })
    await user.click(opener)
    await screen.findByText('Officers in this group')

    const addSelect = screen.getByRole('combobox', { name: /Choose an officer to add/ })
    await user.selectOptions(addSelect, 'o3')
    await user.click(screen.getByRole('button', { name: 'Add officer' }))
    await waitFor(() =>
      expect(state.memberCalls.some((c) => c.action === 'add' && c.officerId === 'o3')).toBe(true),
    )

    await user.click(screen.getAllByRole('button', { name: 'Make leader' })[0])
    await waitFor(() =>
      expect(state.memberCalls.some((c) => c.action === 'make-leader')).toBe(true),
    )
  }, 20000)

  it('transfers the whole group to another region after confirmation', async () => {
    const { user, opener, state } = await renderPanel({
      members: [OFFICERS[0], OFFICERS[1]],
    })
    await user.click(opener)
    await screen.findByText('Transfer whole group')

    await user.selectOptions(
      screen.getByRole('combobox', { name: /Destination region/ }),
      'r2',
    )
    await user.click(screen.getByRole('button', { name: 'Transfer group' }))
    // Confirm dialog's own button (last of the two same-named buttons).
    const confirmButtons = await screen.findAllByRole('button', { name: 'Transfer group' })
    await user.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(state.transfers.length).toBe(1))
    expect(state.transfers[0]).toMatchObject({ groupId: 'g1', toRegionId: 'r2' })
  })

  it('hides the 3-step guide once groups exist, behind the How groups work toggle', async () => {
    const harness = createFetch({ members: [OFFICERS[0]] })
    vi.stubGlobal('fetch', harness.fetchMock)
    const user = userEvent.setup()
    render(<FieldGroupsPanel onToast={() => {}} />)

    await screen.findByRole('button', { name: /Manage Team & Schools/ })
    expect(screen.queryByText('Create the group')).toBeNull()
    await user.click(screen.getByRole('button', { name: /How groups work/ }))
    expect(screen.getByText('Create the group')).toBeTruthy()
  })

  it('closes an empty group drawer immediately with Escape', async () => {
    const harness = createFetch({ members: [] })
    vi.stubGlobal('fetch', harness.fetchMock)
    const user = userEvent.setup()
    render(<FieldGroupsPanel onToast={() => {}} />)

    await user.click(
      await screen.findByRole('button', { name: /Manage Team & Schools/ }),
    )
    expect(
      await screen.findByText('No officers added yet. Choose one below to add them to Group 1.'),
    ).toBeTruthy()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('Officers in this group')).toBeNull())
  })
})
