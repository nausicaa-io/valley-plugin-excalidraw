import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { FILE_TREE_CONTEXT_ITEM_V1, NEW_TAB_ENTRY_V1 } from '@valley/plugin-sdk'
import { render, fireEvent } from '@testing-library/react'
import type { ReactElement } from 'react'
import { registerExcalidrawCommands } from '../src/commands'
import { linkTarget, registerEmbedCommands } from '../src/embedCommands'
import { forgetRecentDrawings, noteDrawingEdited } from '../src/recentDrawings'
import { initRuntime } from '../src/runtime'
import config from '../config.json'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn() }))

type Entry = { relPath: string; title: string; mtimeMs?: number }

function setup(options: { files?: Record<string, string>; activePath?: string; editor?: { path: string; text: string; readOnly?: boolean } | null; entries?: Entry[]; settings?: Record<string, unknown> } = {}) {
  const entries = options.entries ?? []
  const mock = createMockValleyApi({
    manifest: { id: 'excalidraw' }, settings: { namePrefix: 'Untitled', nameDate: '', ...(options.settings ?? {}) }, files: options.files ?? {}, activePath: options.activePath ?? 'Notes/Today.md',
    indexEntries: entries as never,
    ...(options.editor === null ? {} : { markdownEditor: options.editor ?? { path: 'Notes/Today.md', text: 'Intro\n' } })
  })
  const api = mock.api as ValleyPluginApi
  // The host's rule: title, file name, path or path without extension; an explicit extension must match the file name (or path) exactly.
  Object.assign(api.workspace, { resolveWikilink: (target: string) => {
    const wanted = target.split('#')[0].trim().toLowerCase()
    const keys = (path: string) => [path.split('/').pop()!.replace(/\.md$/i, ''), path.split('/').pop()!, path, path.replace(/\.[^./]+$/, '')].map((key) => key.toLowerCase())
    const hits = entries.map((item) => item.relPath).filter((path) => keys(path).includes(wanted))
    if (/\.[^./]+$/.test(wanted)) return hits.find((path) => (wanted.includes('/') ? path : path.split('/').pop())!.toLowerCase() === wanted) ?? null
    return hits[0] ?? null
  } })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') } })
  Object.assign(api.backend, { call: vi.fn(async () => ({ path: 'ok' })) })
  Object.assign(api.index, { observe: vi.fn(async (scope: { pathPrefix?: string }) => ({
    read: async () => ({ status: 'ready', version: null, count: 0, reset: false, missing: [], next: null, entries: entries.filter((entry) => !scope.pathPrefix || entry.relPath.startsWith(scope.pathPrefix)).map(({ relPath, mtimeMs }) => ({ relPath, mtimeMs })) }),
    dispose: async () => {}
  })) })
  initRuntime(api)
  registerExcalidrawCommands(api)
  const off = registerEmbedCommands(api)
  return { mock, api, off }
}

const entry = (relPath: string, mtimeMs = 0): Entry => ({ relPath, title: relPath.slice(relPath.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), mtimeMs })

beforeEach(() => forgetRecentDrawings())

describe('embed links', () => {
  it('use one form: the file name with its whole extension, the realm path only when another file answers to the name', () => {
    const { api } = setup({ entries: [entry('Art/Sketch.excalidraw.md'), entry('A/Map.excalidraw'), entry('B/Map.excalidraw')] })
    expect(linkTarget(api, 'Art/Sketch.excalidraw.md')).toBe('Sketch.excalidraw.md')
    expect(linkTarget(api, 'A/Map.excalidraw')).toBe('Map.excalidraw')
    expect(linkTarget(api, 'B/Map.excalidraw')).toBe('B/Map.excalidraw')
    expect(linkTarget(api, 'Unindexed/New.excalidraw.md')).toBe('New.excalidraw.md')
    Object.assign(api.workspace, { resolveWikilink: () => { throw new Error('index closed') } })
    expect(linkTarget(api, 'Art/Sketch.excalidraw.md')).toBe('Art/Sketch.excalidraw.md')
  })
})

