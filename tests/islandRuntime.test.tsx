import * as React from 'react'
import { act } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { clearArea, mountEditor, visibleShare } from '../src/islandRuntime'

const library = vi.hoisted(() => ({ props: null as any, api: null as any, serialize: vi.fn(), restore: null as null | ((elements: any[], opts: any) => any[]) }))
vi.mock('@excalidraw/excalidraw/index.css', () => ({ default: '' }))
vi.mock('@excalidraw/excalidraw', () => ({
  Excalidraw: (props: any) => {
    library.props = props
    React.useLayoutEffect(() => { props.excalidrawAPI(library.api) }, [])
    return React.createElement('div', null,
      React.createElement('button', { 'data-testid': 'button-undo', 'aria-label': props.langCode === 'de-DE' ? 'Rückgängig machen' : 'Undo' }),
      React.createElement('button', { 'data-testid': 'button-redo', 'aria-label': props.langCode === 'de-DE' ? 'Wiederholen' : 'Redo' }))
  },
  serializeAsJSON: library.serialize,
  restoreElements: (elements: any[], _local: unknown, opts: unknown) => library.restore ? library.restore(elements, opts) : elements,
  getCommonBounds: (elements: { x: number; y: number; width: number; height: number }[]) => [Math.min(...elements.map((e) => e.x)), Math.min(...elements.map((e) => e.y)), Math.max(...elements.map((e) => e.x + e.width)), Math.max(...elements.map((e) => e.y + e.height))],
  CaptureUpdateAction: { NEVER: 'never', IMMEDIATELY: 'immediately' }
}))

