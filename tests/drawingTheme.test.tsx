import * as React from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { DrawingPreview } from '../src/fence'
import { initRuntime } from '../src/runtime'
import { appIsDark, drawingIsDark, watchDrawingTheme } from '../src/drawingTheme'
import { drawingSettings } from '../src/settings'

const settingsApi = (initial: Record<string, unknown>) => {
  let values = initial
  const listeners = new Set<() => void>()
  return {
    api: { settings: { get: () => values, set: vi.fn(), subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) } } },
    change(next: Record<string, unknown>) { values = next; for (const listener of listeners) listener() },
    listeners
  }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => { document.documentElement.style.colorScheme = '' })

describe('drawing theme', () => {
  it('reads the setting with the app theme as default and ignores unknown values', () => {
    expect(drawingSettings(undefined).theme).toBe('app')
    expect(drawingSettings({ settings: { get: () => ({ theme: 'dark' }) } } as never).theme).toBe('dark')
    expect(drawingSettings({ settings: { get: () => ({ theme: 'sepia' }) } } as never).theme).toBe('app')
  })

  it('follows the colour scheme a frame mirrors from the app, or a fixed choice', () => {
    expect(appIsDark(document)).toBe(false)
    document.documentElement.style.colorScheme = 'dark'
    expect(appIsDark(document)).toBe(true)
    expect(drawingIsDark('app', document)).toBe(true)
    expect(drawingIsDark('light', document)).toBe(false)
    document.documentElement.style.colorScheme = 'light'
    expect(drawingIsDark('dark', document)).toBe(true)
    expect(drawingIsDark('app', document)).toBe(false)
  })

  it('reports the drawing and app theme now and on every change of either, once per change', async () => {
    const settings = settingsApi({})
    const seen: string[] = []
    const off = watchDrawingTheme(settings.api as never, document, (dark, appDark) => seen.push(`${dark ? 'dark' : 'light'}/${appDark ? 'dark' : 'light'}`))
    expect(seen).toEqual(['light/light'])
    document.documentElement.style.colorScheme = 'dark'
    await flush()
    expect(seen).toEqual(['light/light', 'dark/dark'])
    settings.change({ theme: 'light' })
    expect(seen).toEqual(['light/light', 'dark/dark', 'light/dark'])
    settings.change({ theme: 'light', other: 1 })
    expect(seen).toHaveLength(3)
    document.documentElement.style.colorScheme = 'light'
    await flush()
    expect(seen).toEqual(['light/light', 'dark/dark', 'light/dark', 'light/light'])
    off()
    expect(settings.listeners.size).toBe(0)
    settings.change({ theme: 'dark' })
    expect(seen).toHaveLength(4)
  })

  it('gives a preview a card in its own theme only when it differs from the app', async () => {
    initRuntime(createMockValleyApi({ manifest: { id: 'excalidraw' } }).api)
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
    const settings = settingsApi({})
    const previews = { acquire: vi.fn(() => () => {}) }
    const view = render(<DrawingPreview target="Board.excalidraw" reference="Board.excalidraw" previews={previews as never} sessionApi={settings.api as never} className="excalidraw-fence-inner" />)
    const host = view.container.firstElementChild as HTMLElement
    expect(host.dataset.drawingTheme).toBeUndefined()
    act(() => settings.change({ theme: 'dark' }))
    expect(host.dataset.drawingTheme).toBe('dark')
    document.documentElement.style.colorScheme = 'dark'
    await act(flush)
    expect(host.dataset.drawingTheme).toBeUndefined()
    act(() => settings.change({ theme: 'light' }))
    expect(host.dataset.drawingTheme).toBe('light')
    view.unmount()
    vi.unstubAllGlobals()
  })
})
