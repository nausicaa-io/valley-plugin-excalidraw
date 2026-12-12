import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { MountedPluginView, WorkspaceDetailsProvider } from '@valley/plugin-sdk'
import { drawingStats } from '../src/drawingStats'
import { DRAWING_DETAIL_DEFAULTS, DRAWING_DETAIL_ITEMS, detailValues, registerDrawingDetails } from '../src/details'
import { initRuntime } from '../src/runtime'
import { registerDrawingSession, notifyDrawing, type DrawingDetails, type DrawingSession } from '../src/session'
import { createSceneSerialization } from '../src/sceneSerialization'
import en from '../locales/en.json'
import de from '../locales/de.json'
import es from '../locales/es.json'
import fr from '../locales/fr.json'
import zhCN from '../locales/zh-CN.json'

const text = (id: string, value: string, extra: Record<string, unknown> = {}) => ({ id, type: 'text', text: value, originalText: value, version: 1, ...extra })
const scene = [
  text('title', 'Shapes & connections'),
  text('wrapped', 'wrapped\nline', { originalText: 'one long line' }),
  { id: 'frame', type: 'frame', version: 1 },
  { id: 'magic', type: 'magicframe', version: 1 },
  { id: 'picture', type: 'image', fileId: 'f', version: 1, link: '[[Note.md]]' },
  { id: 'box', type: 'rectangle', version: 1, link: '   ' },
  { id: 'arrow', type: 'arrow', version: 1, link: 'https://example.com' },
  { ...text('gone', 'deleted words here'), isDeleted: true },
  null
]
const details = (patch: Partial<DrawingDetails> = {}): DrawingDetails => ({ stats: drawingStats(scene), tool: 'rectangle', selected: 2, zoom: 1.254, status: 'unsaved', savedAt: Date.UTC(2026, 11, 12, 4, 5), ...patch })

afterEach(() => { vi.useRealTimers() })

