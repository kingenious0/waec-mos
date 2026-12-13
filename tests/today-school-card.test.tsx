// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  TodaySchoolCard,
  type TeamMemberPlan,
} from '@/components/field/TodaySchoolCard'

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

const LEADER = member({
  id: 'lead',
  name: 'Leader Ama',
  isLeader: true,
  isSelf: true,
  phone: '0500000009',
})
const TEAMMATE = member({
  id: 'o2',
  name: 'Kofi Mensah',
  phone: '0500000002',
  planned: {
    centerId: 'c1',
    centerName: 'Prempeh College',
    source: 'leader',
    assignedByRole: 'FIELD_OFFICER',
  },
  arrival: {
    at: '2026-11-29T07:54:00Z',
    confirmedAt: '2026-11-29T07:55:00Z',
    accuracyTier: 'solid',
  },
})

afterEach(() => cleanup())

describe('My Group roster (verbal dispatch)', () => {
  it('is read-only for leader and member alike — no Assign controls anywhere', async () => {
    const user = userEvent.setup()
    const onRosterDateChange = vi.fn()
    const view = render(
      <TodaySchoolCard
        selfOfficerId="lead"
        selfName="Leader Ama"
        selfPlan={null}
        members={[LEADER, TEAMMATE]}
        isLeader
        groupName="Group 1"
        regionName="Ashanti Region"
        rosterDate="2026-11-29"
        onRosterDateChange={onRosterDateChange}
        onMarkPresent={() => {}}
      />,
    )

    expect(screen.getByText('Leader Ama')).toBeTruthy()
    expect(screen.getByText('Leader')).toBeTruthy()
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText('Prempeh College')).toBeTruthy()
    expect(screen.getByText('Assigned by Group Leader')).toBeTruthy()
    expect(screen.getByText(/Arrived · 07:54/)).toBeTruthy()

    // Verbal dispatch: nobody assigns schools in the app.
    expect(screen.queryByRole('button', { name: /Assign school/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Change school/ })).toBeNull()
    expect(screen.queryByText('Assign all')).toBeNull()
    expect(screen.queryByText('Remember to assign a school to yourself.')).toBeNull()

    // Tap-to-call for teammates still works for the leader.
    expect(screen.getByRole('link', { name: /Call Kofi Mensah/ })).toBeTruthy()

    // Tomorrow switch still asks the parent for tomorrow's roster.
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(onRosterDateChange).toHaveBeenCalledTimes(1)

    view.unmount()
    render(
      <TodaySchoolCard
        selfOfficerId="o2"
        selfName="Kofi Mensah"
        selfPlan={TEAMMATE.planned}
        members={[{ ...LEADER, isSelf: false }, { ...TEAMMATE, isSelf: true }]}
        isLeader={false}
        groupName="Group 1"
        regionName="Ashanti Region"
        onMarkPresent={() => {}}
      />,
    )
    expect(screen.queryByRole('button', { name: /Assign school/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Change school/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Call Leader Ama/ })).toBeTruthy()
  })
})
