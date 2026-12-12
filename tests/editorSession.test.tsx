import * as React from 'react'
import v8 from 'node:v8'
import { runInNewContext } from 'node:vm'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { MountedPluginView, PluginEditorProvider } from '@valley/plugin-sdk'
import { initRuntime } from '../src/runtime'
import { drawingDraft, drawingSession, registerDrawingSession, restoreDrawingView, saveDrawingDraft, subscribeDrawing } from '../src/session'
import { updateDrawing } from '../src/commands'
import { frontmatterProperties, parseMarkdownDrawing, serializeMarkdownDrawing, setFrontmatterProperty } from '../src/markdownDrawing'
import type { EditorHandle, MountOptions, RawScene } from '../src/island'
import ExcalidrawEditor from '../src/ExcalidrawEditor'
import { registerExcalidrawFence } from '../src/fence'
import { forgetRecentDrawings, recentlyEditedDrawings } from '../src/recentDrawings'
import { VIEWS_FILE, flushViews, forgetViewMemory } from '../src/viewMemory'

const island = vi.hoisted(() => ({ mount: vi.fn(), preview: vi.fn(), decode: vi.fn(), encode: vi.fn(), exportImage: vi.fn() }))
vi.mock('../src/island', () => ({ mountEditor: island.mount, renderPreviewSvg: island.preview, decodeDrawingSvg: island.decode, encodeDrawingSvg: island.encode, renderExportImage: island.exportImage }))

const svgContent = (scene: RawScene) => `<svg data-scene="${encodeURIComponent(JSON.stringify(scene))}"></svg>`

const original = { elements: [{ id: 'shape', type: 'rectangle', x: 0, y: 0, width: 100, height: 50 }], appState: { viewBackgroundColor: '#ffffff' }, files: {} }
let live: RawScene
let view: ReturnType<EditorHandle['getView']>
let options: MountOptions
let handle: EditorHandle

beforeEach(() => {
  island.decode.mockReset().mockImplementation(async (content: string) => JSON.parse(decodeURIComponent(/data-scene="([^"]+)"/.exec(content)![1])))
  island.encode.mockReset().mockImplementation(async (scene: RawScene) => svgContent(scene))
  live = original
  view = { selectedIds: [], scrollX: 0, scrollY: 0, zoom: 1, readOnly: false }
  handle = { serialize: () => JSON.stringify(live), getView: () => view, restoreView: vi.fn((next) => { view = { ...view, ...next } }), fitToContent: vi.fn(), keepContentInView: vi.fn(), revealElements: vi.fn(() => true), updateScene: vi.fn((scene) => { live = { ...live, ...scene }; options.onChange() }), setLanguage: vi.fn(), setTheme: vi.fn(), unmount: vi.fn() }
  island.mount.mockImplementation(async (_host, next: MountOptions) => { options = next; live = next.initialData; return handle })
})

describe('drawing embed lifecycle', () => {
  async function mountFence() {
    const mock = setup()
    let reveal = () => {}
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { reveal = () => callback([{ isIntersecting: true }]) }
      observe() {}
      disconnect() {}
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    vi.spyOn(mock.api.ui, 'renderReact').mockImplementation((element, node) => {
      const mounted = render(node, { container: element })
      return () => mounted.unmount()
    })
    const unregister = registerExcalidrawFence()
    const unmount = mock.codeBlockRenderers.get('excalidraw')!('file: [[Board.excalidraw]]', host, { path: 'Observation.md', meta: null })
    await act(async () => { reveal() })
    return { mock, host, dispose: () => { if (unmount) unmount(); unregister(); host.remove(); vi.unstubAllGlobals() } }
  }

  it('replaces its loading hint with a static drawing and unmounts without removing React-owned nodes', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    island.preview.mockResolvedValueOnce(svg)
    const { mock, host, dispose } = await mountFence()
    try {
      await waitFor(() => expect(host.querySelector('svg')).not.toBeNull())
      const rendered = host.querySelector('svg')!
      expect(rendered).not.toBe(svg)
      expect(host.querySelector('.excalidraw-fence-hint')).toBeNull()
      expect(rendered.parentElement?.hidden).toBe(false)
      fireEvent.click(rendered)
      fireEvent.click(rendered, { metaKey: true })
      expect(mock.api.workspace.openFile).toHaveBeenLastCalledWith('Board.excalidraw', undefined, { newTab: true })
      expect(mock.api.workspace.openFile).toHaveBeenCalledWith('Board.excalidraw', undefined, { newTab: false })
    } finally { dispose() }
    expect(svg.isConnected).toBe(false)
  })

  it('renders its own translated error when a preview cannot load', async () => {
    // Every attempt fails: the first try and both retries (see drawingPreviewRetry.test.tsx).
    island.preview.mockRejectedValueOnce(new Error('Unavailable drawing runtime')).mockRejectedValueOnce(new Error('Unavailable drawing runtime')).mockRejectedValueOnce(new Error('Unavailable drawing runtime'))
    const { host, dispose } = await mountFence()
    try {
      await waitFor(() => expect(host.textContent).toContain('Could not load this drawing.'), { timeout: 8_000 })
      expect(host.querySelector('svg')).toBeNull()
    } finally { dispose() }
  }, 12_000)

  it('refreshes only its changed drawing and retains its originating navigation API', async () => {
    island.preview.mockImplementation(async (scene: RawScene) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('aria-label', (scene.elements?.[0] as { id: string }).id)
      return svg
    })
    const { mock, host, dispose } = await mountFence()
    try {
      await waitFor(() => expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('shape'))
      const read = vi.spyOn(mock.api.realm, 'readFile')
      act(() => mock.emitRealmChanged({ changes: [{ relPath: 'Other.md', kind: 'change' }] }))
      expect(read).not.toHaveBeenCalled()
      read.mockResolvedValueOnce(JSON.stringify({ ...original, elements: [{ ...original.elements[0], id: 'new' }] }))
      act(() => mock.emitRealmChanged({ changes: [{ relPath: 'Board.excalidraw', kind: 'change' }] }))
      await waitFor(() => expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('new'))
      expect(read).toHaveBeenCalledTimes(1)
      const replacement = setup()
      fireEvent.click(host.querySelector('svg')!)
      expect(mock.api.workspace.openFile).toHaveBeenCalledWith('Board.excalidraw', undefined, { newTab: false })
      expect(replacement.api.workspace.openFile).not.toHaveBeenCalled()
    } finally { dispose() }
  })
})

function setup() {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { 'Board.excalidraw': JSON.stringify(original) } })
  initRuntime(mock.api)
  return mock
}

