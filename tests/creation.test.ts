import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { registerExcalidrawCommands } from '../src/commands'
import { initRuntime } from '../src/runtime'
import { EMPTY_SCENE_JSON } from '../src/emptyScene'
import { parseMarkdownDrawing, serializeMarkdownDrawing } from '../src/markdownDrawing'
import { listRealmFiles } from '../src/realmIndex'
import type { RawScene } from '../src/sceneSerialization'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn() }))

const shape = { id: 'base', type: 'rectangle', x: 0, y: 0, width: 40, height: 30, angle: 0, strokeColor: '#1971c2', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false }
const templateScene = { type: 'excalidraw', version: 2, source: 'test', elements: [shape], appState: { viewBackgroundColor: '#fff9db', currentItemStrokeColor: '#1971c2' }, files: {} } as RawScene

function setup(settings: Record<string, unknown>, files: Record<string, string> = {}, activePath = 'Notes/Today.md') {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings: { namePrefix: 'Untitled', nameDate: '', newDrawingFormat: '.excalidraw', ...settings }, files, activePath })
  const api = mock.api as ValleyPluginApi
  const call = vi.fn(async () => ({ path: 'ok' }))
  Object.assign(api.backend, { call })
  const index = (paths: string[]) => Object.assign(api.index, { observe: vi.fn(async (scope: { pathPrefix?: string }) => ({
    read: async () => ({ status: 'ready', version: null, count: 0, reset: false, missing: [], next: null, entries: paths.filter((path) => !scope.pathPrefix || path.startsWith(scope.pathPrefix)).map((relPath) => ({ relPath })) }),
    dispose: async () => {}
  })) })
  initRuntime(api)
  registerExcalidrawCommands(api)
  return { mock, api, call, index }
}