describe('creating drawings in a chosen place', () => {
  it('opens a new drawing in a new tab or to the right, undoably', async () => {
    const { mock } = setup()
    expect(await mock.api.commands.execute('excalidraw:create-new-tab')).toEqual({ ok: true, value: { relPath: 'Notes/Untitled.excalidraw.md' } })
    expect(mock.api.workspace.openFile).toHaveBeenLastCalledWith('Notes/Untitled.excalidraw.md', undefined, { newTab: true })
    expect(await mock.api.commands.execute('excalidraw:create-right')).toEqual({ ok: true, value: { relPath: 'Notes/Untitled 2.excalidraw.md' } })
    expect(mock.api.workspace.openFile).toHaveBeenLastCalledWith('Notes/Untitled 2.excalidraw.md', undefined, { split: 'right' })
    await mock.busUndo.at(-1)!.undo()
    expect(await mock.api.realm.stat('Notes/Untitled 2.excalidraw.md')).toBeNull()
  })

  it('creates a drawing, embeds it at the caret and opens it to the right', async () => {
    const { mock } = setup({ settings: { newDrawingFormat: '.excalidraw.md' } })
    const result = await mock.api.commands.execute('excalidraw:create-embed')
    expect(result).toEqual({ ok: true, value: { path: 'Notes/Untitled.excalidraw.md', text: '![[Untitled.excalidraw.md]]' } })
    expect(mock.markdownEditor?.text).toBe('Intro\n![[Untitled.excalidraw.md]]')
    expect(mock.api.workspace.insertMarkdown).toHaveBeenLastCalledWith('![[Untitled.excalidraw.md]]', { block: true })
    expect(mock.api.workspace.openFile).toHaveBeenLastCalledWith('Notes/Untitled.excalidraw.md', undefined, { split: 'right' })
    expect(await mock.api.realm.stat('Notes/Untitled.excalidraw.md')).not.toBeNull()
  })

  it('removes the new drawing again when the note refuses the embed', async () => {
    const { mock } = setup({ editor: { path: 'Notes/Today.md', text: '', readOnly: true } })
    const result = await mock.api.commands.execute('excalidraw:create-embed')
    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain('read-only')
    expect(await mock.api.realm.stat('Notes/Untitled.excalidraw.md')).toBeNull()
    expect(mock.api.workspace.openFile).not.toHaveBeenCalled()
  })

  it('refuses to embed when no Markdown note is active', async () => {
    const { mock } = setup({ activePath: 'Art/Sketch.excalidraw', editor: null })
    const result = await mock.api.commands.execute('excalidraw:create-embed')
    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain('Markdown note')
  })
})

