import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { FILE_TREE_CONTEXT_ITEM_V1, type ValleyPluginApi } from '@valley/plugin-sdk'
import { convertedPath, drawingFormat, registerConvertCommands, repointLinks } from '../src/convertCommand'
import { parseMarkdownDrawing } from '../src/markdownDrawing'
import { initRuntime } from '../src/runtime'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: vi.fn() }))

const scene = JSON.stringify({ type: 'excalidraw', version: 2, source: 'x', elements: [{ id: 't1', type: 'text', x: 0, y: 0, width: 80, height: 20, text: 'Budget plan', originalText: 'Budget plan' }], appState: { viewBackgroundColor: '#ffffff' }, files: {} })
const note = 'See ![[Plan.excalidraw|400]] and [[Boards/Plan.excalidraw#^t1|the plan]], not [[Plan.excalidraw.bak]] or [[Other.excalidraw]].\n[link](Boards/Plan.excalidraw)'

function setup(files: Record<string, string>, activePath = 'Boards/Plan.excalidraw', backlinks = ['Notes/Week.md']) {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files, activePath })
  const api = mock.api as ValleyPluginApi
  Object.assign(api.documents, { links: vi.fn(async () => ({ outgoing: [], backlinks: backlinks.map((path) => ({ target: { kind: 'file', path }, title: path })) })) })
  initRuntime(api)
  const off = registerConvertCommands(api)
  return { mock, api, off }
}