describe('new drawings follow the drawing settings', () => {
  it('creates a Markdown drawing next to the active file', async () => {
    const { mock } = setup({ newDrawingFormat: '.excalidraw.md' })
    const result = await mock.api.commands.execute('excalidraw:create')
    expect(result).toEqual({ ok: true, value: { relPath: 'Notes/Untitled.excalidraw.md' } })
    const content = await mock.api.realm.readFile('Notes/Untitled.excalidraw.md')
    expect(content).toMatch(/^---\nexcalidraw-plugin: parsed\n/)
    expect(parseMarkdownDrawing(content).scene.elements).toEqual([])
    await mock.busUndo[0].undo()
    expect(await mock.api.realm.stat('Notes/Untitled.excalidraw.md')).toBeNull()
  })

  it('creates the configured drawing folder when it is missing', async () => {
    const { mock, api, call } = setup({ drawingFolder: 'Sketches/2026' })
    const write = vi.mocked(api.realm.writeFileGuarded)
    write.mockResolvedValueOnce({ ok: false, reason: 'error' })
    const result = await mock.api.commands.execute('excalidraw:create')
    expect(result).toEqual({ ok: true, value: { relPath: 'Sketches/2026/Untitled.excalidraw' } })
    expect(call).toHaveBeenCalledWith('realm.ensureFolder', { path: 'Sketches/2026' })
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('an explicit folder wins over the setting', async () => {
    const { mock } = setup({ drawingFolder: 'Sketches' })
    expect(await mock.api.commands.execute('excalidraw:create', { folder: 'Boards' })).toEqual({ ok: true, value: { relPath: 'Boards/Untitled.excalidraw' } })
  })

  it('starts from a template file converted to the new format', async () => {
    const template = serializeMarkdownDrawing(templateScene, '---\ntags: [template]\n---\nHow to use this board.\n', { compress: true })
    const { mock } = setup({ drawingTemplate: 'Templates/Board.excalidraw.md' }, { 'Templates/Board.excalidraw.md': template })
    await mock.api.commands.execute('excalidraw:create')
    const created = JSON.parse(await mock.api.realm.readFile('Notes/Untitled.excalidraw'))
    expect(created.elements).toEqual([shape])
    expect(created.appState).toMatchObject({ viewBackgroundColor: '#fff9db', currentItemStrokeColor: '#1971c2' })
  })

  it('copies a Markdown template whole, notes and properties included, into a Markdown drawing', async () => {
    const template = serializeMarkdownDrawing(templateScene, '---\ntags: [template]\n---\nHow to use this board.\n', { compress: true })
    const { mock } = setup({ newDrawingFormat: '.excalidraw.md', drawingTemplate: 'Templates/Board.excalidraw.md' }, { 'Templates/Board.excalidraw.md': template })
    await mock.api.commands.execute('excalidraw:create')
    expect(await mock.api.realm.readFile('Notes/Untitled.excalidraw.md')).toBe(template)
  })

  it('refuses a missing template without creating anything', async () => {
    const { mock } = setup({ drawingTemplate: 'Templates/Gone.excalidraw' })
    const result = await mock.api.commands.execute('excalidraw:create')
    expect(result).toMatchObject({ ok: false })
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
  })

  it('offers the drawings of a template folder and honours the choice', async () => {
    const files = { 'Templates/Board.excalidraw': JSON.stringify(templateScene), 'Templates/Kanban/Plan.excalidraw.md': serializeMarkdownDrawing(templateScene, null, { compress: false }), 'Templates/readme.md': '# Templates' }
    const { mock, api, index } = setup({ drawingTemplate: 'Templates' }, files)
    index(Object.keys(files))
    const menu = vi.spyOn(api.ui, 'openMenu').mockResolvedValueOnce('Templates/Kanban/Plan.excalidraw.md')
    await mock.api.commands.execute('excalidraw:create')
    const items = menu.mock.calls[0][0]
    expect(items.map((item) => item.id)).toEqual(['', undefined, 'Templates/Board.excalidraw', 'Templates/Kanban/Plan.excalidraw.md'])
    expect(items[3]).toMatchObject({ label: 'Plan', description: 'Kanban' })
    expect(JSON.parse(await mock.api.realm.readFile('Notes/Untitled.excalidraw')).elements).toEqual([shape])

    menu.mockResolvedValueOnce('')
    await mock.api.commands.execute('excalidraw:create')
    expect(await mock.api.realm.readFile('Notes/Untitled 2.excalidraw')).toBe(EMPTY_SCENE_JSON)

    menu.mockResolvedValueOnce(null)
    expect(await mock.api.commands.execute('excalidraw:create')).toMatchObject({ ok: false })
    expect(await mock.api.realm.stat('Notes/Untitled 3.excalidraw')).toBeNull()
  })

  it('uses the only drawing of a template folder without asking, and refuses an empty folder', async () => {
    const { mock, api, index } = setup({ drawingTemplate: 'Templates' }, { 'Templates/Board.excalidraw': JSON.stringify(templateScene) })
    index(['Templates/Board.excalidraw'])
    const menu = vi.spyOn(api.ui, 'openMenu')
    await mock.api.commands.execute('excalidraw:create')
    expect(menu).not.toHaveBeenCalled()
    expect(JSON.parse(await mock.api.realm.readFile('Notes/Untitled.excalidraw')).elements).toEqual([shape])
    index([])
    expect(await mock.api.commands.execute('excalidraw:create')).toMatchObject({ ok: false })
  })
})

describe('realm file listing', () => {
  it('waits for the index, pages through it and filters', async () => {
    const pages = [
      { status: 'loading', entries: [], next: null },
      { status: 'ready', entries: [{ relPath: 'B/b.excalidraw' }, { relPath: 'B/n.md' }], next: 2, version: { revision: 1 } },
      { status: 'ready', entries: [{ relPath: 'B/a.excalidraw.md' }], next: null, version: { revision: 1 } }
    ]
    const read = vi.fn(async () => pages.shift())
    const dispose = vi.fn(async () => {})
    const observe = vi.fn(async (_scope: unknown, listener: () => void) => { setTimeout(listener, 5); return { read, dispose } })
    const found = await listRealmFiles({ index: { observe } } as unknown as ValleyPluginApi, 'B/', (path) => path.includes('.excalidraw'))
    expect(found).toEqual(['B/a.excalidraw.md', 'B/b.excalidraw'])
    expect(observe.mock.calls[0][0]).toEqual({ pathPrefix: 'B/', fields: [] })
    expect(read).toHaveBeenLastCalledWith({ offset: 2, limit: 128, version: { revision: 1 } })
    expect(dispose).toHaveBeenCalled()
  })
})

describe('new drawing names', () => {
  it('formats the date in the name, keeps bracketed text and makes the name safe for a file', async () => {
    const { formatDate, newDrawingName } = await import('../src/settings')
    const date = new Date(2026, 0, 5, 7, 3, 9)
    expect(formatDate('YYYY-MM-DD HH.mm.ss', date)).toBe('2026-01-05 07.03.09')
    expect(formatDate('D.M.YY h:mm a [at] [YYYY]', date)).toBe('5.1.26 7:03 am at YYYY')
    expect(formatDate('hh A', new Date(2026, 0, 5, 15))).toBe('03 PM')
    expect(newDrawingName({ namePrefix: 'Drawing ', nameDate: 'YYYY-MM-DD HH.mm.ss' }, date)).toBe('Drawing 2026-01-05 07.03.09')
    expect(newDrawingName({ namePrefix: 'Sketch ', nameDate: 'HH:mm' }, date)).toBe('Sketch 07-03')
    expect(newDrawingName({ namePrefix: 'a/b ', nameDate: '' }, date)).toBe('a-b')
    expect(newDrawingName({ namePrefix: '', nameDate: '' }, date)).toBe('Drawing')
    expect(newDrawingName({ namePrefix: ' .. ', nameDate: '' }, date)).toBe('Drawing')
  })

  it('names new drawings from the naming settings', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 11, 21, 5, 9) })
    const { mock } = setup({ namePrefix: 'Board ', nameDate: 'YYYYMMDD' })
    expect(await mock.api.commands.execute('excalidraw:create')).toEqual({ ok: true, value: { relPath: 'Notes/Board 20261211.excalidraw' } })
    vi.useRealTimers()
  })
})
