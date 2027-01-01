// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { SafetyCenter } from '@/components/admin/safety/SafetyCenter'
import { SystemSettingsTab } from '@/components/admin/settings/SystemSettingsTab'
import { DEFAULT_SYSTEM_SETTINGS } from '@/lib/settings-utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('admin settings accessibility', () => {
  it('names the safety centre switches without changing their initial state or writing settings', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({}),
    }))
    vi.stubGlobal('fetch', fetchMock)

    render(<SafetyCenter />)
    const names = ['Extra check for admins', 'Auto sign-out', 'Location only on duty']
    await waitFor(() => {
      for (const name of names) {
        expect(screen.getByRole('switch', { name }).getAttribute('aria-checked')).toBe('true')
      }
    })
    expect(screen.getAllByRole('switch')).toHaveLength(3)
    expect(fetchMock.mock.calls).toHaveLength(3)
  })

  it('names every system settings select and switch and uses a secondary heading', () => {
    render(<SystemSettingsTab initialSettings={DEFAULT_SYSTEM_SETTINGS} />)
    for (const name of [
      'Low battery threshold',
      'Officer offline timeout',
      'Check-in radius',
      'Location refresh interval',
      'Session timeout',
    ]) {
      expect(screen.getByRole('combobox', { name })).toBeTruthy()
    }
    for (const name of [
      'Outside check-in area',
      'In-app notifications',
      'SOS alarm sound',
      'SMS to regional controller',
      'Daily email summary',
      'Extra check for admins',
    ]) {
      expect(screen.getByRole('switch', { name })).toBeTruthy()
    }
    expect(screen.getByRole('heading', { name: 'System settings', level: 2 })).toBeTruthy()
  })
})