describe('converting a drawing between formats', () => {
  it('knows each format and where a drawing goes', () => {
    expect([drawingFormat('a/B.excalidraw.md'), drawingFormat('a/B.excalidraw'), drawingFormat('B.excalidraw.svg')]).toEqual(['markdown', 'excalidraw', 'excalidraw'])
    expect(convertedPath('a/B.excalidraw', 'markdown')).toBe('a/B.excalidraw.md')
    expect(convertedPath('a/B.Excalidraw.json', 'markdown')).toBe('a/B.excalidraw.md')
    expect(convertedPath('a/B.excalidraw.svg', 'markdown')).toBe('a/B.excalidraw.md')
    expect(convertedPath('a/B.excalidraw.md', 'excalidraw')).toBe('a/B.excalidraw')
    expect([convertedPath('a/B.excalidraw.md', 'markdown'), convertedPath('a/B.excalidraw', 'excalidraw'), convertedPath('a/B.md', 'markdown')]).toEqual([null, null, null])
  })

  it('points wikilinks, embeds and Markdown links at the new file, keeping anchors and aliases', () => {
    const { text, count } = repointLinks(note, 'Boards/Plan.excalidraw', 'Boards/Plan.excalidraw.md')
    expect(count).toBe(3)
    expect(text).toBe('See ![[Plan.excalidraw.md|400]] and [[Boards/Plan.excalidraw.md#^t1|the plan]], not [[Plan.excalidraw.bak]] or [[Other.excalidraw]].\n[link](Boards/Plan.excalidraw.md)')
    const back = repointLinks('[[Plan.excalidraw.md]] [[Plan.excalidraw]] [x](My%20Boards/Plan.excalidraw.md)', 'My Boards/Plan.excalidraw.md', 'My Boards/Plan.excalidraw')
    expect(back).toEqual({ text: '[[Plan.excalidraw]] [[Plan.excalidraw]] [x](My%20Boards/Plan.excalidraw)', count: 2 })
  })

  it('writes the Markdown drawing, repairs the notes, trashes the old file, opens the new one, and undo puts it all back', async () => {
    const { mock, api, off } = setup({ 'Boards/Plan.excalidraw': scene, 'Notes/Week.md': note })
    const result = await mock.api.commands.execute('excalidraw:convert')
    expect(result).toEqual({ ok: true, value: { path: 'Boards/Plan.excalidraw.md', from: 'Boards/Plan.excalidraw', links: 3, notes: ['Notes/Week.md'] } })
    const written = await api.realm.readFile('Boards/Plan.excalidraw.md')
    expect(parseMarkdownDrawing(written).scene.elements).toHaveLength(1)
    expect(written).toContain('Budget plan')
    expect(await api.realm.fileInfo('Boards/Plan.excalidraw')).toBeNull()
    expect(await api.realm.readFile('Notes/Week.md')).toContain('![[Plan.excalidraw.md|400]]')
    expect(api.workspace.openFile).toHaveBeenLastCalledWith('Boards/Plan.excalidraw.md')
    await mock.busUndo.at(-1)!.undo()
    expect(await api.realm.readFile('Boards/Plan.excalidraw')).toBe(scene)
    expect(await api.realm.fileInfo('Boards/Plan.excalidraw.md')).toBeNull()
    expect(await api.realm.readFile('Notes/Week.md')).toBe(note)
    off()
  })

  it('writes the original back on undo when it went to the system trash, which keeps no handle', async () => {
    const { mock, api, off } = setup({ 'Boards/Plan.excalidraw': scene, 'Notes/Week.md': note })
    const trash = api.realm.trashFileGuarded
    api.realm.trashFileGuarded = vi.fn(async (path, baseline) => {
      const result = await trash(path, baseline)
      return { ok: result.ok, destination: 'system' as const }
    }) as typeof api.realm.trashFileGuarded
    expect(await mock.api.commands.execute('excalidraw:convert')).toMatchObject({ ok: true })
    await mock.busUndo.at(-1)!.undo()
    expect(await api.realm.readFile('Boards/Plan.excalidraw')).toBe(scene)
    expect(await api.realm.fileInfo('Boards/Plan.excalidraw.md')).toBeNull()
    expect(await api.realm.readFile('Notes/Week.md')).toBe(note)
    off()
  })

  it('converts a Markdown drawing back to a plain file', async () => {
    const { mock, api, off } = setup({ 'Boards/Plan.excalidraw': scene }, 'Boards/Plan.excalidraw', [])
    await mock.api.commands.execute('excalidraw:convert', { to: 'markdown' })
    expect(await mock.api.commands.execute('excalidraw:convert', { path: 'Boards/Plan.excalidraw.md' })).toMatchObject({ ok: true, value: { path: 'Boards/Plan.excalidraw', links: 0 } })
    expect(JSON.parse(await api.realm.readFile('Boards/Plan.excalidraw')).elements[0].text).toBe('Budget plan')
    off()
  })

  it('refuses an occupied target, the same format, and files that are not drawings', async () => {
    const { mock, api, off } = setup({ 'Boards/Plan.excalidraw': scene, 'Boards/Plan.excalidraw.md': 'taken', 'Notes/Week.md': note })
    expect(await mock.api.commands.execute('excalidraw:convert')).toMatchObject({ ok: false })
    expect(await api.realm.readFile('Boards/Plan.excalidraw.md')).toBe('taken')
    expect(await api.realm.readFile('Boards/Plan.excalidraw')).toBe(scene)
    expect(await mock.api.commands.execute('excalidraw:convert', { to: 'excalidraw' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:convert', { path: 'Notes/Week.md' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:convert', { to: 'pdf' })).toMatchObject({ ok: false })
    off()
  })

  it('offers export and the matching conversion in the file menu of drawings only', async () => {
    const { mock, off } = setup({ 'Boards/Plan.excalidraw': scene })
    const items = mock.api.interop.extensions.providers(FILE_TREE_CONTEXT_ITEM_V1).map((entry) => entry.extension as { id: string; extensions?: string[] })
    expect(Object.fromEntries(items.map((item) => [item.id, item.extensions]))).toEqual({
      'excalidraw:export-png': ['.excalidraw.md', '.excalidraw', '.excalidraw.json', '.excalidraw.svg'],
      'excalidraw:export-svg': ['.excalidraw.md', '.excalidraw', '.excalidraw.json', '.excalidraw.svg'],
      'excalidraw:to-markdown': ['.excalidraw', '.excalidraw.json', '.excalidraw.svg'],
      'excalidraw:to-excalidraw': ['.excalidraw.md']
    })
    const toExcalidraw = mock.api.interop.extensions.providers(FILE_TREE_CONTEXT_ITEM_V1).find((entry) => (entry.extension as { id: string }).id === 'excalidraw:to-markdown')!.extension as { run(path: string): Promise<void> }
    await toExcalidraw.run('Boards/Plan.excalidraw')
    expect(await mock.api.realm.fileInfo('Boards/Plan.excalidraw.md')).not.toBeNull()
    await mock.api.realm.writeFileGuarded('Boards/Plan.excalidraw', scene, null)
    await expect(toExcalidraw.run('Boards/Plan.excalidraw')).rejects.toThrow('Boards/Plan.excalidraw.md already exists')
    off()
    expect(mock.api.interop.extensions.providers(FILE_TREE_CONTEXT_ITEM_V1)).toHaveLength(0)
  })

  it('labels the command, messages and menu items in every locale', async () => {
    for (const locale of ['en', 'de', 'es', 'fr', 'zh-CN']) {
      const catalog = (await import(`../locales/${locale}.json`)).default as Record<string, string>
      for (const key of ['excalidraw.command.convert', 'excalidraw.convert.same', 'excalidraw.convert.notDrawing', 'excalidraw.convert.exists', 'excalidraw.convert.busy', 'excalidraw.convert.changed', 'excalidraw.convert.noRestore', 'excalidraw.convert.undoLabel', 'excalidraw.fileMenu.exportPng', 'excalidraw.fileMenu.exportSvg', 'excalidraw.fileMenu.toMarkdown', 'excalidraw.fileMenu.toExcalidraw']) expect(catalog[key], `${locale} ${key}`).toBeTruthy()
      expect(catalog['excalidraw.convert.exists']).toContain('{{path}}')
    }
  })
})