describe('drawings that do not load cleanly', () => {
  it('opens the readable elements, says how many were left out and leaves the file alone until an edit', async () => {
    const broken = JSON.stringify({ type: 'excalidraw', elements: [...original.elements, { id: 'hex', type: 'hexagon', x: 0, y: 0 }, { type: 'text', x: 1, y: 1 }] })
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { 'Broken.excalidraw': broken } })
    initRuntime(mock.api)
    render(<ExcalidrawEditor relPath="Broken.excalidraw" />)
    await waitFor(() => expect(island.mount).toHaveBeenCalled())
    expect(options.initialData).toMatchObject({ elements: [{ id: 'shape' }] })
    expect(options.initialData.elements).toHaveLength(1)
    const notice = await screen.findByRole('status')
    expect(notice.textContent).toContain('left out (2)')
    expect(screen.queryByText('Retry save')).toBeNull()
    fireEvent.click(screen.getByText('OK'))
    expect(screen.queryByRole('status')).toBeNull()
    expect(await mock.api.realm.readFile('Broken.excalidraw')).toBe(broken)
  })

  it('shows a file that is not a drawing with its text, the default app and another read, never a save', async () => {
    const truncated = '{\n  "type": "excalidraw",\n  "elements": [\n    { "id": "a", "type": "text", "x"'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { 'Cut.excalidraw': truncated } })
    initRuntime(mock.api)
    island.mount.mockClear()
    render(<ExcalidrawEditor relPath="Cut.excalidraw" />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Invalid Excalidraw drawing')
    expect(alert.textContent).toContain('line 4')
    expect(screen.queryByText('Retry save')).toBeNull()
    expect(island.mount).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText("Show the file's text"))
    expect(alert.querySelector('pre')?.textContent).toContain('"type": "excalidraw"')
    expect(alert.querySelector('.excalidraw-load-error-mark')?.textContent).toContain('"x"')
    fireEvent.click(screen.getByText('Open in the default app'))
    expect(mock.osFileActions).toEqual([{ action: 'openWithDefaultApp', relPath: 'Cut.excalidraw' }])
    await mock.api.realm.writeFile('Cut.excalidraw', JSON.stringify(original))
    fireEvent.click(screen.getByText('Reload from disk'))
    await waitFor(() => expect(island.mount).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await mock.api.realm.readFile('Cut.excalidraw')).toBe(JSON.stringify(original))
  })
})

describe('where a drawing opens', () => {
  it('fits a drawing it has never shown, then reopens it where the user left it, without touching the file', async () => {
    const mock = setup()
    forgetViewMemory(mock.api)
    const first = render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(handle.fitToContent).toHaveBeenCalledTimes(1))
    expect(handle.restoreView).not.toHaveBeenCalledWith(expect.objectContaining({ zoom: expect.any(Number) }))
    act(() => { options.onViewport?.({ scrollX: -120, scrollY: 40, zoom: 0.5 }) })
    first.unmount()
    await flushViews(mock.api)
    expect(JSON.parse(await mock.api.data.files.readText(VIEWS_FILE) ?? '{}').views['Board.excalidraw']).toMatchObject({ scrollX: -120, scrollY: 40, zoom: 0.5 })
    expect(await mock.api.realm.readFile('Board.excalidraw')).toBe(JSON.stringify(original))
    forgetViewMemory(mock.api)
    vi.mocked(handle.fitToContent).mockClear()
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(handle.restoreView).toHaveBeenCalledWith({ scrollX: -120, scrollY: 40, zoom: 0.5 }))
    expect(handle.fitToContent).not.toHaveBeenCalled()
    // The kept view is checked against this pane: one that shows little of the drawing gives way to its content.
    await waitFor(() => expect(handle.keepContentInView).toHaveBeenCalled())
    expect(vi.mocked(handle.keepContentInView!).mock.invocationCallOrder.at(-1)).toBeGreaterThan(vi.mocked(handle.restoreView).mock.invocationCallOrder.at(-1)!)
  })

  it('takes jumps into the drawing once its view is placed: element, heading and frame parts', async () => {
    const mock = setup()
    forgetViewMemory(mock.api)
    const scene = { elements: [
      { id: 'shape', type: 'rectangle', x: 0, y: 0, width: 100, height: 50 },
      { id: 'title', type: 'text', x: 0, y: -40, width: 80, height: 20, text: '# Pond plan', originalText: '# Pond plan' },
      { id: 'intro', type: 'frame', name: 'Intro', x: 200, y: 0, width: 300, height: 200 },
      { id: 'linked', type: 'rectangle', x: 0, y: 300, width: 60, height: 60, link: '[[Fern#Leaves|the fern]]' },
      { id: 'note', type: 'text', x: 100, y: 300, width: 80, height: 20, text: 'See\n[[Fern]]', originalText: 'See [[Fern]]' }
    ], appState: {}, files: {} }
    await mock.api.realm.writeFile('Board.excalidraw', JSON.stringify(scene))
    const handlers: ((anchor: unknown, target: { tabId?: string }) => boolean | Promise<boolean>)[] = []
    const off = vi.fn()
    Object.assign(mock.api.workspace, { onFileJump: vi.fn((path: string, handler: (anchor: unknown, target: { tabId?: string }) => boolean) => { expect(path).toBe('Board.excalidraw'); handlers.push(handler); return off }) })
    const view = render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(handlers).toHaveLength(1))
    expect(handle.fitToContent).toHaveBeenCalled()
    const jump = (heading: string) => handlers[0]({ type: 'markdown-heading', heading }, {})
    expect(await jump('^shape')).toBe(true)
    expect(handle.revealElements).toHaveBeenLastCalledWith(['shape'])
    expect(await jump('Pond plan')).toBe(true)
    expect(handle.revealElements).toHaveBeenLastCalledWith(['title'])
    expect(await jump('^frame=Intro')).toBe(true)
    expect(handle.revealElements).toHaveBeenLastCalledWith(['intro'])
    expect(await jump('^missing')).toBe(false)
    // A backlink from this drawing shows the elements holding the link; one it no longer holds still opens the drawing.
    expect(await handlers[0]({ type: 'markdown-line', line: 12, snippet: '[[Fern]]' }, {})).toBe(true)
    expect(handle.revealElements).toHaveBeenLastCalledWith(['linked', 'note'])
    vi.mocked(handle.revealElements).mockClear()
    expect(await handlers[0]({ type: 'markdown-line', line: 1, snippet: '[[Moss]]' }, {})).toBe(true)
    expect(await handlers[0]({ type: 'markdown-line', line: 1 }, {})).toBe(true)
    expect(handle.revealElements).not.toHaveBeenCalled()
    expect(await handlers[0]({ type: 'none' }, {})).toBe(true)
    expect(await handlers[0]({ type: 'pdf-page', page: 2 }, {})).toBe(false)
    view.unmount()
    expect(off).toHaveBeenCalledOnce()
  })

  it('lets go of a closed drawing although the host still holds its jump handler and session methods', async () => {
    const mock = setup()
    const handlers: ((anchor: unknown, target: { tabId?: string }) => boolean | Promise<boolean>)[] = []
    // The host forgets a handler only when it collects its proxy, which may be long after the tab closed.
    Object.assign(mock.api.workspace, { onFileJump: vi.fn((_path: string, handler: (anchor: unknown, target: { tabId?: string }) => boolean) => { handlers.push(handler); return () => {} }) })
    let scene!: WeakRef<object>, editor!: WeakRef<object>
    island.mount.mockImplementationOnce(async () => {
      class LeakProbeScene { elements = [{ id: 'shape', type: 'rectangle', x: 0, y: 0, width: 100, height: 50 }]; appState = {}; files = {} }
      const own = new LeakProbeScene()
      let shown = { selectedIds: [] as string[], scrollX: 0, scrollY: 0, zoom: 1, readOnly: false }
      const closed: EditorHandle = { serialize: () => JSON.stringify(own), getView: () => shown, restoreView: (next) => { shown = { ...shown, ...next } }, fitToContent: () => {}, keepContentInView: () => {}, revealElements: () => true, updateScene: () => {}, setLanguage: () => {}, setTheme: () => {}, unmount: () => {} }
      scene = new WeakRef(own); editor = new WeakRef(closed)
      return closed
    })
    const view = render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(handlers).toHaveLength(1))
    const session = drawingSession('Board.excalidraw')!
    expect(await handlers[0]({ type: 'markdown-heading', heading: '^shape' }, {})).toBe(true)
    view.unmount()
    island.mount.mockClear()
    v8.setFlagsFromString('--expose-gc')
    const gc = runInNewContext('gc') as () => void
    for (let round = 0; round < 3; round++) { await new Promise((resolve) => setTimeout(resolve, 0)); gc() }
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(scene.deref()).toBeUndefined()
    expect(editor.deref()).toBeUndefined()
    expect(await handlers[0]({ type: 'markdown-heading', heading: '^shape' }, {})).toBe(false)
    expect(() => session.get()).toThrow()
  })

  it('keeps a view requested before the drawing mounted', async () => {
    const mock = setup()
    forgetViewMemory(mock.api)
    restoreDrawingView('Board.excalidraw', { scrollX: 5, scrollY: 6, zoom: 2 })
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(handle.restoreView).toHaveBeenCalledWith({ scrollX: 5, scrollY: 6, zoom: 2 }))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    expect(handle.fitToContent).not.toHaveBeenCalled()
  })
})

