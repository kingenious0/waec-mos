// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MyTeamRow, type TeamMemberPlan } from '@/components/field/MyTeamRow'

function member(partial: Partial<TeamMemberPlan>): TeamMemberPlan {
  return {
    id: 'o1',
    name: 'Elliot Paakow',
    phone: '0500000001',
    staffId: 'WAEC-1',
    isLeader: false,
    isSelf: false,
    planned: null,
    arrival: null,
    departure: null,
    ...partial,
  }
}

const TODAY = '2026-11-29'
const TOMORROW = '2026-11-30'

afterEach(() => cleanup())

describe('My team row + sheet', () => {
  it('shows a slim row first, then the full roster in a sheet with call links', async () => {
    const user = userEvent.setup()
    const onRosterDateChange = vi.fn()
    render(
      <MyTeamRow
        members={[
          member({ id: 'lead', name: 'Leader Ama', isLeader: true, phone: '0500000009' }),
          member({
            id: 'me',
            name: 'Elliot Paakow',
            isSelf: true,
            planned: {
              centerId: 'c1',
              centerName: 'Prempeh College',
              source: 'leader',
              assignedByRole: 'FIELD_OFFICER',
            },
            arrival: { at: '2026-11-29T07:54:00Z', confirmedAt: '2026-11-29T07:55:00Z', accuracyTier: 'solid' },
          }),
          member({ id: 'o3', name: 'Kofi Mensah', phone: '0500000003' }),
        ]}
        groupName="Group 1"
        regionName="Ashanti Region"
        rosterDate={TODAY}
        today={TODAY}
        tomorrow={TOMORROW}
        onRosterDateChange={onRosterDateChange}
      />,
    )

    // Slim row only — no roster details on the home screen itself.
    expect(screen.getByText('My team (3)')).toBeTruthy()
    expect(screen.queryByText('Kofi Mensah')).toBeNull()

    await user.click(screen.getByRole('button', { name: /My team \(3\)/ }))
    expect(screen.getByText('Kofi Mensah')).toBeTruthy()
    expect(screen.getAllByText('Leader')).toHaveLength(1)
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText(/Arrived · 07:54/)).toBeTruthy()
    expect(screen.getByText('Prempeh College')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Call Leader Ama/ })).toBeTruthy()

    // Tomorrow switch asks the parent for tomorrow's roster.
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(onRosterDateChange).toHaveBeenCalledWith(TOMORROW)
  })
})
