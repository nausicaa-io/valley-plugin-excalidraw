import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { VIEWS_FILE, VIEW_LIMIT, VIEW_SAVE_DELAY, flushViews, forgetViewMemory, rememberView, rememberedView } from '../src/viewMemory'

afterEach(() => { vi.useRealTimers() })

describe('remembered drawing views', () => {
  it('saves once after panning settles and ignores invalid views', async () => {
    vi.useFakeTimers()
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    const write = vi.spyOn(mock.api.data.files, 'writeTextGuarded')
    rememberView(mock.api, 'A.excalidraw', { scrollX: 1, scrollY: 2, zoom: 1 })
    rememberView(mock.api, 'A.excalidraw', { scrollX: 3, scrollY: 4, zoom: 0.5 })
    rememberView(mock.api, 'A.excalidraw', { scrollX: Number.NaN, scrollY: 4, zoom: 0.5 })
    rememberView(mock.api, 'A.excalidraw', { scrollX: 0, scrollY: 0, zoom: 99 })
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(VIEW_SAVE_DELAY + 10)
    expect(write).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
    await flushViews(mock.api)
    forgetViewMemory(mock.api)
    expect(await rememberedView(mock.api, 'A.excalidraw')).toEqual({ scrollX: 3, scrollY: 4, zoom: 0.5 })
    expect(await rememberedView(mock.api, 'B.excalidraw')).toBeNull()
  })

  it('merges with views another window saved and keeps the newest', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    rememberView(mock.api, 'A.excalidraw', { scrollX: 1, scrollY: 1, zoom: 1 })
    await mock.api.data.files.writeTextGuarded(VIEWS_FILE, JSON.stringify({ version: 1, views: { 'B.excalidraw': { scrollX: 9, scrollY: 9, zoom: 2, at: 5 }, 'A.excalidraw': { scrollX: 7, scrollY: 7, zoom: 2, at: 1 } } }), null)
    await flushViews(mock.api)
    const saved = JSON.parse(await mock.api.data.files.readText(VIEWS_FILE) ?? '{}').views
    expect(saved['B.excalidraw']).toMatchObject({ scrollX: 9 })
    expect(saved['A.excalidraw']).toMatchObject({ scrollX: 1 })
  })

  it('keeps only the most recent views and survives an unreadable file', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    await mock.api.data.files.writeTextGuarded(VIEWS_FILE, '{not json', null)
    expect(await rememberedView(mock.api, 'A.excalidraw')).toBeNull()
    const now = vi.spyOn(Date, 'now')
    for (let index = 0; index <= VIEW_LIMIT; index++) { now.mockReturnValue(index + 1); rememberView(mock.api, `D${index}.excalidraw`, { scrollX: index, scrollY: 0, zoom: 1 }) }
    now.mockRestore()
    await flushViews(mock.api)
    const saved = JSON.parse(await mock.api.data.files.readText(VIEWS_FILE) ?? '{}').views
    expect(Object.keys(saved)).toHaveLength(VIEW_LIMIT)
    expect(saved['D0.excalidraw']).toBeUndefined()
    expect(saved[`D${VIEW_LIMIT}.excalidraw`]).toBeDefined()
  })
})