describe('drawing embedded in a note', () => {
  async function mountEmbed(props: { viewName?: string; embedOptions?: readonly string[] }, content?: string) {
    const mock = setup()
    if (content) await mock.api.realm.writeFile('Board.excalidraw', content)
    let reveal = () => {}
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { reveal = () => callback([{ isIntersecting: true }]) }
      observe() {}
      disconnect() {}
    })
    const unregister = registerExcalidrawFence()
    const mounted = render(<ExcalidrawEditor relPath="Board.excalidraw" embedded {...props} />)
    await act(async () => { reveal() })
    return { mock, mounted, dispose: () => { mounted.unmount(); unregister(); vi.unstubAllGlobals() } }
  }

  it('shows a static preview instead of a live editor and opens the drawing on click', async () => {
    island.mount.mockClear()
    island.preview.mockReset().mockImplementation(async () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    const { mock, mounted, dispose } = await mountEmbed({})
    try {
      await waitFor(() => expect(mounted.container.querySelector('.excalidraw-embed svg')).not.toBeNull())
      expect(island.mount).not.toHaveBeenCalled()
      expect(island.preview).toHaveBeenCalledTimes(1)
      expect(island.preview.mock.calls[0][5]).toBeUndefined()
      fireEvent.keyDown(mounted.container.querySelector('.excalidraw-embed')!, { key: 'Enter' })
      expect(mock.api.workspace.openFile).toHaveBeenCalledWith('Board.excalidraw', undefined, { newTab: false })
    } finally { dispose() }
  })

  it('renders only the named part and honours the size and alignment options', async () => {
    const scene = { elements: [
      { id: 'frame', type: 'frame', name: 'Intro', x: 0, y: 0, width: 200, height: 200 },
      { id: 'inside', type: 'rectangle', frameId: 'frame', x: 10, y: 10, width: 20, height: 20 },
      { id: 'outside', type: 'ellipse', x: 900, y: 900, width: 20, height: 20 }
    ], appState: {}, files: {} }
    island.preview.mockReset().mockImplementation(async () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    const { mounted, dispose } = await mountEmbed({ viewName: '^clippedframe=Intro,padding=0', embedOptions: ['320', 'left'] }, JSON.stringify(scene))
    try {
      await waitFor(() => expect(mounted.container.querySelector('.excalidraw-embed svg')).not.toBeNull())
      const [rendered, , , , , options] = island.preview.mock.calls[0]
      expect((rendered as RawScene).elements!.map((element) => (element as { id: string }).id)).toEqual(['frame', 'inside'])
      expect(options).toEqual({ padding: 0, exportingFrameId: 'frame' })
      const embed = mounted.container.querySelector('.excalidraw-embed') as HTMLElement
      expect(embed.dataset.align).toBe('left')
      expect((embed.querySelector('.excalidraw-fence-preview') as HTMLElement).style.maxWidth).toBe('320px')
      expect(embed.querySelector('svg')!.getAttribute('preserveAspectRatio')).toBe('xMinYMid meet')
    } finally { dispose() }
  })
})

