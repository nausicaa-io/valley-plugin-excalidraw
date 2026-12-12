import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { drawingOutline, outlineLabel } from '../src/drawingOutline'
import { DrawingPanel, drawingBacklinks } from '../src/DrawingPanel'
import { initRuntime } from '../src/runtime'
import { serializeMarkdownDrawing } from '../src/markdownDrawing'
import { pendingDrawingView, registerDrawingSession, notifyDrawing, type DrawingSession } from '../src/session'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn() }))

const element = (id: string, extra: Record<string, unknown>) => ({ id, version: 1, x: 0, y: 0, width: 10, height: 10, ...extra })
const scene = {
  type: 'excalidraw', version: 2,
  elements: [
    element('intro', { type: 'text', text: 'Intro', originalText: 'Intro' }),
    element('f1', { type: 'frame', name: 'Overview' }),
    element('box', { type: 'rectangle', frameId: 'f1', link: '[[Notes/Plan.md]]' }),
    element('label', { type: 'text', text: 'Boxed\nlabel', originalText: 'Boxed label', containerId: 'box' }),
    element('f2', { type: 'frame', name: '' }),
    element('inner', { type: 'text', text: 'Inside two', originalText: '\n  Inside two  \nmore', frameId: 'f2' }),
    element('web', { type: 'arrow', link: 'https://example.com/a' }),
    element('pic', { type: 'image', fileId: 'file1', customData: { realmFile: 'Pictures/Cat.png' } }),
    element('raw', { type: 'image', fileId: 'file2' }),
    element('gone', { type: 'text', text: 'Removed', isDeleted: true }),
    element('blank', { type: 'text', text: '   ' })
  ],
  appState: { viewBackgroundColor: '#fafafa' },
  files: { file1: { id: 'file1', mimeType: 'image/png', dataURL: 'data:image/png;base64,AA' }, file2: { id: 'file2', mimeType: 'image/jpeg', dataURL: 'data:image/jpeg;base64,AA' } }
}

afterEach(() => { cleanup(); vi.useRealTimers() })

function setup(open: boolean) {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { 'Board.excalidraw': JSON.stringify(scene), 'Notes/Plan.md': 'plan' } })
  const api = mock.api as ValleyPluginApi
  initRuntime(api)
  Object.assign(api.workspace, { resolveWikilink: (target: string) => target.split('#')[0] === 'Notes/Plan.md' ? 'Notes/Plan.md' : null })
  vi.spyOn(api.documents, 'links').mockResolvedValue({ outgoing: [], backlinks: [
    { target: { kind: 'file', path: 'Notes/Zeta.md' }, title: 'Zeta' }, { target: { kind: 'file', path: 'Notes/Alpha.md' }, title: 'Alpha' },
    { target: { kind: 'file', path: 'Notes/Alpha.md' }, title: 'Alpha' }, { target: { kind: 'file', path: 'Board.excalidraw' }, title: 'Board' }] })
  const openFile = vi.spyOn(api.workspace, 'openFile').mockImplementation(() => {})
  const openLink = vi.spyOn(api.links, 'open').mockResolvedValue({ handled: true } as never)
  const reveal = vi.fn(() => true), exportDialog = vi.fn()
  let selected: string[] = []
  const session = { get: () => ({ revision: JSON.stringify(scene), scene, view: { selectedIds: selected, scrollX: 0, scrollY: 0, zoom: 1, readOnly: false }, error: '' }), commit: vi.fn(), restore: vi.fn(), reveal, exportDialog } as unknown as DrawingSession
  const off = open ? registerDrawingSession('Board.excalidraw', session) : () => {}
  return { api, openFile, openLink, reveal, exportDialog, off, select: (ids: string[]) => { selected = ids } }
}