describe('embedding existing drawings', () => {
  it('embeds a named drawing without asking', async () => {
    const { mock } = setup({ entries: [entry('Art/Sketch.excalidraw', 5)] })
    expect(await mock.api.commands.execute('excalidraw:embed', { path: 'Art/Sketch.excalidraw' })).toEqual({ ok: true, value: { path: 'Art/Sketch.excalidraw', text: '![[Sketch.excalidraw]]' } })
    expect(mock.markdownInsertions).toEqual([{ path: 'Notes/Today.md', text: '![[Sketch.excalidraw]]' }])
    expect(mock.api.workspace.insertMarkdown).toHaveBeenLastCalledWith('![[Sketch.excalidraw]]', { block: true })
  })

  it('writes the same link form from every embed command', async () => {
    const { mock } = setup({ activePath: 'Notes/Today.md', entries: [entry('Art/Sketch.excalidraw.md', 9)] })
    const embed = await mock.api.commands.execute('excalidraw:embed', { path: 'Art/Sketch.excalidraw.md' })
    const last = await mock.api.commands.execute('excalidraw:embed-last')
    const copy = await mock.api.commands.execute('excalidraw:copy-embed-link', { path: 'Art/Sketch.excalidraw.md' })
    expect([embed, last, copy].map((result) => (result as { value: { text: string } }).value.text)).toEqual(Array(3).fill('![[Sketch.excalidraw.md]]'))
  })

  it('lets the user pick a drawing, newest first, filtered by typing', async () => {
    const { mock } = setup({ entries: [entry('Art/Old.excalidraw', 1), entry('Art/New.excalidraw.md', 9), entry('Notes/Plain.md', 20)] })
    const running = mock.api.commands.execute('excalidraw:embed')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const view = render(mock.popovers[0].node as ReactElement)
    expect([...view.container.querySelectorAll('.excalidraw-picker-name')].map((node) => node.textContent)).toEqual(['New.excalidraw.md', 'Old.excalidraw'])
    const input = view.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'old' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await running).toEqual({ ok: true, value: { path: 'Art/Old.excalidraw', text: '![[Old.excalidraw]]' } })
  })

  it('reports a dismissed picker as cancelled', async () => {
    const { mock } = setup({ entries: [entry('Art/Old.excalidraw', 1)] })
    const running = mock.api.commands.execute('excalidraw:embed')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    mock.popovers[0].close()
    expect(await running).toMatchObject({ ok: false })
    expect(mock.markdownInsertions).toEqual([])
  })

  it('embeds the drawing saved last in this session, else the newest in the realm', async () => {
    const { mock } = setup({ entries: [entry('Art/A.excalidraw', 1), entry('Art/B.excalidraw', 9)] })
    expect(await mock.api.commands.execute('excalidraw:embed-last')).toMatchObject({ ok: true, value: { path: 'Art/B.excalidraw' } })
    noteDrawingEdited('Art/A.excalidraw')
    noteDrawingEdited('Art/Gone.excalidraw')
    expect(await mock.api.commands.execute('excalidraw:embed-last')).toMatchObject({ ok: true, value: { path: 'Art/A.excalidraw' } })
  })

  it('counts a drawing just made by create-embed or create as the most recent, before the index has it', async () => {
    const { mock } = setup({ entries: [entry('Art/Old.excalidraw', 99)] })
    const made = await mock.api.commands.execute('excalidraw:create-embed')
    expect(made).toMatchObject({ ok: true })
    const path = (made as { value: { path: string } }).value.path
    expect(await mock.api.commands.execute('excalidraw:embed-last')).toMatchObject({ ok: true, value: { path } })
    const tab = await mock.api.commands.execute('excalidraw:create-new-tab')
    const relPath = (tab as { value: { relPath: string } }).value.relPath
    expect(relPath).not.toBe(path)
    expect(await mock.api.commands.execute('excalidraw:embed-last')).toMatchObject({ ok: true, value: { path: relPath } })
  })

  it('copies the embed link of the active drawing', async () => {
    const { mock } = setup({ activePath: 'Art/Sketch.excalidraw.md', entries: [entry('Art/Sketch.excalidraw.md')] })
    expect(await mock.api.commands.execute('excalidraw:copy-embed-link')).toEqual({ ok: true, value: { path: 'Art/Sketch.excalidraw.md', text: '![[Sketch.excalidraw.md]]' } })
    expect(mock.api.ui.writeClipboardText).toHaveBeenCalledWith('![[Sketch.excalidraw.md]]')
    const { mock: other } = setup({ activePath: 'Notes/Today.md' })
    expect(await other.api.commands.execute('excalidraw:copy-embed-link')).toMatchObject({ ok: false })
  })
})

describe('New Tab and Files entries', () => {
  it('are declared and run the create commands', async () => {
    expect(config.provides.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([NEW_TAB_ENTRY_V1.id, FILE_TREE_CONTEXT_ITEM_V1.id]))
    const { mock, off } = setup({ files: { 'Projects/Plan.md': '# Plan' } })
    const [tab] = mock.api.interop.extensions.providers(NEW_TAB_ENTRY_V1)
    expect(tab.extension).toMatchObject({ id: 'excalidraw:create', labelKey: 'excalidraw.newTab.create', hotkeyCommand: 'create' })
    await tab.extension.run({ newTab: true })
    expect(mock.api.workspace.openFile).toHaveBeenLastCalledWith('Notes/Untitled.excalidraw.md', undefined, { newTab: true })
    const [item] = mock.api.interop.extensions.providers(FILE_TREE_CONTEXT_ITEM_V1)
    expect(item.extension).toMatchObject({ directories: true })
    await item.extension.run('Projects/Plan.md')
    expect(await mock.api.realm.stat('Projects/Untitled.excalidraw.md')).not.toBeNull()
    await item.extension.run('Projects/Sub')
    expect(await mock.api.realm.stat('Projects/Sub/Untitled.excalidraw.md')).not.toBeNull()
    off()
    expect(mock.api.interop.extensions.providers(NEW_TAB_ENTRY_V1)).toEqual([])
  })
})
