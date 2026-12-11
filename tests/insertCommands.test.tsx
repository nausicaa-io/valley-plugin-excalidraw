import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { render, fireEvent } from '@testing-library/react'
import type { ReactElement } from 'react'
import { isPicturePath, registerInsertCommands } from '../src/insertCommands'
import { initRuntime } from '../src/runtime'
import { showsAsNote } from '../src/RealmEmbed'
import { registerDrawingSession } from '../src/session'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: vi.fn() }))

function setup(paths: [string, number][], activePath = 'Art/Board.excalidraw') {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: Object.fromEntries(paths.map(([path]) => [path, 'x'])), activePath, indexEntries: [] as never })
  const api = mock.api as ValleyPluginApi
  Object.assign(api.index, { observe: vi.fn(async () => ({
    read: async () => ({ status: 'ready', version: null, count: paths.length, reset: false, missing: [], next: null, entries: paths.map(([relPath, mtimeMs]) => ({ relPath, mtimeMs })) }),
    dispose: async () => {}
  })) })
  initRuntime(api)
  const insertRealmFile = vi.fn(async () => {})
  const offSession = registerDrawingSession(activePath, { insertRealmFile } as never)
  const off = registerInsertCommands(api)
  return { mock, insertRealmFile, off: () => { off(); offSession() } }
}

describe('inserting realm files into a drawing', () => {
  it('knows which files can be pictures', () => {
    expect(['a.png', 'b.JPG', 'c.svg', 'd.webp', 'e.excalidraw.md', 'f.excalidraw'].every(isPicturePath)).toBe(true)
    expect(['g.md', 'h.pdf', 'i.excalidraw.json.bak'].some(isPicturePath)).toBe(false)
  })

  it('shows notes and text files as rendered notes and everything else through the file preview', () => {
    expect(['Notes/Plan.md', 'a.TXT', 'b.markdown'].every(showsAsNote)).toBe(true)
    expect(['Art/Inner.excalidraw.md', 'Docs/Paper.pdf', 'Pictures/Map.png', 'Data/table.csv'].some(showsAsNote)).toBe(false)
  })

  it('inserts a named image or drawing as a picture and any named file as an embedded preview', async () => {
    const { mock, insertRealmFile, off } = setup([['Pictures/Map.png', 1], ['Notes/Plan.md', 2], ['Art/Inner.excalidraw.md', 3]])
    expect(await mock.api.commands.execute('excalidraw:insert-picture', { path: 'Pictures/Map.png' })).toEqual({ ok: true, value: { path: 'Pictures/Map.png', into: 'Art/Board.excalidraw' } })
    expect(insertRealmFile).toHaveBeenLastCalledWith('Pictures/Map.png', 'image')
    expect(await mock.api.commands.execute('excalidraw:insert-picture', { path: 'Art/Inner.excalidraw.md' })).toMatchObject({ ok: true })
    expect(await mock.api.commands.execute('excalidraw:insert-file', { path: 'Notes/Plan.md' })).toMatchObject({ ok: true, value: { path: 'Notes/Plan.md' } })
    expect(insertRealmFile).toHaveBeenLastCalledWith('Notes/Plan.md', 'embed')
    off()
  })

  it('refuses notes as pictures, the drawing itself, missing files and bad paths', async () => {
    const { mock, insertRealmFile, off } = setup([['Notes/Plan.md', 1]])
    expect(await mock.api.commands.execute('excalidraw:insert-picture', { path: 'Notes/Plan.md' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-file', { path: 'Art/Board.excalidraw' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-file', { path: 'Notes/Gone.md' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-file', { path: '../outside.md' })).toMatchObject({ ok: false })
    expect(insertRealmFile).not.toHaveBeenCalled()
    off()
  })

  it('needs an open drawing', async () => {
    const { mock, off } = setup([['Pictures/Map.png', 1]], 'Notes/Today.md')
    expect(await mock.api.commands.execute('excalidraw:insert-picture', { path: 'Pictures/Map.png' })).toMatchObject({ ok: false })
    off()
  })

  it('offers pictures newest first in a picker, without the drawing itself, and reports a dismissed picker', async () => {
    const { mock, insertRealmFile, off } = setup([['Pictures/Old.png', 1], ['Notes/Plan.md', 9], ['Art/Board.excalidraw', 8], ['Art/Inner.excalidraw.md', 5]])
    const running = mock.api.commands.execute('excalidraw:insert-picture')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const view = render(mock.popovers[0].node as ReactElement)
    expect([...view.container.querySelectorAll('.excalidraw-picker-name')].map((node) => node.textContent)).toEqual(['Inner.excalidraw.md', 'Old.png'])
    const input = view.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'old' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await running).toMatchObject({ ok: true, value: { path: 'Pictures/Old.png' } })
    expect(insertRealmFile).toHaveBeenLastCalledWith('Pictures/Old.png', 'image')
    view.unmount()
    const files = mock.api.commands.execute('excalidraw:insert-file')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(2))
    const second = render(mock.popovers[1].node as ReactElement)
    expect([...second.container.querySelectorAll('.excalidraw-picker-name')].map((node) => node.textContent)).toEqual(['Plan.md', 'Inner.excalidraw.md', 'Old.png'])
    mock.popovers[1].close()
    expect(await files).toMatchObject({ ok: false })
    off()
  })

  it('labels both commands in every locale', async () => {
    for (const locale of ['en', 'de', 'es', 'fr', 'zh-CN']) {
      const catalog = (await import(`../locales/${locale}.json`)).default as Record<string, string>
      for (const key of ['excalidraw.command.insert.picture', 'excalidraw.command.insert.file', 'excalidraw.insert.pickPicture', 'excalidraw.insert.missing']) expect(catalog[key], `${locale} ${key}`).toBeTruthy()
    }
  })
})
