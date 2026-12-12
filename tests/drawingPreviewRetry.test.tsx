import React from 'react'
import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { DrawingPreview, PREVIEW_RETRIES, PREVIEW_RETRY_MS } from '../src/fence'
import { initRuntime } from '../src/runtime'

const sessionApi = { settings: { get: () => ({}), set: vi.fn(), subscribe: () => () => {} }, workspace: { openFile: vi.fn() }, ui: { hasModKey: () => false } }

describe('drawing preview in a note', () => {
  it('tries a failed or timed-out load again before it shows the error, and shows the drawing when a retry works', async () => {
    initRuntime(createMockValleyApi({ manifest: { id: 'excalidraw' } }).api)
    vi.useFakeTimers()
    vi.stubGlobal('IntersectionObserver', class { constructor(private callback: (records: { isIntersecting: boolean }[]) => void) {} observe() { this.callback([{ isIntersecting: true }]) } disconnect() {} })
    try {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      let calls = 0
      const release = vi.fn()
      const previews = { acquire: vi.fn(() => ({ release, load: () => ++calls < 3 ? Promise.reject(new Error('Drawing preview timed out')) : Promise.resolve(svg) })) }
      const view = render(<DrawingPreview target="Board.excalidraw" reference="Board.excalidraw" previews={previews as never} sessionApi={sessionApi as never} className="excalidraw-fence-inner" />)
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(previews.acquire).toHaveBeenCalledTimes(1)
      await act(() => vi.advanceTimersByTimeAsync(PREVIEW_RETRY_MS + 10))
      expect(previews.acquire).toHaveBeenCalledTimes(2)
      await act(() => vi.advanceTimersByTimeAsync(PREVIEW_RETRY_MS * 2 + 10))
      expect(previews.acquire).toHaveBeenCalledTimes(PREVIEW_RETRIES + 1)
      expect(view.container.querySelector('svg')).toBe(svg)
      expect(release).toHaveBeenCalledTimes(2)
      view.unmount()

      const failing = { acquire: vi.fn(() => ({ release: vi.fn(), load: () => Promise.reject(new Error('Unable to load drawing runtime')) })) }
      const broken = render(<DrawingPreview target="Board.excalidraw" reference="Board.excalidraw" previews={failing as never} sessionApi={sessionApi as never} className="excalidraw-fence-inner" />)
      for (let step = 0; step < 6; step++) await act(() => vi.advanceTimersByTimeAsync(PREVIEW_RETRY_MS * 2 + 10))
      expect(failing.acquire).toHaveBeenCalledTimes(PREVIEW_RETRIES + 1)
      expect(broken.container.textContent).not.toMatch(/Loading/i)
      broken.unmount()
    } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
  })
})