describe('drawing island serialization lifecycle', () => {
  it('reuses scene serialization across callbacks and flushes, invalidates commands, and ignores retired callbacks', async () => {
    let elements = [{ id: 'shape', version: 1, versionNonce: 1, isDeleted: false }]
    let state = { viewBackgroundColor: '#fff', scrollX: 0 }
    let files = {}
    library.api = {
      getSceneElements: vi.fn(() => elements), getAppState: () => state, getFiles: () => files,
      addFiles: vi.fn(), updateScene: vi.fn((scene) => {
        elements = scene.elements ?? elements; state = { ...state, ...scene.appState }
      })
    }
    library.serialize.mockReset().mockImplementation((next, appState) => JSON.stringify({ elements: next, background: appState.viewBackgroundColor }))
    const host = document.createElement('div')
    document.body.append(host)
    const changed = vi.fn()
    const link = vi.fn()
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements, appState: state, files }, onChange: changed, onLinkOpen: link }) })
    expect(library.props.handleKeyboardGlobally).toBe(true)
    const mac = /Mac|iPhone|iPad/.test(navigator.platform)
    expect(host.querySelector('[data-testid="button-undo"]')).toHaveAttribute('data-drawing-tooltip', mac ? 'Undo (⌘Z)' : 'Undo (Ctrl+Z)')
    expect(host.querySelector('[data-testid="button-redo"]')).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+Shift+Z' : 'Control+Shift+Z')
    await act(async () => { handle.setLanguage('de') })
    expect(host.querySelector('[data-testid="button-undo"]')).toHaveAttribute('data-drawing-tooltip', mac ? 'Rückgängig machen (⌘Z)' : 'Rückgängig machen (Ctrl+Z)')
    const first = handle.serialize()
    for (let i = 0; i < 30; i++) {
      state = { ...state, scrollX: i }
      library.props.onChange(elements, state, files)
      expect(handle.serialize()).toBe(first)
    }
    expect(library.serialize).toHaveBeenCalledTimes(1)
    expect(library.api.getSceneElements).toHaveBeenCalledTimes(1)
    handle.updateScene({ elements: [{ ...elements[0], version: 2 }], files: { image: { id: 'image' } } }, true)
    expect(library.api.addFiles).toHaveBeenCalledWith([{ id: 'image' }])
    expect(library.api.updateScene).toHaveBeenLastCalledWith(expect.objectContaining({ captureUpdate: 'immediately' }))
    expect(handle.serialize()).not.toBe(first)
    expect(library.serialize).toHaveBeenCalledTimes(2)
    expect(handle.serialize()).toBe(handle.serialize())
    const count = changed.mock.calls.length
    handle.unmount()
    library.props.excalidrawAPI(library.api)
    library.props.onChange(elements, state, files)
    library.props.onLinkOpen({ link: 'Board.md' }, { preventDefault: vi.fn() })
    handle.restoreView({ scrollX: 10 })
    expect(handle.serialize()).toBe('')
    expect(changed).toHaveBeenCalledTimes(count)
    expect(link).not.toHaveBeenCalled()
    expect(library.api.updateScene).toHaveBeenCalledTimes(1)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
    host.remove()
  })
  it('shows texts re-measured once fonts load and saves their stored size until they are edited', async () => {
    const fonts = new EventTarget()
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    let measuredWidth = 140
    const measuredAs: unknown[] = []
    library.restore = (elements, opts) => elements.map((element) => {
      if (!opts?.refreshDimensions || element.type !== 'text') return { ...element }
      measuredAs.push({ containerId: element.containerId, autoResize: element.autoResize })
      return { ...element, x: 500, width: measuredWidth, height: 35, text: 'wrapped\nanew' }
    })
    const label = { id: 'label', type: 'text', x: 0, y: 0, width: 100, height: 25, text: 'Font family 3', containerId: 'box', autoResize: false, textAlign: 'center', verticalAlign: 'middle', version: 3, versionNonce: 7, isDeleted: false }
    const box = { id: 'box', type: 'rectangle', x: 0, y: 40, width: 50, height: 50, version: 1, versionNonce: 1, isDeleted: false }
    let elements: any[] = [label, box]
    const state = { isLoading: false, viewBackgroundColor: '#fff' }
    library.api = {
      getSceneElements: () => elements, getSceneElementsIncludingDeleted: () => elements, getAppState: () => state, getFiles: () => ({}),
      addFiles: vi.fn(), updateScene: vi.fn((scene) => { elements = scene.elements ?? elements })
    }
    library.serialize.mockReset().mockImplementation((next) => JSON.stringify(next.map((element: any) => [element.id, element.width])))
    const host = document.createElement('div')
    document.body.append(host)
    const changed = vi.fn()
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    try {
      await act(async () => { handle = await mountEditor(host, { initialData: { elements, appState: state }, onChange: changed, onLinkOpen: vi.fn() }) })
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
      expect(library.api.updateScene).toHaveBeenLastCalledWith(expect.objectContaining({ captureUpdate: 'never' }))
      // Measured as a free auto-sized copy of its own lines: the shown text keeps its words, wrapping and container.
      expect(measuredAs).toEqual([{ containerId: null, autoResize: true }])
      expect(elements[0]).toMatchObject({ id: 'label', x: -20, y: -5, width: 140, height: 35, text: 'Font family 3', containerId: 'box', autoResize: false, version: 3, versionNonce: 7 })
      expect(elements[1]).toBe(box)
      expect(handle.serialize()).toBe(JSON.stringify([['label', 100], ['box', 50]]))
      // A later font load measures again; the file still gets the size it was saved with.
      measuredWidth = 160
      await act(async () => { fonts.dispatchEvent(new Event('loadingdone')); await new Promise((resolve) => setTimeout(resolve, 1)) })
      expect(elements[0].width).toBe(160)
      library.props.onChange(elements, state, {})
      expect(handle.serialize()).toBe(JSON.stringify([['label', 100], ['box', 50]]))
      // Edited in place, as Excalidraw does: from then on the text is saved as shown.
      Object.assign(elements[0], { width: 170, version: 4, versionNonce: 8 })
      library.props.onChange(elements, state, {})
      expect(handle.serialize()).toBe(JSON.stringify([['label', 170], ['box', 50]]))
      const calls = library.api.updateScene.mock.calls.length
      handle.unmount()
      await act(async () => { fonts.dispatchEvent(new Event('loadingdone')); await new Promise((resolve) => setTimeout(resolve, 1)) })
      expect(library.api.updateScene).toHaveBeenCalledTimes(calls)
    } finally {
      library.restore = null
      delete (document as { fonts?: unknown }).fonts
      host.remove()
    }
  })
  it('commits view changes synchronously and keeps the selection when view mode flips', async () => {
    let state: any = { selectedElementIds: { c: true }, scrollX: 0, scrollY: 0, zoom: { value: 1 }, viewModeEnabled: false }
    library.api = {
      getSceneElements: () => [], getAppState: () => state, getFiles: () => ({}), addFiles: vi.fn(),
      updateScene: vi.fn((scene) => {
        const flipped = scene.appState.viewModeEnabled !== undefined && scene.appState.viewModeEnabled !== state.viewModeEnabled
        state = { ...state, ...scene.appState, ...(flipped ? { selectedElementIds: {} } : {}) }
      })
    }
    library.serialize.mockReset().mockReturnValue('{}')
    const host = document.createElement('div')
    document.body.append(host)
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: {}, onChange: vi.fn(), onLinkOpen: vi.fn() }) })
    handle.restoreView({ scrollX: 25, scrollY: -35, zoom: 0.75 })
    expect(handle.getView()).toEqual({ selectedIds: ['c'], scrollX: 25, scrollY: -35, zoom: 0.75, readOnly: false })
    handle.restoreView({ readOnly: true })
    expect(handle.getView()).toEqual({ selectedIds: ['c'], scrollX: 25, scrollY: -35, zoom: 0.75, readOnly: true })
    handle.restoreView({ readOnly: false })
    expect(handle.getView()).toEqual({ selectedIds: ['c'], scrollX: 25, scrollY: -35, zoom: 0.75, readOnly: false })
    handle.restoreView({ selectedIds: [], readOnly: true })
    expect(handle.getView().selectedIds).toEqual([])
    handle.unmount()
    host.remove()
  })
  it('settles `loaded` once the scene has loaded, and holds a view asked for earlier until then so the load does not undo it', async () => {
    const elements = [{ id: 'far', type: 'rectangle', x: 4000, y: 3000, width: 100, height: 50 }]
    let state: Record<string, unknown> = { isLoading: true, width: 800, height: 600, scrollX: 0, scrollY: 0, zoom: { value: 1 }, selectedElementIds: {}, viewModeEnabled: false }
    library.api = {
      getSceneElements: () => elements, getAppState: () => state, getFiles: () => ({}),
      updateScene: vi.fn((scene) => { state = { ...state, ...scene.appState } })
    }
    library.serialize.mockReset().mockReturnValue('{}')
    const host = document.createElement('div')
    document.body.append(host)
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements }, onChange: vi.fn(), onLinkOpen: vi.fn() }) })
    let loaded = false
    void handle.loaded!.then(() => { loaded = true })
    handle.restoreView({ zoom: 0.5 })
    handle.fitToContent()
    expect(library.api.updateScene).not.toHaveBeenCalled()
    // Excalidraw finishes loading its initial data and reports the change.
    state = { ...state, isLoading: false }
    await act(async () => { library.props.onChange(elements, state, {}); await handle.loaded })
    expect(loaded).toBe(true)
    // The fit asked for before the load centres the far element at 100 % once the scene is there.
    expect(handle.getView()).toMatchObject({ zoom: 1, scrollX: -3650, scrollY: -2725 })
    handle.restoreView({ zoom: 0.5, scrollX: 0, scrollY: 0 })
    expect(handle.revealElements(['far'])).toBe(true)
    // A jump magnifies its small target to fill the canvas, up to 200 %.
    expect(handle.getView()).toMatchObject({ selectedIds: ['far'], zoom: 2, scrollX: -3850, scrollY: -2875 })
    expect(handle.revealElements(['gone'])).toBe(false)
    handle.unmount()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
    host.remove()
  })

  it('measures how much of the content a view shows', () => {
    expect(visibleShare([0, 0, 100, 100], { x: 0, y: 0, width: 200, height: 200 })).toBe(1)
    expect(visibleShare([0, 0, 100, 100], { x: 50, y: 0, width: 200, height: 200 })).toBe(0.5)
    expect(visibleShare([0, 0, 100, 100], { x: 500, y: 500, width: 200, height: 200 })).toBe(0)
    expect(visibleShare([0, 0, 100, 0], { x: -10, y: -10, width: 60, height: 20 })).toBe(0.5)
  })

  it('frames the content when a restored view or a widened pane shows less than half of it, keeping a zoom that fits', async () => {
    const elements = [{ id: 'far', type: 'rectangle', x: 4000, y: 3000, width: 100, height: 50 }]
    let state: Record<string, unknown> = { isLoading: false, width: 800, height: 600, scrollX: 0, scrollY: 0, zoom: { value: 1 }, selectedElementIds: {}, viewModeEnabled: false }
    library.api = {
      getSceneElements: () => elements, getAppState: () => state, getFiles: () => ({}),
      updateScene: vi.fn((scene) => { state = { ...state, ...scene.appState } })
    }
    library.serialize.mockReset().mockReturnValue('{}')
    const host = document.createElement('div')
    document.body.append(host)
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements }, onChange: vi.fn(), onLinkOpen: vi.fn() }) })
    await act(async () => { library.props.onChange(elements, state, {}); await handle.loaded })
    handle.restoreView({ zoom: 0.5, scrollX: 0, scrollY: 0 })
    handle.keepContentInView!()
    expect(handle.getView()).toMatchObject({ zoom: 0.5, scrollX: -3250, scrollY: -2425 })
    // A view that shows the content stays as it is.
    handle.restoreView({ zoom: 0.5, scrollX: -3300, scrollY: -2425 })
    handle.keepContentInView!()
    expect(handle.getView()).toMatchObject({ zoom: 0.5, scrollX: -3300, scrollY: -2425 })
    // Narrow, the content is out of view; widening the pane brings it back.
    state = { ...state, width: 300, scrollX: -2000, scrollY: -2425 }
    await act(async () => { library.props.onChange(elements, state, {}) })
    expect(handle.getView()).toMatchObject({ scrollX: -2000 })
    state = { ...state, width: 900 }
    await act(async () => { library.props.onChange(elements, state, {}); await Promise.resolve() })
    expect(handle.getView()).toMatchObject({ zoom: 0.5, scrollX: -3150, scrollY: -2425 })
    handle.unmount()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
    host.remove()
  })

  it('frames fits and jumps in the part of the canvas the toolbar, style panel, sidebar and footer leave clear', () => {
    const root = document.createElement('div'), host = document.createElement('div')
    root.className = 'excalidraw'
    host.append(root)
    const box = (className: string, left: number, top: number, width: number, height: number) => {
      const element = document.createElement('div')
      element.className = className
      element.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) })
      root.append(element)
    }
    root.getBoundingClientRect = () => ({ left: 100, top: 50, width: 1000, height: 700, right: 1100, bottom: 750, x: 100, y: 50, toJSON: () => ({}) })
    expect(clearArea(host, 1000, 700)).toEqual({ x: 16, y: 16, width: 968, height: 668 })
    box('App-toolbar', 300, 66, 500, 44)
    box('App-menu__left', 116, 90, 200, 512)
    box('default-sidebar', 800, 50, 300, 700)
    box('layer-ui__wrapper__footer-left', 116, 704, 132, 36)
    box('App-bottom-bar', 0, 0, 0, 0)
    // Toolbar ends 60 px down, the style panel 216 px in, the sidebar starts at 700 and the footer at 654.
    expect(clearArea(host, 1000, 700)).toEqual({ x: 232, y: 76, width: 452, height: 562 })
    // Controls that would leave too little room fall back to the whole canvas.
    box('App-menu__left', 116, 90, 600, 512)
    expect(clearArea(host, 1000, 700)).toEqual({ x: 0, y: 0, width: 1000, height: 700 })
  })

  it('keeps a fitted drawing clear of the narrow layout\'s top tools, right rail and footer', () => {
    const host = document.createElement('div')
    const root = document.createElement('div')
    root.className = 'excalidraw excalidraw--mobile'
    host.append(root)
    const box = (className: string, left: number, top: number, width: number, height: number) => {
      const element = document.createElement('div')
      element.className = className
      element.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) })
      root.append(element)
    }
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 700, right: 600, bottom: 700, x: 0, y: 0, toJSON: () => ({}) })
    box('App-toolbar-container', 16, 16, 500, 44)
    box('mobile-misc-tools-container', 546, 80, 38, 110)
    box('App-bottom-bar', 14, 0, 576, 700)
    box('App-toolbar', 14, 680, 576, 16)
    // Top tools end at 60, the rail starts at 546, the footer toolbar at 680; the bottom bar's full-height wrapper is ignored.
    expect(clearArea(host, 600, 700)).toEqual({ x: 16, y: 76, width: 514, height: 588 })
    expect(clearArea(document.createElement('div'), 640, 480)).toEqual({ x: 0, y: 0, width: 640, height: 480 })
  })

  it('reports the native stats and grid toggles through control values and revisions', async () => {
    let state = { activeTool: { type: 'selection', locked: false }, penMode: false, openMenu: null, openDialog: null, openSidebar: null, selectedElementIds: {}, scrollX: 0, scrollY: 0, zoom: { value: 1 }, viewModeEnabled: false, gridSize: 20, gridModeEnabled: true, stats: { open: true, panels: 3 } }
    const native = { state: () => state, history: () => ({ undo: false, redo: false }), actions: () => [], receipt: () => null, forms: () => ({}) }
    library.api = { id: 'board', __valleyNative: native, getSceneElements: () => [], getAppState: () => state, getFiles: () => ({}) }
    library.serialize.mockReset().mockReturnValue('{}')
    const host = document.createElement('div')
    document.body.append(host)
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: {}, onChange: vi.fn(), onLinkOpen: vi.fn() }) })
    const open = handle.controls!()
    expect(open.values).toMatchObject({ statsOpen: true, gridModeEnabled: true, gridSize: 20 })
    expect(open.values).not.toHaveProperty('showStats')
    state = { ...state, gridModeEnabled: false, stats: { ...state.stats, open: false } }
    const closed = handle.controls!()
    expect(closed.values).toMatchObject({ statsOpen: false, gridModeEnabled: false })
    expect(closed.revision).not.toBe(open.revision)
    handle.unmount()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
    host.remove()
  })
  it('registers the host clipboard writer on the native bridge and removes it on unmount', async () => {
    const off = vi.fn(), clipboard = vi.fn(() => off)
    library.api = { id: 'board', __valleyNative: { clipboard }, getSceneElements: () => [], getAppState: () => ({}), getFiles: () => ({}) }
    library.serialize.mockReset().mockReturnValue('{}')
    const host = document.createElement('div')
    document.body.append(host)
    const writeClipboardText = vi.fn(async () => {})
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: {}, onChange: vi.fn(), onLinkOpen: vi.fn(), writeClipboardText }) })
    expect(clipboard).toHaveBeenCalledOnce()
    expect(clipboard).toHaveBeenCalledWith(writeClipboardText)
    expect(off).not.toHaveBeenCalled()
    handle.unmount()
    expect(off).toHaveBeenCalledOnce()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
    host.remove()
  })
  it('serializes nothing while the native scene is still loading its initial data', async () => {
    const loaded = [{ id: 'shape', version: 1, versionNonce: 1, isDeleted: false }]
    let elements: typeof loaded = [], state = { isLoading: true, viewBackgroundColor: '#fff' }
    library.api = { getSceneElements: () => elements, getAppState: () => state, getFiles: () => ({}) }
    library.serialize.mockReset().mockImplementation(next => JSON.stringify(next))
    const host = document.createElement('div')
    document.body.append(host)
    const seen: string[] = []
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements: loaded }, onChange: () => seen.push(handle?.serialize() ?? ''), onLinkOpen: vi.fn() }) })
    expect(seen).toEqual([''])
    expect(handle.serialize()).toBe('')
    elements = loaded; state = { ...state, isLoading: false }
    library.props.onChange(elements, state, {})
    expect(seen.at(-1)).toBe(JSON.stringify(loaded))
    handle.unmount()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)) })
    host.remove()
  })

  it('accepts realm links as embedded files, draws them through the editor and inserts realm pictures and files at the middle of the view', async () => {
    let elements: any[] = []
    const state = { viewBackgroundColor: '#fff', scrollX: -100, scrollY: -50, zoom: { value: 2 }, width: 800, height: 600, isLoading: false }
    const addFiles = vi.fn()
    library.api = {
      getSceneElements: () => elements, getSceneElementsIncludingDeleted: () => elements, getAppState: () => state, getFiles: () => ({}), addFiles,
      updateScene: vi.fn((scene) => { elements = scene.elements ?? elements; Object.assign(state, scene.appState ?? {}) }), setToast: vi.fn()
    }
    library.serialize.mockReset().mockImplementation(() => '{}')
    const host = document.createElement('div')
    document.body.append(host)
    const cleanup = vi.fn()
    const renderRealmEmbed = vi.fn((container: HTMLElement) => { container.textContent = 'preview'; return cleanup })
    const changed = vi.fn()
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements: [] }, onChange: changed, onLinkOpen: vi.fn(), renderRealmEmbed }) })
    expect(library.props.validateEmbeddable('[[Notes/Plan.md]]')).toBe(true)
    expect(library.props.validateEmbeddable('https://example.com')).toBeUndefined()
    expect(library.props.renderEmbeddable({ id: 'web', link: 'https://example.com' })).toBeNull()
    const embed = document.createElement('div')
    document.body.append(embed)
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(embed)
    await act(async () => { root.render(library.props.renderEmbeddable({ id: 'note', link: '[[Notes/Plan.md]]', customData: { realmFile: 'Notes/Plan.md' } })) })
    expect(renderRealmEmbed).toHaveBeenCalledWith(expect.any(HTMLElement), '[[Notes/Plan.md]]', { id: 'note', customData: { realmFile: 'Notes/Plan.md' } })
    expect(embed.textContent).toBe('preview')
    await act(async () => { root.unmount() })
    expect(cleanup).toHaveBeenCalled()

    const OriginalImage = window.Image
    window.Image = class { naturalWidth = 1280; naturalHeight = 640; onload: (() => void) | null = null; set src(_value: string) { setTimeout(() => this.onload?.()) } } as unknown as typeof Image
    let imageId = ''
    await act(async () => { imageId = await handle.insertImage!({ dataURL: 'data:image/png;base64,AA==', mimeType: 'image/png' }, { link: '[[Pictures/Map.png]]', customData: { realmFile: 'Pictures/Map.png' } }) })
    window.Image = OriginalImage
    const image = elements.find((element) => element.id === imageId)
    expect(image).toMatchObject({ type: 'image', status: 'saved', width: 640, height: 320, x: 100 + 200 - 320, y: 50 + 150 - 160, link: '[[Pictures/Map.png]]', customData: { realmFile: 'Pictures/Map.png' } })
    expect(addFiles).toHaveBeenCalledWith([expect.objectContaining({ id: image.fileId, mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' })])
    expect(state).toMatchObject({ selectedElementIds: { [imageId]: true } })
    let embedId = ''
    act(() => { embedId = handle.insertEmbeddable!({ link: '[[Notes/Plan.md]]', customData: { realmFile: 'Notes/Plan.md' } }) })
    expect(elements.find((element) => element.id === embedId)).toMatchObject({ type: 'embeddable', width: 560, height: 420, link: '[[Notes/Plan.md]]' })
    expect(elements).toHaveLength(2)
    expect(changed).toHaveBeenCalled()
    handle.unmount()
  })

  it('changes and adds elements as one undo step, with new picture data', async () => {
    let elements: any[] = [{ id: 'pic', type: 'image', fileId: 'f1', x: 0, y: 0, width: 100, height: 50, isDeleted: false, version: 3 }, { id: 'gone', type: 'rectangle', x: 0, y: 0, width: 1, height: 1, isDeleted: true }]
    const state = { viewBackgroundColor: '#fff', scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 1600, height: 1000, isLoading: false }
    const addFiles = vi.fn(), updateScene = vi.fn((scene) => { elements = scene.elements ?? elements; Object.assign(state, scene.appState ?? {}) })
    library.api = { getSceneElements: () => elements.filter((element) => !element.isDeleted), getSceneElementsIncludingDeleted: () => elements, getAppState: () => state, getFiles: () => ({ f1: { mimeType: 'image/png', dataURL: 'data:,' } }), addFiles, updateScene, setToast: vi.fn() }
    library.serialize.mockReset().mockImplementation(() => '{}')
    const host = document.createElement('div')
    document.body.append(host)
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements: [] }, onChange: vi.fn(), onLinkOpen: vi.fn() }) })
    let ids: string[] = []
    act(() => { ids = handle.editElements!((live, files, place) => {
      expect(live.map((element) => element.id)).toEqual(['pic'])
      expect(Object.keys(files)).toEqual(['f1'])
      const spot = place({ width: 100, height: 50 })
      return { elements: [{ ...live[0], width: 200 }, { ...live[0], id: 'copy', fileId: 'f2', ...spot }], files: [{ id: 'f2', mimeType: 'image/png', dataURL: 'data:,' }] }
    }) })
    expect(ids).toEqual(['pic', 'copy'])
    expect(addFiles.mock.calls[0][0][0]).toMatchObject({ id: 'f2' })
    expect(elements.map((element) => element.id)).toEqual(['pic', 'gone', 'copy'])
    expect(elements[0]).toMatchObject({ width: 200, version: 4 })
    const copy = elements[2]
    expect(copy.x + copy.width <= 0 || copy.x >= 200 || copy.y + copy.height <= 0 || copy.y >= 50).toBe(true)
    expect(updateScene.mock.calls.at(-1)![0].captureUpdate).toBeDefined()
    expect(state).toMatchObject({ selectedElementIds: { pic: true, copy: true } })
    act(() => { expect(handle.editElements!(() => ({ elements: [] }))).toEqual([]) })
    handle.unmount()
  })

  it('places inserts free of what is already drawn and frames PDF pages with room for their link icons', async () => {
    let elements: any[] = [{ id: 'old', type: 'rectangle', x: 150, y: 120, width: 300, height: 160, isDeleted: false }]
    const state = { viewBackgroundColor: '#fff', scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 1600, height: 1000, isLoading: false }
    const scrollToContent = vi.fn()
    library.api = {
      getSceneElements: () => elements.filter((element) => !element.isDeleted), getSceneElementsIncludingDeleted: () => elements, getAppState: () => state, getFiles: () => ({}), addFiles: vi.fn(),
      updateScene: vi.fn((scene) => { elements = scene.elements ?? elements; Object.assign(state, scene.appState ?? {}) }), setToast: vi.fn(), scrollToContent
    }
    library.serialize.mockReset().mockImplementation(() => '{}')
    const host = document.createElement('div')
    document.body.append(host)
    let handle!: Awaited<ReturnType<typeof mountEditor>>
    await act(async () => { handle = await mountEditor(host, { initialData: { elements: [] }, onChange: vi.fn(), onLinkOpen: vi.fn() }) })
    const picture = (width: number, height: number, link: string) => ({ file: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, width, height, element: { link, customData: {} } })
    const box = (element: any) => ({ x: element.x, y: element.y, width: element.width, height: element.height })
    const apart = (a: any, b: any) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

    let pages: string[] = []
    act(() => { pages = handle.insertPictures!([picture(300, 400, '[[Docs/P.pdf#page=1]]'), picture(300, 400, '[[Docs/P.pdf#page=2]]')], { columns: 2, gap: 20, frames: ['P – page 1', 'P – page 2'] }) })
    const frames = elements.filter((element) => element.type === 'frame')
    expect(frames).toHaveLength(2)
    pages.forEach((id, index) => {
      const image = elements.find((element) => element.id === id), frame = frames[index]
      expect(image.frameId).toBe(frame.id)
      expect(box(frame)).toEqual({ x: image.x - 32, y: image.y - 32, width: 300 + 64, height: 400 + 64 })
    })
    // The first page's link icon sits in its frame's margin; the second frame and its title start a gap further on.
    expect(frames[1].x - (elements.find((element) => element.id === pages[0]).x + 300)).toBe(32 + 20)

    let formula: string[] = []
    act(() => { formula = handle.insertPictures!([picture(240, 80, '')], { columns: 1, gap: 0 }) })
    let shapes: string[] = []
    // The SVG says 120 × 120, but its line reaches 300 to the right: the group is placed by what it really covers.
    act(() => { shapes = handle.insertShapes!([
      { type: 'rectangle', x: 0, y: 0, width: 120, height: 120, strokeColor: '#000', backgroundColor: 'transparent' } as never,
      { type: 'line', x: 0, y: 60, width: 300, height: 0, points: [[0, 0], [300, 0]], strokeColor: '#000', backgroundColor: 'transparent' } as never
    ], { width: 120, height: 120 }) })
    const groupBox = (() => { const members = elements.filter((element) => shapes.includes(element.id)); const x = Math.min(...members.map((m) => m.x)), y = Math.min(...members.map((m) => m.y)); return { x, y, width: Math.max(...members.map((m) => m.x + m.width)) - x, height: Math.max(...members.map((m) => m.y + m.height)) - y } })()
    expect(groupBox.width).toBe(300)
    const placed = [box(elements[0]), ...frames.map(box), box(elements.find((element) => element.id === formula[0])), groupBox]
    for (let a = 0; a < placed.length; a++) for (let b = a + 1; b < placed.length; b++) expect(apart(placed[a], placed[b])).toBe(true)
    expect(scrollToContent).not.toHaveBeenCalled()
    handle.unmount()
  })
})