describe('the Excalidraw tab beside Info', () => {
  it('outlines frames with the text inside them, then loose text, links and images', () => {
    const outline = drawingOutline(scene.elements, scene.files)
    expect(outline.frames).toEqual([
      { id: 'f1', label: 'Overview', named: true, items: [{ id: 'label', label: 'Boxed label' }] },
      { id: 'f2', label: '', named: false, items: [{ id: 'inner', label: 'Inside two' }] }])
    expect(outline.loose).toEqual([{ id: 'intro', label: 'Intro' }])
    expect(outline.links).toEqual([{ id: 'box', label: '[[Notes/Plan.md]]', link: '[[Notes/Plan.md]]' }, { id: 'web', label: 'https://example.com/a', link: 'https://example.com/a' }])
    expect(outline.images).toEqual([{ id: 'pic', label: 'Cat.png', mimeType: 'image/png', realmFile: 'Pictures/Cat.png' }, { id: 'raw', label: '', mimeType: 'image/jpeg', realmFile: null }])
    expect(outlineLabel('x'.repeat(100))).toHaveLength(80)
    expect(drawingOutline([null, 3, { type: 'text' }])).toEqual({ frames: [], loose: [], links: [], images: [] })
  })

  it('lists each linking note once, alphabetically, never the drawing itself', async () => {
    const { api } = setup(false)
    expect(await drawingBacklinks(api, 'Board.excalidraw')).toEqual([{ path: 'Notes/Alpha.md', title: 'Alpha' }, { path: 'Notes/Zeta.md', title: 'Zeta' }])
  })

  it('shows the open drawing, selects and frames what is clicked, follows links and exports', async () => {
    const { api, openFile, openLink, reveal, exportDialog, off, select } = setup(true)
    const view = render(<DrawingPanel path="Board.excalidraw" pluginApi={api} />)
    await act(async () => {})
    expect(view.getByTestId('excalidraw-panel').textContent).toContain('Overview')
    expect(view.getByText('Frame 2')).toBeTruthy()
    expect(view.getAllByText('1 text')).toHaveLength(2)
    fireEvent.click(view.getByTestId('excalidraw-outline-label'))
    expect(reveal).toHaveBeenLastCalledWith(['label'])
    fireEvent.click(view.getByTestId('excalidraw-outline-f2'))
    expect(reveal).toHaveBeenLastCalledWith(['f2'])
    fireEvent.click(view.getByTestId('excalidraw-link-web'))
    expect(openLink).toHaveBeenCalledWith('https://example.com/a')
    fireEvent.click(view.getByTestId('excalidraw-link-box'))
    expect(openFile).toHaveBeenLastCalledWith('Notes/Plan.md', undefined)
    fireEvent.click(view.getAllByText('Show in drawing')[0])
    expect(reveal).toHaveBeenLastCalledWith(['box'])
    expect(view.getByTestId('excalidraw-backlink-Notes/Alpha.md').textContent).toContain('Alpha')
    fireEvent.click(view.getByTestId('excalidraw-backlink-Notes/Zeta.md'))
    expect(openFile).toHaveBeenLastCalledWith('Notes/Zeta.md')
    expect(view.getByTestId('excalidraw-image-pic').textContent).toContain('Pictures/Cat.png')
    fireEvent.click(view.getByText('Open file'))
    expect(openFile).toHaveBeenLastCalledWith('Pictures/Cat.png')
    fireEvent.click(view.getByTestId('excalidraw-panel-export'))
    expect(exportDialog).toHaveBeenCalledTimes(1)
    vi.useFakeTimers()
    select(['box', 'web'])
    notifyDrawing(); notifyDrawing(); notifyDrawing()
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(view.getByText('#fafafa').closest('dl')!.textContent).toContain('2')
    off()
  })

  it('reads a drawing that is not open from its file and opens it with the clicked element selected', async () => {
    const { api, openFile, reveal } = setup(false)
    const view = render(<DrawingPanel path="Board.excalidraw" pluginApi={api} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    expect(view.getByTestId('excalidraw-panel').textContent).toContain('Overview')
    expect(view.queryByTestId('excalidraw-panel-export')).toBeNull()
    fireEvent.click(view.getByTestId('excalidraw-outline-intro'))
    expect(reveal).not.toHaveBeenCalled()
    expect(pendingDrawingView('Board.excalidraw')).toEqual({ selectedIds: ['intro'] })
    expect(openFile).toHaveBeenLastCalledWith('Board.excalidraw')
  })

  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 320)) })
  const markdownBoard = () => serializeMarkdownDrawing(scene as never, '---\nstatus: draft\n---\nAbove the data.\n', { compress: false })

  it('lists and edits the frontmatter of a Markdown drawing that is not open', async () => {
    const { api } = setup(false)
    await api.realm.writeFile('Board.excalidraw.md', markdownBoard())
    const view = render(<DrawingPanel path="Board.excalidraw.md" pluginApi={api} />)
    await settle()
    const list = view.getByTestId('excalidraw-properties')
    const names = () => [...list.querySelectorAll<HTMLInputElement>('input')].map((input) => input.value)
    expect(names()).toEqual(['excalidraw-plugin', 'status', 'tags'])
    // The marker that makes the note a drawing cannot be renamed or removed.
    expect(view.getByTestId('excalidraw-property-excalidraw-plugin').querySelector('input')!.disabled).toBe(true)
    expect(view.getByTestId('excalidraw-property-excalidraw-plugin').querySelector('button')).toBeNull()
    // The name column is as wide as the longest name (capped at 45 % by the stylesheet), and each name carries its tooltip.
    expect(list.style.getPropertyValue('--excalidraw-key-width')).toBe('calc(17ch + 10px)')
    expect(view.getByTestId('excalidraw-property-excalidraw-plugin').querySelector('input')!.title).toBe('excalidraw-plugin')
    expect(view.container.querySelector('style')!.textContent).toContain('minmax(74px, min(var(--excalidraw-key-width, 32%), 45%))')
    const read = async () => (await api.realm.readFileBaseline('Board.excalidraw.md'))!.content

    const status = view.getByTestId('excalidraw-property-status').querySelector('textarea')!
    fireEvent.change(status, { target: { value: 'final' } })
    fireEvent.blur(status)
    await settle()
    expect(await read()).toContain('\nstatus: final\n')
    expect(await read()).toContain('Above the data.')

    fireEvent.click(view.getByTestId('excalidraw-property-add'))
    const fresh = view.getByTestId('excalidraw-property-new')
    fireEvent.change(fresh.querySelector('input')!, { target: { value: 'status' } })
    fireEvent.blur(fresh.querySelector('input')!)
    await settle()
    expect(view.getByRole('alert').textContent).toContain('status')
    // Name, then value: moving inside the row saves nothing yet, leaving it saves both.
    fireEvent.change(fresh.querySelector('input')!, { target: { value: 'owner' } })
    fireEvent.blur(fresh.querySelector('input')!, { relatedTarget: fresh.querySelector('textarea') })
    await settle()
    expect(names()).toEqual(['excalidraw-plugin', 'status', 'tags', 'owner'])
    expect(await read()).not.toContain('owner')
    fireEvent.change(fresh.querySelector('textarea')!, { target: { value: 'Team A' } })
    fireEvent.blur(fresh.querySelector('textarea')!)
    await settle()
    expect(await read()).toContain('\nowner: Team A\n')
    expect(names()).toEqual(['excalidraw-plugin', 'status', 'tags', 'owner'])
    expect(view.queryByRole('alert')).toBeNull()

    fireEvent.click(view.getByTestId('excalidraw-property-status').querySelector('button')!)
    await settle()
    expect(names()).toEqual(['excalidraw-plugin', 'tags', 'owner'])
    const content = await read()
    expect(content.split('---')[1]).toBe('\nexcalidraw-plugin: parsed\ntags: [excalidraw]\nowner: Team A\n')
    // The drawing itself is untouched.
    expect(content.slice(content.indexOf('Above the data.'))).toBe(markdownBoard().slice(markdownBoard().indexOf('Above the data.')))
  })

  it('hands a frontmatter edit of an open drawing to its editor, which saves it with the canvas', async () => {
    const { api, off } = setup(false)
    await api.realm.writeFile('Board.excalidraw.md', markdownBoard())
    const frontmatter = vi.fn(async (edit: (content: string) => string) => { await api.realm.writeFile('Board.excalidraw.md', edit(markdownBoard())) })
    const offOpen = registerDrawingSession('Board.excalidraw.md', { get: () => ({ revision: JSON.stringify(scene), scene, view: { selectedIds: [], scrollX: 0, scrollY: 0, zoom: 1, readOnly: false }, error: '' }), commit: vi.fn(), restore: vi.fn(), frontmatter } as unknown as DrawingSession)
    const writeGuarded = vi.spyOn(api.realm, 'writeFileGuarded')
    const view = render(<DrawingPanel path="Board.excalidraw.md" pluginApi={api} />)
    await settle()
    const status = view.getByTestId('excalidraw-property-status').querySelector('textarea')!
    fireEvent.change(status, { target: { value: 'review' } })
    fireEvent.keyDown(status, { key: 'Enter' })
    fireEvent.blur(status)
    await settle()
    expect(frontmatter).toHaveBeenCalledTimes(1)
    expect(writeGuarded).not.toHaveBeenCalled()
    expect((await api.realm.readFileBaseline('Board.excalidraw.md'))!.content).toContain('\nstatus: review\n')
    offOpen(); off()
  })

  it('shows no frontmatter for a plain drawing file', async () => {
    const { api } = setup(false)
    const view = render(<DrawingPanel path="Board.excalidraw" pluginApi={api} />)
    await settle()
    expect(view.queryByTestId('excalidraw-properties')).toBeNull()
  })
})
