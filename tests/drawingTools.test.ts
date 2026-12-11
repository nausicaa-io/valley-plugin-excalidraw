import { describe, expect, it, vi } from 'vitest'
import { bucketColor, bucketPatch, elementAtPoint, hitsElement, installDrawingTools, recognizeStroke, stickyNotePlace, STICKY_NOTE, strokePoints, type ToolsApi, type ToolsLibrary } from '../src/drawingTools'

const box = (id: string, type: string, x = 0, y = 0, width = 100, height = 50, extra: Record<string, unknown> = {}) => ({ id, type, x, y, width, height, ...extra })
const circle = (n: number, cx: number, cy: number, rx: number, ry: number) => Array.from({ length: n + 1 }, (_, i) => [cx + rx * Math.cos(2 * Math.PI * i / n), cy + ry * Math.sin(2 * Math.PI * i / n)] as [number, number])
const path = (corners: [number, number][], steps = 12) => corners.slice(1).flatMap((end, index) => Array.from({ length: steps }, (_, step) => {
  const start = corners[index], t = (step + 1) / steps
  return [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t] as [number, number]
})).reduce<[number, number][]>((all, point) => [...all, point], [corners[0]])

describe('drawing tool geometry', () => {
  it('hits closed shapes by their outline, rotation included, and strokes within their width', () => {
    expect(hitsElement(box('r', 'rectangle'), 50, 25)).toBe(true)
    expect(hitsElement(box('r', 'rectangle'), 120, 25)).toBe(false)
    expect(hitsElement(box('e', 'ellipse'), 2, 2, 0)).toBe(false)
    expect(hitsElement(box('e', 'ellipse'), 50, 25, 0)).toBe(true)
    expect(hitsElement(box('d', 'diamond'), 5, 5, 0)).toBe(false)
    expect(hitsElement(box('d', 'diamond'), 50, 10, 0)).toBe(true)
    const tilted = box('t', 'rectangle', 0, 45, 100, 10, { angle: Math.PI / 2 })
    expect(hitsElement(tilted, 50, 5, 0)).toBe(true)
    expect(hitsElement(tilted, 5, 50, 0)).toBe(false)
    const stroke = box('s', 'line', 10, 10, 100, 0, { points: [[0, 0], [100, 0]], strokeWidth: 4 })
    expect(hitsElement(stroke, 60, 12, 0)).toBe(true)
    expect(hitsElement(stroke, 60, 30, 0)).toBe(false)
    expect(hitsElement(box('gone', 'rectangle', 0, 0, 100, 50, { isDeleted: true }), 50, 25)).toBe(false)
  })

  it('picks the topmost element under the point', () => {
    const elements = [box('below', 'rectangle'), box('above', 'ellipse', 25, 0)]
    expect(elementAtPoint(elements, 60, 25)?.id).toBe('above')
    expect(elementAtPoint(elements, 5, 25)?.id).toBe('below')
    expect(elementAtPoint(elements, 500, 500)).toBeNull()
  })

  it('reads a closed stroke as the ellipse, rectangle or diamond it resembles', () => {
    expect(recognizeStroke(circle(48, 100, 100, 60, 40))).toMatchObject({ type: 'ellipse', x: 40, y: 60, width: 120, height: 80 })
    expect(recognizeStroke(path([[0, 0], [200, 0], [200, 100], [0, 100], [0, 0]]))).toMatchObject({ type: 'rectangle', x: 0, y: 0, width: 200, height: 100 })
    expect(recognizeStroke(path([[100, 0], [200, 60], [100, 120], [0, 60], [100, 0]]))).toMatchObject({ type: 'diamond', width: 200, height: 120 })
  })

  it('reads an open stroke as a straight line or a polyline through its corners, and refuses scribbles and dots', () => {
    const wobbly = Array.from({ length: 30 }, (_, i) => [i * 10, (i % 2) * 3] as [number, number])
    expect(recognizeStroke(wobbly)).toEqual({ type: 'line', x: 0, y: 0, points: [[0, 0], [290, 3]] })
    const elbow = recognizeStroke(path([[0, 0], [100, 0], [100, 100]]))
    expect(elbow).toMatchObject({ type: 'line', x: 0, y: 0 })
    expect(elbow && 'points' in elbow && elbow.points.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[0, 0], [100, 0], [100, 100]])
    expect(recognizeStroke([[0, 0], [2, 2], [3, 1]])).toBeNull()
    expect(recognizeStroke([[0, 0]])).toBeNull()
    const scribble = Array.from({ length: 80 }, (_, i) => [((i * 37) % 97) * 2, ((i * 53) % 89) * 2] as [number, number])
    scribble.push([...scribble[0]] as [number, number])
    expect(recognizeStroke(scribble)).toBeNull()
  })

  it('turns stroke points into scene points, rotation included', () => {
    const points = strokePoints(box('f', 'freedraw', 10, 20, 100, 0, { points: [[0, 0], [100, 0]], angle: Math.PI / 2 }))
    expect(points.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[60, -30], [60, 70]])
  })

  it('fills shapes and closed strokes with the background colour, and colours text and open lines', () => {
    const state = { currentItemBackgroundColor: '#ffc9c9', currentItemStrokeColor: '#1971c2', currentItemFillStyle: 'hachure' }
    expect(bucketColor({ currentItemBackgroundColor: 'transparent', currentItemStrokeColor: '#1971c2' })).toBe('#a5d8ff')
    expect(bucketColor({ currentItemBackgroundColor: 'transparent', currentItemStrokeColor: '#1e1e1e' })).toBe('#e9ecef')
    expect(bucketPatch(box('r', 'rectangle', 0, 0, 1, 1, { backgroundColor: 'transparent' }), state)).toEqual({ backgroundColor: '#ffc9c9', fillStyle: 'hachure' })
    expect(bucketPatch(box('r', 'rectangle', 0, 0, 1, 1, { backgroundColor: '#fff', fillStyle: 'cross-hatch' }), state)).toEqual({ backgroundColor: '#ffc9c9', fillStyle: 'cross-hatch' })
    expect(bucketPatch(box('r', 'rectangle', 0, 0, 1, 1, { backgroundColor: '#ffc9c9' }), state)).toBeNull()
    expect(bucketPatch(box('loop', 'freedraw', 0, 0, 10, 10, { points: [[0, 0], [10, 0], [10, 10], [1, 1]] }), state)).toMatchObject({ backgroundColor: '#ffc9c9' })
    expect(bucketPatch(box('t', 'text', 0, 0, 1, 1, { strokeColor: '#000' }), state)).toEqual({ strokeColor: '#1971c2' })
    expect(bucketPatch(box('a', 'arrow', 0, 0, 1, 1, { points: [[0, 0], [10, 0]] }), state)).toEqual({ strokeColor: '#1971c2' })
    expect(bucketPatch(box('i', 'image'), state)).toBeNull()
    expect(bucketPatch(box('l', 'rectangle', 0, 0, 1, 1, { locked: true }), state)).toBeNull()
  })

  it('places a sticky note on the pointer, or the middle of the view when the pointer is off the canvas', () => {
    const view = { width: 800, height: 600, scrollX: -100, scrollY: 50, zoom: 2 }
    expect(stickyNotePlace(view, { x: 400, y: 200 })).toEqual({ x: 300 - STICKY_NOTE.width / 2, y: 50 - STICKY_NOTE.height / 2 })
    expect(stickyNotePlace(view, null)).toEqual({ x: 300 - STICKY_NOTE.width / 2, y: 100 - STICKY_NOTE.height / 2 })
    expect(stickyNotePlace(view, { x: -5, y: 10 })).toEqual(stickyNotePlace(view, null))
  })
})

