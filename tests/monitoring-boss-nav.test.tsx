// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AdminSidebar } from '@/components/admin/sidebar/AdminSidebar'
import { MobileBottomNav } from '@/components/admin/mobile/MobileBottomNav'
import { roleKind } from '@/lib/auth/guard'

const BOSS_HIDDEN = ['safety', 'incidents', 'history', 'settings']

function renderSidebar(hiddenTabs: string[]) {
  return render(
    <AdminSidebar
      activeTab="map"
      onSelectTab={() => {}}
      isCollapsed={false}
      onToggleCollapse={() => {}}
      sosCount={0}
      hiddenTabs={hiddenTabs}
    />,
  )
}

afterEach(() => cleanup())

describe('monitoring boss account', () => {
  it('classifies as admin for API gates', () => {
    expect(roleKind('MONITORING_BOSS')).toBe('admin')
  })

  it('hides Safety, Incidents, History and Settings from the sidebar', () => {
    renderSidebar(BOSS_HIDDEN)
    for (const label of ['Live map', 'Officers', 'Exam centres', 'Field groups', 'Timetable']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(screen.queryByText('Safety centre')).toBeNull()
    expect(screen.queryByText('Incidents')).toBeNull()
    expect(screen.queryByText('History & Audit')).toBeNull()
  })

  it('shows every tab for a normal admin (no hidden tabs)', () => {
    renderSidebar([])
    expect(screen.getByText('Safety centre')).toBeTruthy()
    expect(screen.getByText('Incidents')).toBeTruthy()
    expect(screen.getByText('History & Audit')).toBeTruthy()
  })

  it('hides restricted tabs from the mobile bottom nav too', () => {
    render(
      <MobileBottomNav
        activeTab="map"
        onSelectTab={() => {}}
        sosCount={0}
        hiddenTabs={BOSS_HIDDEN}
      />,
    )
    expect(screen.getByText('Live map')).toBeTruthy()
    expect(screen.queryByText('History')).toBeNull()
    expect(screen.queryByText('Safety')).toBeNull()
    expect(screen.queryByText('Incidents')).toBeNull()
  })

  it('mobile nav is a no-op sink for clicks (sanity)', () => {
    const onSelectTab = vi.fn()
    render(
      <MobileBottomNav activeTab="map" onSelectTab={onSelectTab} sosCount={0} />,
    )
    expect(onSelectTab).not.toHaveBeenCalled()
  })
})
