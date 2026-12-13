// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  TodaySchoolCard,
  type TeamMemberPlan,
} from '@/components/field/TodaySchoolCard'

const CENTERS = [
  { id: 'c1', name: 'Prempeh College', code: '001', region: 'Ashanti Region' },
  { id: 'c2', name: 'Sunyani SHS', code: '002', region: 'Bono Region' },
]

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
const TEammate = member({
  id: 'o2',
  name: 'Kofi Mensah',
  phone: '0500000002',
  planned: {
    centerId: 'c1',
    centerName: 'Prempeh College',
    source: 'leader',
    assignedByRole: 'FIELD_OFFICER',
  },
})

afterEach(() => cleanup())

describe('My Group roster (TodaySchoolCard)', () => {
  it('leader sees Assign/Change + Assign all, member sees none', async () => {
    const user = userEvent.setup()
    const onSetSchool = vi.fn()
    const view = render(
      <TodaySchoolCard
        selfOfficerId="lead"
        selfName="Leader Ama"
        selfPlan={null}
        centerOptions={CENTERS}
        members={[LEADER, TEammate]}
        isLeader
        groupName="Group 1"
        regionName="Ashanti Region"
        onSetSchool={onSetSchool}
        onAssignAll={() => {}}
        onMarkPresent={() => {}}
      />,
    )

    // Leader pill + You pill + guardrail (teammate assigned, self not yet)
    expect(screen.getByText('Leader Ama')).toBeTruthy()
    expect(screen.getByText('Leader')).toBeTruthy()
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText('Remember to assign a school to yourself.')).toBeTruthy()
    expect(screen.getByText('Assign all')).toBeTruthy()
    // Self row: Assign; teammate row: Change + source tag
    expect(screen.getByRole('button', { name: /Assign school for Leader Ama/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Change school for Kofi Mensah/ })).toBeTruthy()
    expect(screen.getByText('Assigned by Group Leader')).toBeTruthy()

    // Picker opens from Assign, defaults to the group region
    await user.click(screen.getByRole('button', { name: /Assign school for Leader Ama/ }))
    expect(screen.getByText('Assign School — Leader Ama')).toBeTruthy()
    expect(screen.queryByText('Sunyani SHS')).toBeNull()
    await user.click(screen.getByRole('switch'))
    expect(screen.getByText('Sunyani SHS')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Sunyani SHS/ }))
    expect(onSetSchool).toHaveBeenCalledWith('lead', 'c2', expect.any(String))

    view.unmount()
    render(
      <TodaySchoolCard
        selfOfficerId="o2"
        selfName="Kofi Mensah"
        selfPlan={TEammate.planned}
        centerOptions={CENTERS}
        members={[LEADER, TEammate]}
        isLeader={false}
        groupName="Group 1"
        regionName="Ashanti Region"
        onSetSchool={() => {}}
        onMarkPresent={() => {}}
      />,
    )
    expect(screen.queryByRole('button', { name: /Assign school/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Change school/ })).toBeNull()
    expect(screen.queryByText('Assign all')).toBeNull()
    // Read-only member can tap to call the leader
    expect(screen.getByRole('link', { name: /Call Leader Ama/ })).toBeTruthy()
  })
})