describe('drawing tools on a mounted editor', () => {
  function setup(elements: any[], state: Record<string, unknown> = {}) {
    const host = document.createElement('div')
    const canvas = document.createElement('canvas')
    canvas.className = 'excalidraw__canvas interactive'
    host.append(canvas)
    document.body.append(host)
    let scene = elements
    let appState: any = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 800, height: 600, offsetLeft: 0, offsetTop: 0, viewModeEnabled: false, selectedElementIds: {}, activeTool: { type: 'selection' }, currentItemBackgroundColor: '#ffc9c9', currentItemStrokeColor: '#1971c2', currentItemFillStyle: 'solid', ...state }
    let next = 0
    const api: ToolsApi = {
      getSceneElements: () => scene.filter((element) => !element.isDeleted),
      getSceneElementsIncludingDeleted: () => scene,
      getAppState: () => appState,
      updateScene: vi.fn((update) => { if (update.elements) scene = [...update.elements]; if (update.appState) appState = { ...appState, ...update.appState } }),
      setToast: vi.fn(),
      setActiveTool: vi.fn((tool) => { appState = { ...appState, activeTool: tool } })
    }
    const lib: ToolsLibrary = {
      convertToExcalidrawElements: (skeletons) => skeletons.map((skeleton) => ({ id: `new-${++next}`, angle: 0, ...skeleton }) as any),
      newElementWith: (element, patch) => ({ ...element, ...patch }),
      CaptureUpdateAction: { IMMEDIATELY: 'immediately' }
    }
    const changed = vi.fn()
    const tools = installDrawingTools(host, () => api, lib, (key) => `text:${key}`, changed)
    const key = (key: string, init: KeyboardEventInit = {}) => { const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }); document.body.dispatchEvent(event); return event }
    return { host, canvas, api, tools, key, changed, scene: () => scene, state: () => appState, setState: (patch: Record<string, unknown>) => { appState = { ...appState, ...patch } } }
  }

  it('adds a yellow sticky note under the pointer with N, selects it and starts typing into it', async () => {
    const t = setup([box('existing', 'rectangle')])
    t.host.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 200, bubbles: true }))
    const enter = vi.fn()
    document.addEventListener('keydown', (event) => { if (event.key === 'Enter') enter() })
    const event = t.key('n')
    expect(event.defaultPrevented).toBe(true)
    const note = t.scene()[1]
    expect(note).toMatchObject({ type: 'rectangle', backgroundColor: STICKY_NOTE.backgroundColor, fillStyle: 'solid', x: 300 - STICKY_NOTE.width / 2, y: 200 - STICKY_NOTE.height / 2 })
    expect(t.state().selectedElementIds).toEqual({ [note.id]: true })
    expect(t.api.updateScene).toHaveBeenLastCalledWith(expect.objectContaining({ captureUpdate: 'immediately' }))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(enter).toHaveBeenCalledTimes(1)
    t.tools.dispose()
  })

  it('leaves the keys alone while typing, with a modifier, in view mode or in a dialog', () => {
    const t = setup([])
    const input = document.createElement('input')
    t.host.append(input)
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }))
    input.blur()
    t.key('n', { metaKey: true })
    t.setState({ viewModeEnabled: true }); t.key('n'); t.key('b')
    t.setState({ viewModeEnabled: false, openDialog: { name: 'help' } }); t.key('n')
    t.setState({ openDialog: null, editingTextElement: { id: 'x' } }); t.key('n')
    t.setState({ editingTextElement: null })
    t.host.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })); t.key('n')
    window.dispatchEvent(new PointerEvent('pointerup', { button: 0 }))
    expect(t.api.updateScene).not.toHaveBeenCalled()
    expect(t.tools.bucket).toBe(false)
    t.key('n')
    expect(t.api.updateScene).toHaveBeenCalledTimes(1)
    t.tools.dispose()
  })

  it('fills the clicked shape with B, through the bound text to its container, and stops on Escape', () => {
    const t = setup([box('shape', 'rectangle', 0, 0, 200, 100, { backgroundColor: 'transparent' }), box('label', 'text', 50, 40, 100, 20, { containerId: 'shape', strokeColor: '#000' })], { activeTool: { type: 'rectangle' } })
    t.key('b')
    expect(t.tools.bucket).toBe(true)
    expect(t.api.setActiveTool).toHaveBeenCalledWith({ type: 'selection' })
    expect(t.host.classList.contains('excalidraw-bucket-active')).toBe(true)
    expect(t.api.setToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'text:bucketHint' }))
    const down = new PointerEvent('pointerdown', { clientX: 100, clientY: 50, button: 0, bubbles: true, cancelable: true })
    t.canvas.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    expect(t.scene()[0]).toMatchObject({ backgroundColor: '#ffc9c9', fillStyle: 'solid' })
    expect(t.scene()[1].strokeColor).toBe('#000')
    t.canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 700, clientY: 500, button: 0, bubbles: true, cancelable: true }))
    expect(t.api.updateScene).toHaveBeenCalledTimes(1)
    t.key('Escape')
    expect(t.tools.bucket).toBe(false)
    expect(t.host.classList.contains('excalidraw-bucket-active')).toBe(false)
    const after = new PointerEvent('pointerdown', { clientX: 100, clientY: 50, button: 0, bubbles: true, cancelable: true })
    t.canvas.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
    expect(t.changed).toHaveBeenCalledTimes(2)
    t.tools.dispose()
  })

  it('replaces the selected freehand strokes with recognised shapes in place with Shift+X, keeping their style', () => {
    const loop = circle(40, 50, 50, 50, 30).map(([x, y]) => [x - 0, y - 20] as [number, number])
    const t = setup([
      box('before', 'rectangle'),
      box('stroke', 'freedraw', 0, 20, 100, 60, { points: loop, strokeColor: '#e03131', strokeWidth: 4, roughness: 2 }),
      box('after', 'rectangle')
    ], { selectedElementIds: { stroke: true } })
    t.key('X', { shiftKey: true })
    const scene = t.scene()
    expect(scene.map((element) => element.id)).toEqual(['before', 'stroke', 'new-1', 'after'])
    expect(scene[1].isDeleted).toBe(true)
    expect(scene[2]).toMatchObject({ type: 'ellipse', strokeColor: '#e03131', strokeWidth: 4, roughness: 2 })
    expect(t.state().selectedElementIds).toEqual({ 'new-1': true })
    t.tools.dispose()
  })

  it('says what is missing when Shift+X has no stroke or no recognisable shape', () => {
    const t = setup([box('shape', 'rectangle'), box('dot', 'freedraw', 0, 0, 2, 2, { points: [[0, 0], [2, 2]] })], { selectedElementIds: { shape: true } })
    t.key('X', { shiftKey: true })
    expect(t.api.setToast).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'text:shapeSelect' }))
    t.setState({ selectedElementIds: { dot: true } })
    t.key('X', { shiftKey: true })
    expect(t.api.setToast).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'text:shapeNone' }))
    expect(t.api.updateScene).not.toHaveBeenCalled()
    t.tools.dispose()
  })

  it('stops listening once disposed', () => {
    const t = setup([])
    t.tools.dispose()
    t.key('n')
    expect(t.api.updateScene).not.toHaveBeenCalled()
  })
})

