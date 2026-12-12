import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import config from '../config.json'
import { DRAWING_FILES_DATASET, DRAWING_TEXT_DATASET, createDrawingSearchAction, drawingTextRecords, indexedDrawingCount, startDrawingSearch } from '../src/drawingSearch'
import { initRuntime } from '../src/runtime'
import { pendingDrawingView, registerDrawingSession, type DrawingSession } from '../src/session'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn() }))

const scene = (elements: unknown[]) => JSON.stringify({ type: 'excalidraw', version: 2, elements, appState: {}, files: {} })
const element = (id: string, extra: Record<string, unknown>) => ({ id, version: 1, x: 0, y: 0, width: 10, height: 10, ...extra })
const locales = ['en', 'de', 'es', 'fr', 'zh-CN'] as const

let stop: (() => void) | undefined
afterEach(() => { stop?.(); stop = undefined })

function setup(files: Record<string, string>) {
  const times = new Map(Object.keys(files).map((path) => [path, 1000]))
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw', datasets: config.datasets } as never, files })
  const api = mock.api as ValleyPluginApi
  initRuntime(api)
  Object.assign(api.index, { observe: vi.fn(async () => ({
    read: async () => ({ status: 'ready', version: null, count: times.size, reset: false, missing: [], next: null, entries: [...times].map(([relPath, mtimeMs]) => ({ relPath, title: relPath, mtimeMs })) }),
    dispose: async () => {}
  })) })
  vi.spyOn(api.realm, 'fileInfo').mockImplementation(async (path: string) => times.has(path) ? { size: 1, mtimeMs: times.get(path)! } : null)
  const reads = vi.spyOn(api.realm, 'readFileBaseline')
  const rows = async (dataset: string) => (await api.data.dataset(dataset).query({ limit: 1000 })).rows
  const texts = async () => (await rows(DRAWING_TEXT_DATASET)).map((row) => `${row.path}:${row.kind}:${row.text}`).sort()
  return { api, mock, times, reads, rows, texts }
}