describe('guarded drawing editor session', () => {
  it.each(['.excalidraw', '.excalidraw.json', '.excalidraw.svg'])('preserves %s on open and saves edits in its original format', async (extension) => {
    const path = `Board${extension}`
    const source = extension.endsWith('.svg') ? svgContent(original) : JSON.stringify(original, null, 2)
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: source } })
    initRuntime(mock.api)
    const mounted = render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    expect(mounted.container.querySelector('.excalidraw-editor')).toHaveAttribute('data-native-history')
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    await act(async () => { await mock.runBeforeUnload() })
    const content = await mock.api.realm.readFile(path)
    expect(content).toBe(extension.endsWith('.svg') ? svgContent(live) : JSON.stringify(live))
    mounted.unmount()
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    expect(live.elements).toEqual([])
  })

  it('saves a frontmatter edit of an open Markdown drawing together with the canvas, unsaved strokes included', async () => {
    const path = 'Board.excalidraw.md'
    const source = serializeMarkdownDrawing(original as RawScene, '---\nstatus: draft\n---\nNotes above.\n', { compress: false })
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: source } })
    initRuntime(mock.api)
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    const set = (key: string, value: string) => (content: string) => setFrontmatterProperty(content, key, { key, value })
    // A clean canvas still saves: the edit alone is a change.
    await act(async () => { await drawingSession(path)!.frontmatter!(set('status', 'review')) })
    let content = await mock.api.realm.readFile(path) ?? ''
    expect(frontmatterProperties(content)).toContainEqual({ key: 'status', value: 'review' })
    expect(parseMarkdownDrawing(content).scene.elements).toEqual(original.elements)
    // An unsaved stroke and two quick edits land in one file, none lost.
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    await act(async () => { await Promise.all([drawingSession(path)!.frontmatter!(set('status', 'final')), drawingSession(path)!.frontmatter!(set('owner', 'Team'))]) })
    content = await mock.api.realm.readFile(path) ?? ''
    expect(frontmatterProperties(content)).toEqual(expect.arrayContaining([{ key: 'status', value: 'final' }, { key: 'owner', value: 'Team' }]))
    expect(content).toContain('Notes above.')
    expect(parseMarkdownDrawing(content).scene.elements).toEqual([])
    // A read-only drawing refuses the edit and keeps the file.
    act(() => { view = { ...view, readOnly: true } })
    await expect(drawingSession(path)!.frontmatter!(set('status', 'x'))).rejects.toThrow()
    expect(await mock.api.realm.readFile(path)).toBe(content)
  })

  it('serializes delayed SVG exports and flushes edits made while an export is pending', async () => {
    const path = 'Board.excalidraw.svg'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: svgContent(original) } })
    initRuntime(mock.api)
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    let finish!: () => void
    island.encode.mockImplementationOnce((scene) => new Promise((resolve) => { finish = () => resolve(svgContent(scene)) }))
    act(() => { live = { ...original, appState: { viewBackgroundColor: '#111111' } }; options.onChange() })
    const unload = mock.runBeforeUnload()
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    act(() => { live = { ...original, appState: { viewBackgroundColor: '#222222' } }; options.onChange() })
    await act(async () => { finish(); await unload })
    expect(await mock.api.realm.readFile(path)).toBe(svgContent(live))
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(2)
    expect(drawingDraft(path)).toBeUndefined()
  })

  it('preserves a draft and original SVG when export fails, and retries explicitly', async () => {
    const path = 'Board.excalidraw.svg'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: svgContent(original) } })
    initRuntime(mock.api)
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    island.encode.mockRejectedValueOnce(new Error('Export failed'))
    await act(async () => { await expect(mock.runBeforeUnload()).rejects.toThrow('draft is preserved') })
    expect(drawingDraft(path)?.json).toBe(JSON.stringify(live))
    expect(await mock.api.realm.readFile(path)).toBe(svgContent(original))
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Retry save'))
    await waitFor(() => expect(drawingDraft(path)).toBeUndefined())
    expect(await mock.api.realm.readFile(path)).toBe(svgContent(live))
  })

  it('holds an autosave while a text edit or gesture is under way, so its fence never cuts the edit off', async () => {
    const mock = setup()
    let busy = true
    handle.busy = () => busy
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    expect(drawingDraft('Board.excalidraw')?.json).toBe(JSON.stringify(live))
    busy = false
    await waitFor(() => expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledOnce())
    expect(await mock.api.realm.readFile('Board.excalidraw')).toBe(JSON.stringify(live))
  })

  it('autosaves an undo back to the original scene while an older SVG export is pending', async () => {
    const path = 'Board.excalidraw.svg'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: svgContent(original) } })
    initRuntime(mock.api)
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    let finish!: () => void
    island.encode.mockImplementationOnce((scene) => new Promise((resolve) => { finish = () => resolve(svgContent(scene)) }))
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    act(() => { live = original; options.onChange() })
    await act(async () => { finish() })
    await waitFor(() => expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(2))
    expect(await mock.api.realm.readFile(path)).toBe(svgContent(original))
    expect(drawingDraft(path)).toBeUndefined()
  })

  it('keeps an external SVG change when it occurs during export', async () => {
    const path = 'Board.excalidraw.svg'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: svgContent(original) } })
    initRuntime(mock.api)
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    let finish!: () => void
    island.encode.mockImplementationOnce((scene) => new Promise((resolve) => { finish = () => resolve(svgContent(scene)) }))
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    const unload = mock.runBeforeUnload().catch((error: Error) => error.message)
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    const external = svgContent({ ...original, appState: { viewBackgroundColor: '#000000' } })
    await mock.api.realm.writeFile(path, external)
    await act(async () => { finish(); expect(await unload).toContain('changed on disk') })
    expect(await mock.api.realm.readFile(path)).toBe(external)
    expect(drawingDraft(path)?.json).toBe(JSON.stringify(live))
  })

  it.each(['.excalidraw.json', '.excalidraw.svg'])('does not mount or overwrite malformed %s', async (extension) => {
    const path = `Broken${extension}`
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: 'broken' } })
    initRuntime(mock.api)
    const mounted = render(<ExcalidrawEditor relPath={path} />)
    await screen.findByRole('alert')
    expect(drawingSession(path)).toBeUndefined()
    mounted.unmount()
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    expect(await mock.api.realm.readFile(path)).toBe('broken')
  })
  it.each(['read', 'library'])('keeps a file invalidation during its initial %s load', async (stage) => {
    const mock = setup()
    const file = await mock.api.realm.readFileBaseline('Board.excalidraw')
    const read = vi.spyOn(mock.api.realm, 'readFileBaseline')
    let complete!: () => void
    if (stage === 'read') {
      read.mockImplementationOnce(() => new Promise((resolve) => { complete = () => resolve(file) }))
    } else {
      island.mount.mockImplementationOnce((_host, next: MountOptions) => new Promise((resolve) => {
        options = next
        live = next.initialData
        complete = () => resolve(handle)
      }))
    }
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(complete).toBeTypeOf('function'))
    const newest = { ...original, appState: { viewBackgroundColor: '#454545' } }
    read.mockResolvedValueOnce({ ...file!, content: JSON.stringify(newest) })
    act(() => mock.emitRealmChanged({ changes: [{ relPath: 'Board.excalidraw', kind: 'change' }] }))
    await act(async () => { complete() })
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    expect(live).toEqual(newest)
    // The drawing is read twice; the drawing library's own file once.
    expect(read.mock.calls.filter(([path]) => path === 'Board.excalidraw')).toHaveLength(2)
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
  })

  it('opens with the grid setting where the drawing has not chosen, and saves a grid change at once but not a pen', async () => {
    const mock = setup()
    vi.spyOn(mock.api.settings, 'get').mockReturnValue({ gridOnOpen: true, gridStep: 8 } as never)
    handle = { ...handle, updateScene: vi.fn((scene) => { live = { ...live, appState: { ...live.appState, ...scene.appState } }; options.onChange() }) }
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    expect(options.initialData.appState).toMatchObject({ gridModeEnabled: true, gridStep: 8 })
    const session = drawingSession('Board.excalidraw')!
    await session.setAppState!({ currentItemStrokeColor: '#e03131' }, false)
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    await session.setAppState!({ gridModeEnabled: false, gridStep: 3 }, true)
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(vi.mocked(mock.api.realm.writeFileGuarded).mock.calls[0][1])).appState).toMatchObject({ gridModeEnabled: false, gridStep: 3 })
  })

  it('saves a command\'s element edit at once, without waiting for the autosave', async () => {
    const mock = setup()
    handle = { ...handle, editElements: vi.fn(() => { live = { ...live, appState: { viewBackgroundColor: '#010203' } }; options.onChange(); return ['changed'] }) }
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    expect(await drawingSession('Board.excalidraw')!.editElements!(() => ({ elements: [] }))).toEqual(['changed'])
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(vi.mocked(mock.api.realm.writeFileGuarded).mock.calls[0][1])).appState.viewBackgroundColor).toBe('#010203')
  })

  it('reads the view without parsing the scene and moves its revisions only on a view or scene change', async () => {
    setup()
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    const session = drawingSession('Board.excalidraw')!
    const parse = vi.spyOn(JSON, 'parse')
    const first = session.get(), again = session.get()
    expect(first.view).toEqual(view)
    expect(parse).not.toHaveBeenCalled()
    expect(again.viewRevision).toBe(first.viewRevision)
    expect(first.scene).toEqual(live)
    expect(first.scene).toBe(first.scene)
    expect(parse).toHaveBeenCalledTimes(1)
    parse.mockRestore()
    act(() => { live = { ...live, appState: { viewBackgroundColor: '#123456' } } })
    const edited = session.get()
    expect(edited.viewRevision).not.toBe(first.viewRevision)
    expect(edited.scene).toEqual(live)
    view = { ...view, zoom: 2 }
    expect(session.get().viewRevision).not.toBe(edited.viewRevision)
  })

  it('scopes external reloads and coalesces a revision burst before updating the scene', async () => {
    const mock = setup()
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    const file = await mock.api.realm.readFileBaseline('Board.excalidraw')
    const read = vi.spyOn(mock.api.realm, 'readFileBaseline')
    act(() => mock.emitRealmChanged({ changes: [{ relPath: 'Other.md', kind: 'change' }] }))
    expect(read).not.toHaveBeenCalled()
    let complete!: (value: typeof file) => void
    read.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    const newest = { ...original, appState: { viewBackgroundColor: '#222222' } }
    read.mockResolvedValueOnce({ ...file!, content: JSON.stringify(newest) })
    act(() => {
      for (let index = 0; index < 20; index++) mock.emitRealmChanged({ changes: [{ relPath: 'Board.excalidraw', kind: 'change' }] })
    })
    expect(read).toHaveBeenCalledTimes(1)
    await act(async () => { complete({ ...file!, content: JSON.stringify({ ...original, elements: [] }) }) })
    await waitFor(() => expect(live).toEqual(newest))
    expect(read).toHaveBeenCalledTimes(2)
    expect(handle.updateScene).toHaveBeenCalledTimes(1)
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
  })

  it.each(['edit', 'unmount'])('discards a pending external scene after %s', async (action) => {
    const mock = setup()
    const mounted = render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    const file = await mock.api.realm.readFileBaseline('Board.excalidraw')
    let complete!: (value: typeof file) => void
    vi.spyOn(mock.api.realm, 'readFileBaseline').mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    act(() => mock.emitRealmChanged({ full: true }))
    if (action === 'edit') act(() => { live = { ...original, appState: { viewBackgroundColor: '#333333' } }; options.onChange() })
    else mounted.unmount()
    await act(async () => { complete({ ...file!, content: JSON.stringify({ ...original, elements: [] }) }) })
    expect(handle.updateScene).not.toHaveBeenCalled()
    if (action === 'edit') expect(drawingDraft('Board.excalidraw')?.json).toBe(JSON.stringify(live))
  })

  it('awaits the newest dirty scene before allowing unload and performs no revoked-session save', async () => {
    const mock = setup()
    const mounted = render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    act(() => { live = { ...original, appState: { viewBackgroundColor: '#111111' } }; options.onChange() })
    const write = vi.mocked(mock.api.realm.writeFileGuarded).getMockImplementation()!
    let finish!: () => void
    const blocked = new Promise<void>((resolve) => { finish = resolve })
    vi.mocked(mock.api.realm.writeFileGuarded).mockImplementationOnce(async (...args) => { await blocked; return write(...args) })
    let completed = false
    const unload = mock.runBeforeUnload().then(() => { completed = true })
    await waitFor(() => expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(1))
    expect(completed).toBe(false)
    act(() => { live = { ...original, appState: { viewBackgroundColor: '#222222' } }; options.onChange() })
    await act(async () => { finish(); await unload })
    expect(JSON.parse(await mock.api.realm.readFile('Board.excalidraw') ?? '')).toEqual(live)
    expect(drawingDraft('Board.excalidraw')).toBeUndefined()
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(2)
    const runtime = vi.spyOn(mock.api.runtime, 'getOrCreate').mockImplementation(() => { throw new Error('Plugin session is no longer active') })
    try { mounted.unmount(); expect(runtime).not.toHaveBeenCalled() } finally { runtime.mockRestore() }
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(2)
  })

  it('rejects unload on a save conflict and keeps the editable draft without an implicit retry', async () => {
    const mock = setup()
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    act(() => { live = { ...original, appState: { viewBackgroundColor: '#111111' } }; options.onChange() })
    vi.mocked(mock.api.realm.writeFileGuarded).mockResolvedValueOnce({ ok: false, reason: 'conflict', current: null })
    await act(async () => { await expect(mock.runBeforeUnload()).rejects.toThrow('changed on disk') })
    expect(drawingDraft('Board.excalidraw')?.json).toBe(JSON.stringify(live))
    expect(drawingSession('Board.excalidraw')).toBeDefined()
    expect(JSON.parse(await mock.api.realm.readFile('Board.excalidraw') ?? '')).toEqual(original)
    await expect(mock.runBeforeUnload()).rejects.toThrow('changed on disk')
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Retry save'))
    await waitFor(() => expect(drawingDraft('Board.excalidraw')).toBeUndefined())
    await expect(mock.runBeforeUnload()).resolves.toBeUndefined()
  })

  it('cleans up only the owning drawing session and subscriptions after revocation', () => {
    const mock = setup()
    const session = { get: () => { throw new Error('Unexpected session read') }, commit: async () => {}, restore: () => {} }
    const offFirst = registerDrawingSession('Meadow.excalidraw', session)
    const next = { ...session }
    const offNext = registerDrawingSession('Meadow.excalidraw', next)
    const notify = vi.fn()
    const unsubscribe = subscribeDrawing(notify)
    const state = mock.api.runtime.getOrCreate('excalidraw.sessions', () => ({ sessions: new Map(), listeners: new Set() }))
    const runtime = vi.spyOn(mock.api.runtime, 'getOrCreate').mockImplementation(() => { throw new Error('Plugin session is no longer active') })
    try {
      offFirst()
      expect(state.sessions.get('Meadow.excalidraw')).toBe(next)
      expect(notify).toHaveBeenCalledTimes(1)
      unsubscribe()
      offNext()
      expect(state.sessions.size).toBe(0)
      expect(state.listeners.size).toBe(0)
      expect(notify).toHaveBeenCalledTimes(1)
      expect(runtime).not.toHaveBeenCalled()
    } finally { runtime.mockRestore() }
  })

  it('commits through native history only after the guarded save succeeds', async () => {
    forgetRecentDrawings()
    const mock = setup()
    const pushUndo = vi.spyOn(mock.api.undo, 'push')
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    await act(async () => { await updateDrawing(mock.api, 'Board.excalidraw', { appState: { viewBackgroundColor: '#000000' } }, JSON.stringify(original)) })
    expect(handle.updateScene).toHaveBeenCalledWith(expect.objectContaining({ appState: { viewBackgroundColor: '#000000' } }), true)
    expect(JSON.parse(await mock.api.realm.readFile('Board.excalidraw') ?? '')).toEqual(live)
    expect(view.readOnly).toBe(false)
    expect(mock.api.realm.writeFile).not.toHaveBeenCalled()
    expect(pushUndo).not.toHaveBeenCalled()
    expect(recentlyEditedDrawings()).toEqual(['Board.excalidraw'])
  })

  it('preserves scene and draft on conflict without refreshing the baseline and retrying', async () => {
    const mock = setup()
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    vi.mocked(mock.api.realm.writeFileGuarded).mockResolvedValueOnce({ ok: false, reason: 'conflict', current: null })
    await act(async () => { await expect(updateDrawing(mock.api, 'Board.excalidraw', { elements: [] }, JSON.stringify(original))).rejects.toThrow('changed on disk') })
    expect(handle.updateScene).not.toHaveBeenCalled()
    expect(live).toEqual(original)
    expect(drawingDraft('Board.excalidraw')?.json).toBe(JSON.stringify(original))
    expect(screen.getByRole('alert').textContent).toContain('draft is preserved')
    expect(mock.api.realm.writeFileGuarded).toHaveBeenCalledTimes(1)
  })

  it('discards a conflict draft only after explicit confirmation and reloads the external file', async () => {
    const mock = setup()
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(drawingSession('Board.excalidraw')).toBeDefined())
    vi.mocked(mock.api.realm.writeFileGuarded).mockResolvedValueOnce({ ok: false, reason: 'conflict', current: null })
    await act(async () => { await expect(updateDrawing(mock.api, 'Board.excalidraw', { elements: [] }, JSON.stringify(original))).rejects.toThrow() })
    const confirm = vi.spyOn(mock.api.ui, 'confirm').mockResolvedValueOnce('cancel')
    fireEvent.click(screen.getByText('Reload from disk'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(drawingDraft('Board.excalidraw')).toBeDefined()
    confirm.mockResolvedValueOnce('reload')
    await mock.api.realm.writeFile('Board.excalidraw', JSON.stringify({ ...original, elements: [] }))
    fireEvent.click(screen.getByText('Reload from disk'))
    await waitFor(() => expect(drawingDraft('Board.excalidraw')).toBeUndefined())
    expect(live.elements).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('restores a pending selection and viewport and rejects native read-only editing', async () => {
    const mock = setup()
    restoreDrawingView('Board.excalidraw', { selectedIds: ['shape'], scrollX: 30, scrollY: -10, zoom: 2 })
    render(<ExcalidrawEditor relPath="Board.excalidraw" />)
    await waitFor(() => expect(view.selectedIds).toEqual(['shape']))
    expect(view).toMatchObject({ scrollX: 30, scrollY: -10, zoom: 2 })
    view = { ...view, readOnly: true }
    await expect(updateDrawing(mock.api, 'Board.excalidraw', { elements: [] }, JSON.stringify(original))).rejects.toThrow('read-only')
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
  })
})


describe('mounted drawing draft admission', () => {
  const mountedView: MountedPluginView = { mountId: 'drawing-copy', generation: 1, area: 'main', paneId: 'left', tabId: 'drawing-tab', filePath: 'Board.excalidraw', pluginId: 'excalidraw' }

  it('keeps the exact provider through updates and freezes native and command edits until release', async () => {
    const mock = setup()
    let provider!: PluginEditorProvider
    const dispose = vi.fn()
    const register = vi.spyOn(mock.api.realm.editors, 'register').mockImplementation((_view, owner) => { provider = owner; return dispose })
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    const observed = await provider.getSnapshot()
    expect(observed).toMatchObject({ dirty: false, readiness: 'ready' })
    mounted.rerender(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={{ ...mountedView }} />)
    expect(register).toHaveBeenCalledOnce()
    const lease = await provider.prepare(observed.revision, { operationId: 'mutation', fenceId: 'drawing-fence', deadline: Date.now() + 30000, ownSave: false })
    expect(mounted.container.querySelector<HTMLElement>('.excalidraw-editor')?.inert).toBe(true)
    expect(handle.getView().readOnly).toBe(true)
    await expect(drawingSession(mountedView.filePath)!.commit({ elements: [] }, handle.serialize())).rejects.toThrow()
    expect(await lease.validate()).toEqual(observed)
    expect(await mock.api.realm.readFile(mountedView.filePath)).toBe(JSON.stringify(original))
    await lease.release()
    expect(handle.getView().readOnly).toBe(false)
    expect(mounted.container.querySelector<HTMLElement>('.excalidraw-editor')?.inert).toBeFalsy()
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: true, readiness: 'ready' })
    mounted.unmount()
    expect(dispose).toHaveBeenCalledOnce()
    expect(drawingDraft(mountedView.filePath)?.json).toBe(JSON.stringify(live))
    const terminal = await provider.getSnapshot()
    expect(terminal).toMatchObject({ dirty: true, readiness: 'uncertain' })
    act(() => { live = original; options.onChange() })
    expect(await provider.getSnapshot()).toEqual(terminal)
    expect(() => provider.prepare(terminal.revision, { operationId: 'late', fenceId: 'late', deadline: Date.now() + 10000, ownSave: false })).toThrow()
  })

  it('saves or discards its draft when the host close dialog asks, so the tab can close', async () => {
    const mock = setup()
    const register = vi.spyOn(mock.api.realm.editors, 'register')
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    const provider = register.mock.calls[0][1] as PluginEditorProvider & { save(): Promise<boolean>; discard(): void }
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: true })
    await act(async () => { expect(await provider.save()).toBe(true) })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: false, readiness: 'ready' })
    expect(JSON.parse(await mock.api.realm.readFile(mountedView.filePath) ?? '{}').elements).toEqual([])
    act(() => { live = original; options.onChange() })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: true })
    expect(drawingDraft(mountedView.filePath)).toBeTruthy()
    act(() => provider.discard())
    expect(await provider.getSnapshot()).toMatchObject({ dirty: false, readiness: 'ready' })
    expect(drawingDraft(mountedView.filePath)).toBeFalsy()
    mounted.unmount()
    expect(await provider.getSnapshot()).toMatchObject({ dirty: false, readiness: 'ready' })
    expect(JSON.parse(await mock.api.realm.readFile(mountedView.filePath) ?? '{}').elements).toEqual([])
  })

  it('reports a clean immutable terminal after an untouched mounted drawing is disposed', async () => {
    const mock = setup()
    let provider!: PluginEditorProvider
    vi.spyOn(mock.api.realm.editors, 'register').mockImplementation((_view, owner) => { provider = owner; return () => {} })
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    const clean = await provider.getSnapshot()
    mounted.unmount()
    expect(await provider.getSnapshot()).toEqual(clean)
    expect(clean).toMatchObject({ dirty: false, readiness: 'ready' })
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    expect(await provider.getSnapshot()).toEqual(clean)
    expect(await mock.api.realm.readFile(mountedView.filePath)).toBe(JSON.stringify(original))
  })

  it('changes a native tool without saving a scene it left unchanged, even while the drawing has an unsaved edit', async () => {
    const mock = setup()
    handle.tool = vi.fn(async (_type: string, beforeEffect?: () => Promise<void>) => { await beforeEffect?.() })
    const save = vi.spyOn(mock.api.realm.editors, 'save').mockResolvedValue({ ok: false, reason: 'error' })
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    const beforeEffect = vi.fn(async () => {})
    await act(async () => { await drawingSession(mountedView.filePath)!.tool!('rectangle', beforeEffect) })
    expect(handle.tool).toHaveBeenCalledWith('rectangle', expect.any(Function))
    expect(beforeEffect).toHaveBeenCalledOnce()
    expect(save).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => { live = original; options.onChange() })
    mounted.unmount()
  })

  it('reports a guarded save conflict of a mounted commit as not applied and leaves the drawing clean', async () => {
    const mock = setup()
    let provider!: PluginEditorProvider
    vi.spyOn(mock.api.realm.editors, 'register').mockImplementation((_view, owner) => { provider = owner; return () => {} })
    vi.spyOn(mock.api.realm.editors, 'save').mockResolvedValueOnce({ ok: false, reason: 'conflict', current: null })
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    const beforeApply = vi.fn()
    let failure: unknown
    await act(async () => { failure = await drawingSession(mountedView.filePath)!.commit({ elements: [] }, JSON.stringify(original), async () => {}, beforeApply).catch(error => error) })
    expect(beforeApply).toHaveBeenCalledOnce()
    expect(failure).toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied', effectRefused: true })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: false })
    expect(handle.updateScene).not.toHaveBeenCalled()
    expect(await mock.api.realm.readFile(mountedView.filePath)).toBe(JSON.stringify(original))
    mounted.unmount()
    saveDrawingDraft(mountedView.filePath, mountedView.mountId, null)
  })

  it('notifies a same-file mount only for its own draft changes, never for the other copy', async () => {
    const mock = setup()
    const providers = new Map<string, PluginEditorProvider>()
    vi.spyOn(mock.api.realm.editors, 'register').mockImplementation((owner, provider) => { providers.set(owner.mountId, provider); return () => {} })
    const copies: { scene: RawScene; options: MountOptions }[] = []
    island.mount.mockImplementation(async (_host, next: MountOptions) => {
      const copy = { scene: next.initialData, options: next }
      copies.push(copy)
      return { serialize: () => JSON.stringify(copy.scene), getView: () => view, restoreView: vi.fn(), updateScene: vi.fn(), setLanguage: vi.fn(), setTheme: vi.fn(), unmount: vi.fn() }
    })
    const other: MountedPluginView = { ...mountedView, mountId: 'drawing-split', paneId: 'right', tabId: 'drawing-split-tab' }
    const first = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    const second = render(<ExcalidrawEditor relPath={other.filePath} mountedView={other} />)
    await waitFor(() => expect(copies).toHaveLength(2))
    await waitFor(async () => expect(await providers.get(other.mountId)!.getSnapshot()).toMatchObject({ readiness: 'ready' }))
    const own = vi.fn(), split = vi.fn()
    const offOwn = await providers.get(mountedView.mountId)!.subscribe(own), offSplit = await providers.get(other.mountId)!.subscribe(split)
    act(() => { copies[0].scene = { ...original, elements: [] }; copies[0].options.onChange() })
    expect(own).toHaveBeenCalled()
    expect(split).not.toHaveBeenCalled()
    expect(await providers.get(other.mountId)!.getSnapshot()).toMatchObject({ dirty: false, readiness: 'ready' })
    offOwn(); offSplit()
    first.unmount(); second.unmount()
    saveDrawingDraft(mountedView.filePath, mountedView.mountId, null)
  })

  it('keeps each same-file copy\'s draft its own and resumes only a closed copy\'s draft', async () => {
    const mock = setup()
    vi.spyOn(mock.api.realm.editors, 'save').mockResolvedValue({ ok: false, reason: 'conflict', current: null })
    const providers = new Map<string, PluginEditorProvider>()
    vi.spyOn(mock.api.realm.editors, 'register').mockImplementation((owner, provider) => { providers.set(owner.mountId, provider); return () => {} })
    const copies: { scene: RawScene; options: MountOptions }[] = []
    island.mount.mockImplementation(async (_host, next: MountOptions) => {
      const copy = { scene: next.initialData, options: next }
      copies.push(copy)
      return { serialize: () => JSON.stringify(copy.scene), getView: () => view, restoreView: vi.fn(), updateScene: vi.fn(), setLanguage: vi.fn(), setTheme: vi.fn(), unmount: vi.fn() }
    })
    const copy = (mountId: string): MountedPluginView => ({ ...mountedView, mountId, paneId: mountId, tabId: `${mountId}-tab` })
    const path = mountedView.filePath, edited = { ...original, elements: [] }
    const first = render(<ExcalidrawEditor relPath={path} mountedView={mountedView} />)
    const second = render(<ExcalidrawEditor relPath={path} mountedView={copy('drawing-split')} />)
    await waitFor(() => expect(copies).toHaveLength(2))
    act(() => { copies[0].scene = edited; copies[0].options.onChange() })
    expect(drawingDraft(path)?.json).toBe(JSON.stringify(edited))
    // An unchanged scene on the other copy (e.g. its read-only toggle during a fence) must not erase this copy's draft.
    act(() => { copies[1].options.onChange() })
    expect(drawingDraft(path, mountedView.mountId)?.json).toBe(JSON.stringify(edited))
    // A copy opened beside a live dirty one starts from disk and clean; it never adopts the sibling's draft.
    const third = render(<ExcalidrawEditor relPath={path} mountedView={copy('drawing-third')} />)
    await waitFor(() => expect(copies).toHaveLength(3))
    expect(copies[2].scene).toEqual(original)
    await waitFor(async () => expect(await providers.get('drawing-third')!.getSnapshot()).toMatchObject({ dirty: false, readiness: 'ready' }))
    expect(drawingDraft(path, 'drawing-third')).toBeUndefined()
    expect(drawingDraft(path, mountedView.mountId)?.json).toBe(JSON.stringify(edited))
    // Once the dirty copy is gone, the next opened copy resumes its draft and takes it over.
    first.unmount()
    const fourth = render(<ExcalidrawEditor relPath={path} mountedView={copy('drawing-fourth')} />)
    await waitFor(() => expect(copies).toHaveLength(4))
    expect(copies[3].scene).toEqual(edited)
    await waitFor(async () => expect(await providers.get('drawing-fourth')!.getSnapshot()).toMatchObject({ dirty: true }))
    expect(drawingDraft(path, mountedView.mountId)).toBeUndefined()
    expect(drawingDraft(path, 'drawing-fourth')?.json).toBe(JSON.stringify(edited))
    expect(await mock.api.realm.readFile(path)).toBe(JSON.stringify(original))
    second.unmount(); third.unmount(); fourth.unmount()
    saveDrawingDraft(path, 'drawing-fourth', null)
  })

  it('saves a mounted commit once and adopts the canvas normalization of the saved scene as clean', async () => {
    const mock = setup()
    const register = vi.spyOn(mock.api.realm.editors, 'register')
    const save = vi.spyOn(mock.api.realm.editors, 'save')
    handle.updateScene = vi.fn((scene: RawScene) => { live = { ...live, ...scene, appState: { ...live.appState, ...scene.appState, gridSize: null } }; options.onChange() })
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    const provider = register.mock.calls[0][1]
    const next = { elements: [] }
    await act(async () => { await drawingSession(mountedView.filePath)!.commit(next, JSON.stringify(original), async () => {}, () => {}) })
    expect(save).toHaveBeenCalledOnce()
    expect(JSON.parse(await mock.api.realm.readFile(mountedView.filePath) as string)).toEqual({ ...original, ...next })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: false, readiness: 'ready' })
    expect(drawingDraft(mountedView.filePath)).toBeUndefined()
    act(() => { options.onChange() })
    expect(await provider.getSnapshot()).toMatchObject({ dirty: false })
    expect(save).toHaveBeenCalledOnce()
    mounted.unmount()
  })

  it('reports a generic mounted save failure as not applied only when the file is provably untouched', async () => {
    const mock = setup()
    const realSave = mock.api.realm.editors.save
    const save = vi.spyOn(mock.api.realm.editors, 'save').mockResolvedValueOnce({ ok: false, reason: 'error' })
    const mounted = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={mountedView} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    let failure: unknown
    await act(async () => { failure = await drawingSession(mountedView.filePath)!.commit({ elements: [] }, JSON.stringify(original), async () => {}, () => {}).catch(error => error) })
    expect(failure).toMatchObject({ code: 'SAVE_REFUSED', outcome: 'not-applied', effectRefused: true })
    expect(await mock.api.realm.readFile(mountedView.filePath)).toBe(JSON.stringify(original))
    mounted.unmount()
    saveDrawingDraft(mountedView.filePath, mountedView.mountId, null)
    save.mockImplementationOnce(async (...args) => { await realSave(...args); return { ok: false, reason: 'error' } })
    const again = render(<ExcalidrawEditor relPath={mountedView.filePath} mountedView={{ ...mountedView, generation: 2 }} />)
    await waitFor(() => expect(drawingSession(mountedView.filePath)).toBeDefined())
    await act(async () => { failure = await drawingSession(mountedView.filePath)!.commit({ elements: [] }, JSON.stringify(original), async () => {}, () => {}).catch(error => error) })
    expect(failure).toBeInstanceOf(Error)
    expect(failure).not.toMatchObject({ outcome: 'not-applied' })
    expect(await mock.api.realm.readFile(mountedView.filePath)).not.toBe(JSON.stringify(original))
    again.unmount()
    saveDrawingDraft(mountedView.filePath, mountedView.mountId, null)
  })

  it('retains an unpublished command draft when its SVG export outlives the exact mounted owner', async () => {
    const path = 'Board.excalidraw.svg', source = svgContent(original)
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: source } })
    initRuntime(mock.api)
    const mounted = render(<ExcalidrawEditor relPath={path} mountedView={{ ...mountedView, filePath: path }} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    let finishExport!: (content: string) => void
    island.encode.mockReturnValueOnce(new Promise<string>(resolve => { finishExport = resolve }))
    const next = { ...original, elements: [] }
    const pending = drawingSession(path)!.commit(next, JSON.stringify(original)).catch(error => error)
    await waitFor(() => expect(island.encode).toHaveBeenCalled())
    mounted.unmount()
    expect(drawingDraft(path)?.json).toBe(JSON.stringify(next))
    await act(async () => { finishExport(svgContent(next)); await pending })
    expect(await mock.api.realm.readFile(path)).toBe(source)
    expect(mock.api.realm.editors.save).not.toHaveBeenCalled()
    expect(drawingDraft(path)?.json).toBe(JSON.stringify(next))
  })

  it('refuses a stale SVG export before owner-save and preserves both disk bytes and the newer scene', async () => {
    const path = 'Board.excalidraw.svg'
    const source = svgContent(original)
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: source } })
    initRuntime(mock.api)
    const save = vi.spyOn(mock.api.realm.editors, 'save')
    const mounted = render(<ExcalidrawEditor relPath={path} mountedView={{ ...mountedView, filePath: path }} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    let finishExport!: (content: string) => void
    const exported = new Promise<string>(resolve => { finishExport = resolve })
    island.encode.mockReturnValueOnce(exported)
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    const unloading = mock.runBeforeUnload().catch((error: Error) => error.message)
    await waitFor(() => expect(island.encode).toHaveBeenCalled())
    const next = { ...original, appState: { viewBackgroundColor: '#202020' } }
    act(() => { live = next; options.onChange() })
    await act(async () => { finishExport(svgContent({ ...original, elements: [] })); await unloading })
    expect(save).not.toHaveBeenCalled()
    expect(await mock.api.realm.readFile(path)).toBe(source)
    expect(drawingDraft(path)?.json).toBe(JSON.stringify(next))
    mounted.unmount()
  })
})