describe('links inside text elements', () => {
  it('finds wikilinks, Markdown links and web addresses with their spans', async () => {
    const { textLinks } = await import('../src/drawingTools')
    const text = 'See [[Plugin|the plugin]] and [docs](Folder/My%20Note.md), also <https://example.com/a?b=1>. ![[Pic.png]] [x](<Other Note.md>)'
    expect(textLinks(text).map((link) => link.href)).toEqual(['[[Plugin|the plugin]]', 'Folder/My Note.md', 'https://example.com/a?b=1', '[[Pic.png]]', 'Other Note.md'])
    expect(textLinks('a [[Long\nName]] b')).toEqual([{ href: '[[Long Name]]', start: 2, end: 15 }])
    expect(textLinks('[[A]](B)')).toEqual([{ href: '[[A]]', start: 0, end: 5 }])
    expect(textLinks('nothing here')).toEqual([])
  })

  it('picks the only link, the link under the pointer, or the nearest on the clicked line', async () => {
    const { textLinkAt } = await import('../src/drawingTools')
    const one = { id: 't', type: 'text', x: 0, y: 0, width: 200, height: 20, text: 'See [[Plugin]] here', originalText: 'See [[Plugin]] here' }
    expect(textLinkAt(one, 5, 10)).toBe('[[Plugin]]')
    const text = '[[First]] and [[Second]]\nplain line'
    const two = { id: 't', type: 'text', x: 0, y: 0, width: 240, height: 40, text, originalText: text, textAlign: 'left' }
    expect(textLinkAt(two, 20, 5)).toBe('[[First]]')
    expect(textLinkAt(two, 200, 5)).toBe('[[Second]]')
    expect(textLinkAt(two, 120, 5)).toBe('[[Second]]')
    expect(textLinkAt(two, 50, 30)).toBeNull()
    expect(textLinkAt({ ...two, textAlign: 'right', width: 480 }, 20, 5)).toBe('[[First]]')
    expect(textLinkAt({ ...one, text: 'plain', originalText: 'plain' }, 5, 5)).toBeNull()
  })

  it('opens a text link on Cmd/Ctrl-click in the editor and a plain click in view mode, and shows a pointer over it', async () => {
    const { installTextLinks } = await import('../src/drawingTools')
    const host = document.createElement('div')
    const canvas = document.createElement('canvas')
    canvas.className = 'excalidraw__canvas interactive'
    host.append(canvas)
    document.body.append(host)
    let state: any = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 800, height: 600, offsetLeft: 0, offsetTop: 0, viewModeEnabled: false, selectedElementIds: {} }
    const element = { id: 'label', type: 'text', x: 0, y: 0, width: 200, height: 20, text: 'See [[Plugin]] here', originalText: 'See [[Plugin]] here' }
    const api = { getSceneElements: () => [element], getSceneElementsIncludingDeleted: () => [element], getAppState: () => state, updateScene: vi.fn(), setToast: vi.fn(), setActiveTool: vi.fn() } as unknown as ToolsApi
    const open = vi.fn()
    const off = installTextLinks(host, () => api, open)
    const down = (init: PointerEventInit) => { const event = new PointerEvent('pointerdown', { clientX: 50, clientY: 10, button: 0, bubbles: true, cancelable: true, ...init }); canvas.dispatchEvent(event); return event }
    expect(down({}).defaultPrevented).toBe(false)
    expect(open).not.toHaveBeenCalled()
    expect(down({ metaKey: true }).defaultPrevented).toBe(true)
    expect(open).toHaveBeenLastCalledWith('[[Plugin]]', 'label', false)
    down({ ctrlKey: true, shiftKey: true })
    expect(open).toHaveBeenLastCalledWith('[[Plugin]]', 'label', true)
    canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 10, metaKey: true, bubbles: true }))
    expect(host.classList.contains('excalidraw-text-link-hover')).toBe(true)
    expect(host.querySelector('.excalidraw-text-link-tip')?.textContent).toBe('[[Plugin]]')
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta' }))
    expect(host.classList.contains('excalidraw-text-link-hover')).toBe(false)
    expect(host.querySelector('.excalidraw-text-link-tip')).toBeNull()
    state = { ...state, viewModeEnabled: true }
    down({})
    expect(open).toHaveBeenLastCalledWith('[[Plugin]]', 'label', false)
    down({ metaKey: true })
    expect(open).toHaveBeenLastCalledWith('[[Plugin]]', 'label', true)
    expect(down({ clientX: 500 }).defaultPrevented).toBe(false)
    off()
    down({ metaKey: true })
    expect(open).toHaveBeenCalledTimes(4)
  })
})