describe('drawing text search', () => {
  it('finds each text whole, frame names and element links, with the frame they sit in', () => {
    const records = drawingTextRecords('Board.excalidraw', [
      element('f1', { type: 'frame', name: ' Plan ' }),
      element('box', { type: 'rectangle', frameId: 'f1', link: '[[Notes/Plan.md]]' }),
      element('label', { type: 'text', text: 'Wrapped\nlabel', originalText: 'Wrapped label', containerId: 'box' }),
      element('loose', { type: 'text', text: 'Loose words' }),
      element('f2', { type: 'magicframe', name: '' }),
      element('gone', { type: 'text', text: 'Deleted', isDeleted: true }),
      element('blank', { type: 'text', text: '  ' }),
      null, 7, { type: 'text', text: 'no id' }
    ])
    expect(records).toEqual([
      { path: 'Board.excalidraw', elementId: 'f1', position: 0, kind: 'frame', text: 'Plan', frame: null },
      { path: 'Board.excalidraw', elementId: 'box#link', position: 1, kind: 'link', text: '[[Notes/Plan.md]]', frame: 'Plan' },
      { path: 'Board.excalidraw', elementId: 'label', position: 2, kind: 'text', text: 'Wrapped label', frame: 'Plan' },
      { path: 'Board.excalidraw', elementId: 'loose', position: 3, kind: 'text', text: 'Loose words', frame: null }])
    expect(drawingTextRecords('Long.excalidraw', [element('t', { type: 'text', text: 'x'.repeat(30_000) })])[0].text).toHaveLength(20_000)
  })

  it('indexes the realm once, re-reads only changed drawings and forgets removed ones', async () => {
    const { api, mock, times, reads, rows, texts } = setup({
      'Board.excalidraw': scene([element('a', { type: 'text', text: 'Alpha idea' })]),
      'Sketches/Map.excalidraw.json': scene([element('f', { type: 'frame', name: 'Route' }), element('b', { type: 'text', text: 'Bridge', frameId: 'f' })]),
      'Notes/Plain.md': 'Alpha in a note'
    })
    stop = startDrawingSearch(api, { startDelay: 0, changeDelay: 0 })
    await vi.waitFor(async () => expect(await texts()).toEqual(['Board.excalidraw:text:Alpha idea', 'Sketches/Map.excalidraw.json:frame:Route', 'Sketches/Map.excalidraw.json:text:Bridge']))
    expect((await rows(DRAWING_TEXT_DATASET)).find((row) => row.text === 'Bridge')!.frame).toBe('Route')
    expect((await rows(DRAWING_FILES_DATASET)).map((row) => row.path).sort()).toEqual(['Board.excalidraw', 'Sketches/Map.excalidraw.json'])
    expect(indexedDrawingCount()).toBe(2)
    stop(); reads.mockClear()
    expect(indexedDrawingCount()).toBeNull()

    stop = startDrawingSearch(api, { startDelay: 0, changeDelay: 0 })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(reads).not.toHaveBeenCalled()

    await api.realm.writeFile('Board.excalidraw', scene([element('a', { type: 'text', text: 'Beta idea' })]))
    times.set('Board.excalidraw', 2000)
    mock.emitRealmChanged({ full: false, changes: [{ kind: 'change', relPath: 'Board.excalidraw' }, { kind: 'change', relPath: 'Notes/Plain.md' }] } as never)
    await vi.waitFor(async () => expect(await texts()).toContain('Board.excalidraw:text:Beta idea'))
    expect(await texts()).not.toContain('Board.excalidraw:text:Alpha idea')
    expect(reads.mock.calls.map(([path]) => path)).toEqual(['Board.excalidraw'])

    times.delete('Board.excalidraw')
    mock.emitRealmChanged({ full: false, changes: [{ kind: 'unlink', relPath: 'Board.excalidraw' }] } as never)
    await vi.waitFor(async () => expect(await texts()).toEqual(['Sketches/Map.excalidraw.json:frame:Route', 'Sketches/Map.excalidraw.json:text:Bridge']))
    expect((await rows(DRAWING_FILES_DATASET)).map((row) => row.path)).toEqual(['Sketches/Map.excalidraw.json'])
    expect(indexedDrawingCount()).toBe(1)

    times.delete('Sketches/Map.excalidraw.json')
    mock.emitRealmChanged({ full: false, changes: [{ kind: 'unlinkDir', relPath: 'Sketches' }] } as never)
    await vi.waitFor(async () => expect(await rows(DRAWING_FILES_DATASET)).toEqual([]))
    expect(await texts()).toEqual([])
    expect(indexedDrawingCount()).toBe(0)
  })

  it('stops reading once disposed', async () => {
    const { api, reads } = setup({ 'Board.excalidraw': scene([element('a', { type: 'text', text: 'Alpha' })]) })
    startDrawingSearch(api, { startDelay: 5, changeDelay: 0 })()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(reads).not.toHaveBeenCalled()
  })

  it('opens a hit in its drawing with the element selected, in a new tab when asked', async () => {
    const { api } = setup({ 'Board.excalidraw': scene([]) })
    const openFile = vi.spyOn(api.workspace, 'openFile').mockImplementation(() => {})
    const action = createDrawingSearchAction(api)
    expect(action.cardKind).toBe(config.searchSources[0].cardKind)
    expect(await action.open({ path: 'Board.excalidraw', elementId: 'box#link' }, {})).toBe(true)
    expect(pendingDrawingView('Board.excalidraw')).toEqual({ selectedIds: ['box'] })
    expect(openFile).toHaveBeenLastCalledWith('Board.excalidraw')
    expect(await action.open({ path: 'Board.excalidraw', elementId: 'a' }, { newTab: true })).toBe(true)
    expect(openFile).toHaveBeenLastCalledWith('Board.excalidraw', undefined, { newTab: true })
    const reveal = vi.fn(() => true)
    const off = registerDrawingSession('Board.excalidraw', { get: vi.fn(), commit: vi.fn(), restore: vi.fn(), reveal } as unknown as DrawingSession)
    openFile.mockClear()
    expect(await action.open({ path: 'Board.excalidraw', elementId: 'a' }, {})).toBe(true)
    expect(reveal).toHaveBeenCalledWith(['a'])
    expect(openFile).not.toHaveBeenCalled()
    off()
    expect(await action.open({ path: 'Gone.excalidraw', elementId: 'a' }, {})).toBe(false)
    expect(await action.open({ path: 'Notes/Plain.md', elementId: 'a' }, {})).toBe(false)
  })

  it('declares the source on a declared dataset, with its result action and texts in every language', async () => {
    const [source] = config.searchSources
    const dataset = config.datasets.find((entry) => `excalidraw.${entry.id}` === source.dataset)!
    for (const field of [...source.fields, source.pathField, source.presentation.titleField, source.presentation.subtitleField, ...source.presentation.recordIdFields]) expect(Object.keys(dataset.columns)).toContain(field)
    expect(config.provides.some((entry) => entry.id === 'search.resultAction')).toBe(true)
    for (const language of locales) {
      const catalog = (await import(`../locales/${language}.json`)).default as Record<string, string>
      for (const key of [source.hintKey, ...config.datasets.map((entry) => entry.titleKey)]) expect(catalog[key], `${language} ${key}`).toBeTruthy()
    }
  })
})