describe('drawing exports from the editor', () => {
  it('names exports after the drawing, writes the stock export into the realm and keeps an auto-export current', async () => {
    const path = 'Boards/Plan.excalidraw'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings: { exportScale: '2', exportDark: true, autoExport: 'png' }, files: { [path]: JSON.stringify(original), 'Boards/Taken.svg': '<svg/>' } })
    const call = vi.fn(async () => ({ size: 3 }))
    Object.assign(mock.api.backend, { call })
    initRuntime(mock.api)
    island.exportImage.mockReset().mockImplementation(async () => new Blob(['PNG'], { type: 'image/png' }))
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    expect(options.name).toBe('Plan')
    expect(options.exportDefaults).toMatchObject({ scale: 2, dark: true, background: true, embedScene: false })
    const save = options.realmSave!
    expect(await save.choose('Plan.png')).toBe('Boards/Plan.png')
    expect(await save.choose('Plan.excalidraw')).toBe('Boards/Plan 2.excalidraw')
    expect(await save.choose('Bad:name?.svg')).toBe('Boards/Bad-name-.svg')
    const menu = vi.spyOn(mock.api.ui, 'openMenu').mockResolvedValueOnce('copy').mockResolvedValueOnce('replace').mockResolvedValueOnce(null)
    expect(await save.choose('Taken.svg')).toBe('Boards/Taken 2.svg')
    expect(menu.mock.calls[0][0].map((item: { label?: string }) => item.label)).toEqual(['Replace Taken.svg', 'Keep both: save as Taken 2.svg'])
    expect(await save.choose('Taken.svg')).toBe('Boards/Taken.svg')
    expect(await save.choose('Taken.svg')).toBeNull()
    await save.write('Boards/Plan.png', new Blob(['PNG']))
    expect(call).toHaveBeenLastCalledWith('realm.writeBase64', { path: 'Boards/Plan.png', base64: btoa('PNG') })
    expect(save.saved('Boards/Plan.png')).toBe('Saved Boards/Plan.png')
    call.mockClear()
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    await act(async () => { await mock.runBeforeUnload() })
    await waitFor(() => expect(call).toHaveBeenCalledWith('realm.writeBase64', { path: 'Boards/Plan.png', base64: btoa('PNG') }))
    const [exported, exportOptions, owner] = island.exportImage.mock.lastCall!
    expect(exported).toMatchObject({ elements: [] })
    expect(exportOptions).toEqual({ format: 'png', scale: 2, padding: 10, background: true, dark: true, embedScene: false })
    expect(owner).toBe(document)
    expect(JSON.parse(await mock.api.realm.readFile(path))).not.toHaveProperty('appState.name')
  })

  it('reports a failed auto-export on the canvas and keeps the saved drawing', async () => {
    const path = 'Plan.excalidraw'
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings: { autoExport: 'svg' }, files: { [path]: JSON.stringify(original) } })
    Object.assign(mock.api.backend, { call: vi.fn(async () => ({ size: 1 })) })
    initRuntime(mock.api)
    island.exportImage.mockReset().mockRejectedValue(new Error('no fonts'))
    const toast = vi.fn()
    handle = { ...handle, toast }
    render(<ExcalidrawEditor relPath={path} />)
    await waitFor(() => expect(drawingSession(path)).toBeDefined())
    act(() => { live = { ...original, elements: [] }; options.onChange() })
    await act(async () => { await mock.runBeforeUnload() })
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Auto-export failed: no fonts'))
    expect(JSON.parse(await mock.api.realm.readFile(path)).elements).toEqual([])
  })
})