describe('drawing details', () => {
  it('counts live elements, frames, images, links and the words and characters a note would count', () => {
    expect(drawingStats(scene)).toEqual({ elements: 7, frames: 2, images: 1, links: 2, texts: 2, words: 6, characters: 20 + 13 })
    expect(drawingStats([])).toEqual({ elements: 0, frames: 0, images: 0, links: 0, texts: 0, words: 0, characters: 0 })
    expect(drawingStats([text('blank', '  \n ')]).words).toBe(0)
  })

  it('reads the figures as footer values, singular for one and in the app language', () => {
    const values = detailValues(details(), 6, 'en')
    expect(Object.keys(values)).toEqual([...DRAWING_DETAIL_ITEMS])
    expect(values.backlinks).toEqual({ text: '6 backlinks', value: 6 })
    expect(values.words.text).toBe('6 words')
    expect(values.characters.text).toBe('33 characters')
    expect(values.elements.text).toBe('7 elements')
    expect(values.selected.text).toBe('2 selected')
    expect(values.frames.text).toBe('2 frames')
    expect(values.images.text).toBe('1 image')
    expect(values.zoom).toEqual({ text: '125%' })
    expect(detailValues(details(), 0, 'de').zoom).toEqual({ text: '125\u00a0%' })
    expect(values.tool.text).toBe('Rectangle')
    expect(values.status.text).toBe('Unsaved changes')
    expect(values.saved.text).toMatch(/^Saved .*2026/)
    expect(detailValues(details({ selected: 0, tool: 'custom', savedAt: null }), undefined, 'en')).toMatchObject({ backlinks: { available: false }, selected: { text: 'Nothing selected', value: 0 }, tool: { text: 'custom' }, saved: { available: false } })
    expect(detailValues(details({ stats: { ...drawingStats(scene), characters: 10859 } }), 1, 'en')).toMatchObject({ backlinks: { text: '1 backlink' }, characters: { text: '10,859 characters' } })
  })

  it('has every label, count, tool and status in all five languages', () => {
    const keys = Object.keys(en).filter((key) => key.startsWith('excalidraw.details.'))
    expect(keys.length).toBe(50)
    for (const catalog of [de, es, fr, zhCN] as Record<string, string>[]) for (const key of keys) {
      expect(catalog[key], key).toBeTruthy()
      expect(catalog[key].includes('{{count}}'), key).toBe((en as Record<string, string>)[key].includes('{{count}}'))
    }
    expect((de as Record<string, string>)['excalidraw.details.status.unsaved']).toBe('Ungespeicherte Änderungen')
  })

  it('serves the open drawing to the footer and Info, follows its changes and reads backlinks once per realm change', async () => {
    vi.useFakeTimers()
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    initRuntime(mock.api)
    let provider: WorkspaceDetailsProvider | undefined
    vi.spyOn(mock.api.interop.extensions, 'provide').mockImplementation(((_contract: unknown, value: WorkspaceDetailsProvider) => { provider = value; return () => {} }) as never)
    const links = vi.spyOn(mock.api.documents, 'links').mockResolvedValue({ outgoing: [], backlinks: [
      { target: { kind: 'file', path: 'Notes/A.md' }, title: 'A' }, { target: { kind: 'file', path: 'Notes/A.md' }, title: 'A' },
      { target: { kind: 'file', path: 'Board.excalidraw' }, title: 'self' }, { target: { kind: 'file', path: 'B.excalidraw.md' }, title: 'B' }] })
    let current = details()
    const session = { get: vi.fn(), commit: vi.fn(), restore: vi.fn(), details: () => current } as unknown as DrawingSession
    const view: MountedPluginView = { pluginId: 'excalidraw', filePath: 'Board.excalidraw', mountId: 'm', generation: 1, area: 'main', paneId: 'p', tabId: 't' }
    const offSession = registerDrawingSession('Board.excalidraw', session, view)
    const off = registerDrawingDetails(mock.api)
    expect(provider).toMatchObject({ id: 'excalidraw.details', fileExtensions: expect.arrayContaining(['.excalidraw', '.excalidraw.md', '.excalidraw.svg']), defaultItems: DRAWING_DETAIL_DEFAULTS })
    const listener = vi.fn()
    const unsubscribe = provider!.subscribe(listener)
    expect(provider!.getSnapshot({ selectedItemIds: [], mountedView: view }).items.backlinks).toEqual({ available: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(listener).toHaveBeenCalled()
    expect(provider!.getSnapshot({ selectedItemIds: [], mountedView: view }).items.backlinks).toEqual({ text: '2 backlinks', value: 2 })
    expect(provider!.getSnapshot({ selectedItemIds: [], filePath: 'Board.excalidraw' }).items.words).toEqual({ text: '6 words', value: 6 })
    expect(provider!.getSnapshot({ selectedItemIds: [], filePath: 'Other.excalidraw' })).toEqual({ items: {} })
    expect(provider!.getSnapshot({ selectedItemIds: [], mountedView: { ...view, generation: 2 } })).toEqual({ items: {} })
    expect(links).toHaveBeenCalledTimes(1)
    listener.mockClear()
    current = details({ status: 'saved', selected: 0 })
    notifyDrawing()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(provider!.getSnapshot({ selectedItemIds: [], mountedView: view }).items.status).toMatchObject({ text: 'Saved' })
    for (let index = 0; index < 5; index++) mock.emitRealmChanged({ path: `Notes/${index}.md`, kind: 'change' } as never)
    expect(links).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(700)
    expect(links).toHaveBeenCalledTimes(2)
    unsubscribe(); off(); offSession()
    mock.emitRealmChanged({ path: 'Notes/x.md', kind: 'change' } as never)
    await vi.advanceTimersByTimeAsync(700)
    expect(links).toHaveBeenCalledTimes(2)
  })

  it('counts a drawing again only after its content changed, never on a pan, zoom or selection', () => {
    const elements = [text('a', 'one two')]
    let appState: Record<string, unknown> = { zoom: { value: 1 } }
    const cache = createSceneSerialization(() => ({ elements, appState, files: {} }), () => '{}')
    const first = cache.current()!
    cache.observe({ elements, appState: { ...appState, scrollX: 40, selectedElementIds: { a: true } }, files: {} })
    expect(cache.current()!.version).toBe(first.version)
    appState = { ...appState, currentItemStrokeColor: '#e03131' }
    cache.observe({ elements: [{ ...elements[0], text: 'one two three', originalText: 'one two three', version: 2 }], appState, files: {} })
    const next = cache.current()!
    expect(next.version).not.toBe(first.version)
    expect(drawingStats(next.scene.elements).words).toBe(3)
    cache.invalidate()
    expect(cache.current()!.version).toBeGreaterThan(next.version)
    cache.dispose()
    expect(cache.current()).toBeNull()
  })
})
