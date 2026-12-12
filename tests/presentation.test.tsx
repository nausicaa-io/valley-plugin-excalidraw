import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { fireEvent, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { fitFrame, frameOnScreen, frameTitle, installPresentation, presentationFrames, slideForKey, type PresentationApi } from '../src/presentation'
import { findInDrawing, registerNavigateCommands } from '../src/navigateCommands'
import { initRuntime } from '../src/runtime'
import { registerDrawingSession } from '../src/session'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: vi.fn() }))

const frame = (id: string, x: number, name?: string, extra: Record<string, unknown> = {}) => ({ id, type: 'frame', x, y: 0, width: 400, height: 300, ...(name === undefined ? {} : { name }), ...extra })
const scene = [
  frame('f1', 0, 'Intro'),
  { id: 't1', type: 'text', x: 10, y: 10, width: 50, height: 20, text: 'Hello world', originalText: 'Hello world', frameId: 'f1' },
  { id: 'gone', type: 'frame', x: 0, y: 0, width: 10, height: 10, isDeleted: true },
  frame('f2', 500, ''),
  { id: 'r1', type: 'rectangle', x: 600, y: 10, width: 50, height: 50, link: 'https://example.com/world' },
  { id: 'm1', type: 'magicframe', x: 1000, y: 0, width: 200, height: 100, name: 'Outro' }
]

function fakeEditor(elements: unknown[] = scene) {
  let state = { width: 1000, height: 600, scrollX: 5, scrollY: 6, zoom: { value: 1.5 }, viewModeEnabled: false, zenModeEnabled: false, selectedElementIds: { t1: true } as Record<string, boolean>, frameRendering: { enabled: true, name: true, outline: true, clip: true } }
  const updates: Record<string, unknown>[] = []
  const toasts: string[] = []
  const scrolled: ((x: number, y: number, zoom: { value: number }) => void)[] = []
  const api: PresentationApi = {
    onScrollChange: (callback) => { scrolled.push(callback); return () => { scrolled.splice(scrolled.indexOf(callback), 1) } },
    getSceneElements: () => elements,
    getAppState: () => state,
    updateScene: ({ appState }) => { updates.push(appState); state = { ...state, ...appState } as typeof state },
    setToast: (toast) => { if (toast) toasts.push(toast.message) }
  }
  return { api, updates, toasts, scrolled, state: () => state }
}

afterEach(() => { document.body.innerHTML = '' })

describe('frames as slides', () => {
  it('takes live frames in the order they were added and names unnamed ones by number', () => {
    const frames = presentationFrames(scene)
    expect(frames.map((element) => element.id)).toEqual(['f1', 'f2', 'm1'])
    expect(frames.map((element, index) => frameTitle(element, index, (n) => `Frame ${n}`))).toEqual(['Intro', 'Frame 2', 'Outro'])
    expect(presentationFrames([{ id: 'x', type: 'frame', x: 0, y: 0, width: 0, height: 10 }, null, 'text'])).toEqual([])
  })

  it('fits a frame into the view, centred, with a margin', () => {
    const fit = fitFrame({ x: 100, y: 50, width: 400, height: 300 }, { width: 1000, height: 600 }, 0)
    expect(fit.zoom).toBe(2)
    expect(fit.scrollX * fit.zoom + (100 + 200) * fit.zoom).toBe(500)
    expect(fit.scrollY * fit.zoom + (50 + 150) * fit.zoom).toBe(300)
    expect(fitFrame({ x: 0, y: 0, width: 400, height: 300 }, { width: 1000, height: 600 }).zoom).toBeCloseTo(1.84)
  })

  it('maps slide keys and stops at either end', () => {
    expect(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].map((key) => slideForKey(key, 0, 3))).toEqual([1, 1, 1, 1, 1])
    expect(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].map((key) => slideForKey(key, 0, 3))).toEqual([0, 0, 0, 0])
    expect([slideForKey('ArrowRight', 2, 3), slideForKey('Home', 2, 3), slideForKey('End', 0, 3), slideForKey('Escape', 1, 3), slideForKey('a', 1, 3)]).toEqual([2, 0, 2, 'exit', null])
  })

  it('presents in view and zen mode without frame outlines, moves by key and button, and puts the view back', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const editor = fakeEditor()
    const changed = vi.fn()
    const presentation = installPresentation(host, () => editor.api, 'never', (key) => key, changed)
    expect(presentation.show()).toEqual({ index: 0, count: 3 })
    expect(editor.state()).toMatchObject({ viewModeEnabled: true, zenModeEnabled: true, selectedElementIds: {}, frameRendering: { outline: false, name: false } })
    expect(host.querySelector('.excalidraw-presentation-counter')?.textContent).toBe('1 / 3')
    expect(changed).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(presentation.state()).toMatchObject({ index: 1, count: 3, frame: 'f2' })
    expect(editor.state().zoom.value).toBeCloseTo(1.84)
    fireEvent.click(host.querySelector('[data-testid="presentation-next"]')!)
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(host.querySelector('.excalidraw-presentation-counter')?.textContent).toBe('3 / 3')
    fireEvent.keyDown(document, { key: 'Home' })
    expect(presentation.state()?.index).toBe(0)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(presentation.state()).toBeNull()
    expect(host.querySelector('.excalidraw-presentation')).toBeNull()
    expect(editor.state()).toMatchObject({ viewModeEnabled: false, zenModeEnabled: false, scrollX: 5, scrollY: 6, zoom: { value: 1.5 }, selectedElementIds: { t1: true }, frameRendering: { outline: true, name: true } })
    expect(changed).toHaveBeenCalledTimes(2)
    presentation.dispose()
  })

  it('starts and ends with Shift+Alt+P, says when there are no frames, and leaves other keys alone when not presenting', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const editor = fakeEditor()
    const presentation = installPresentation(host, () => editor.api, 'never', (key) => key)
    const before = editor.updates.length
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(editor.updates).toHaveLength(before)
    fireEvent.keyDown(document, { key: 'Π', code: 'KeyP', altKey: true, shiftKey: true })
    expect(presentation.state()?.index).toBe(0)
    fireEvent.keyDown(document, { key: 'Π', code: 'KeyP', altKey: true, shiftKey: true })
    expect(presentation.state()).toBeNull()
    presentation.dispose()
    const empty = fakeEditor([{ id: 'r', type: 'rectangle', x: 0, y: 0, width: 1, height: 1 }])
    const none = installPresentation(host, () => empty.api, 'never', (key) => key)
    expect(none.show()).toBeNull()
    fireEvent.keyDown(document, { key: 'Π', code: 'KeyP', altKey: true, shiftKey: true })
    expect(empty.toasts).toEqual(['noFrames'])
    none.dispose()
  })

  it('covers everything outside the slide, follows the view and re-fits to the editor when it changes size', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const size = { width: 1000, height: 600 }
    Object.defineProperty(host, 'clientWidth', { get: () => size.width })
    Object.defineProperty(host, 'clientHeight', { get: () => size.height })
    const editor = fakeEditor()
    const presentation = installPresentation(host, () => editor.api, 'never', (key) => key)
    presentation.show()
    const mask = host.querySelector<HTMLElement>('.excalidraw-presentation-mask')!
    const box = frameOnScreen(scene[0] as never, editor.state().scrollX, editor.state().scrollY, editor.state().zoom.value)
    expect([mask.style.left, mask.style.top, mask.style.width, mask.style.height]).toEqual([`${box.left}px`, `${box.top}px`, `${box.width}px`, `${box.height}px`])
    expect(box.left + box.width / 2).toBeCloseTo(500)
    expect(editor.scrolled).toHaveLength(1)
    editor.scrolled[0](0, 0, { value: 2 })
    expect([mask.style.left, mask.style.width]).toEqual(['0px', '800px'])
    size.width = 2000; size.height = 1200
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(editor.state().zoom.value).toBeCloseTo(3.68)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    presentation.stop()
    expect(host.querySelector('.excalidraw-presentation-mask')).toBeNull()
    expect(editor.scrolled).toHaveLength(0)
    presentation.dispose()
  })

  it('says how to get full screen when the browser refuses it and reports the state', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const editor = fakeEditor()
    const presentation = installPresentation(host, () => editor.api, 'never', (key) => key)
    host.requestFullscreen = vi.fn(async () => { throw new TypeError('Permissions check failed') })
    expect(await presentation.toggleFullscreen()).toBe(false)
    expect(editor.toasts).toEqual(['fullscreenRefused'])
    host.requestFullscreen = vi.fn(async () => { Object.defineProperty(document, 'fullscreenElement', { value: host, configurable: true }) })
    expect(await presentation.toggleFullscreen()).toBe(true)
    expect(presentation.fullscreen()).toBe(true)
    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true })
    presentation.dispose()
  })
})

describe('navigating the open drawing', () => {
  function setup(activePath = 'Art/Board.excalidraw') {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, activePath })
    const api = mock.api as ValleyPluginApi
    initRuntime(api)
    const host = document.body.appendChild(document.createElement('div'))
    const editor = fakeEditor()
    const presentation = installPresentation(host, () => editor.api, 'never', (key) => key)
    const reveal = vi.fn((ids: string[]) => ids.some((id) => scene.some((element) => element && (element as { id: string }).id === id)))
    const offSession = registerDrawingSession('Art/Board.excalidraw', { get: () => ({ revision: '1', scene: { elements: scene }, view: {}, error: '' }), reveal, presentation } as never)
    const off = registerNavigateCommands(api)
    return { mock, reveal, presentation, off: () => { off(); offSession(); presentation.dispose() } }
  }

  it('finds every word of a query in text, frame names and links, once per element', () => {
    expect(findInDrawing('a', scene, 'WORLD').map((match) => match.elementId)).toEqual(['t1', 'r1'])
    expect(findInDrawing('a', scene, 'hello world')).toEqual([{ elementId: 't1', text: 'Hello world', kind: 'text', frame: 'Intro' }])
    expect(findInDrawing('a', scene, 'outro')[0]).toMatchObject({ elementId: 'm1', kind: 'frame' })
    expect(findInDrawing('a', scene, '  ')).toEqual([])
  })

  it('reveals all matches of a query, or the one picked', async () => {
    const { mock, reveal, off } = setup()
    expect(await mock.api.commands.execute('excalidraw:find', { query: 'world' })).toEqual({ ok: true, value: { path: 'Art/Board.excalidraw', query: 'world', matches: 2, elementIds: ['t1', 'r1'] } })
    expect(reveal).toHaveBeenLastCalledWith(['t1', 'r1'])
    expect(await mock.api.commands.execute('excalidraw:find', { query: 'nowhere' })).toMatchObject({ ok: false })
    const running = mock.api.commands.execute('excalidraw:find')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const view = render(mock.popovers[0].node as ReactElement)
    expect([...view.container.querySelectorAll('.excalidraw-picker-name')].map((node) => node.textContent)).toEqual(['Intro', 'Hello world', 'https://example.com/world', 'Outro'])
    fireEvent.change(view.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.keyDown(view.getByRole('textbox'), { key: 'Enter' })
    expect(await running).toMatchObject({ ok: true, value: { elementIds: ['t1'], matches: 1 } })
    view.unmount()
    off()
  })

  it('goes to a frame by id, by name or from the picker', async () => {
    const { mock, reveal, off } = setup()
    expect(await mock.api.commands.execute('excalidraw:go-to-frame', { frame: 'outro' })).toEqual({ ok: true, value: { path: 'Art/Board.excalidraw', frame: 'm1', name: 'Outro' } })
    expect(await mock.api.commands.execute('excalidraw:go-to-frame', { frame: 'f2' })).toMatchObject({ ok: true, value: { name: 'Frame 2' } })
    expect(await mock.api.commands.execute('excalidraw:go-to-frame', { frame: 'Missing' })).toMatchObject({ ok: false })
    const running = mock.api.commands.execute('excalidraw:go-to-frame')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const view = render(mock.popovers[0].node as ReactElement)
    expect([...view.container.querySelectorAll('.excalidraw-picker-name')].map((node) => node.textContent)).toEqual(['Intro', 'Frame 2', 'Outro'])
    fireEvent.mouseDown(view.container.querySelectorAll('.excalidraw-picker-item')[0])
    expect(await running).toMatchObject({ ok: true, value: { frame: 'f1' } })
    expect(reveal).toHaveBeenLastCalledWith(['f1'])
    view.unmount()
    off()
  })

  it('presents, steps and stops from commands, and refuses without an open drawing', async () => {
    const { mock, off } = setup()
    expect(await mock.api.commands.execute('excalidraw:present-next')).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:present', { slide: 2 })).toEqual({ ok: true, value: { path: 'Art/Board.excalidraw', slide: 2, count: 3, frame: 'f2' } })
    expect(await mock.api.commands.execute('excalidraw:present-next')).toMatchObject({ ok: true, value: { slide: 3 } })
    expect(await mock.api.commands.execute('excalidraw:present-next')).toMatchObject({ ok: true, value: { slide: 3 } })
    expect(await mock.api.commands.execute('excalidraw:present-previous')).toMatchObject({ ok: true, value: { slide: 2 } })
    expect(await mock.api.commands.execute('excalidraw:present-stop')).toEqual({ ok: true, value: { path: 'Art/Board.excalidraw', presenting: false } })
    expect(await mock.api.commands.execute('excalidraw:present', { slide: 0 })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:fullscreen')).toMatchObject({ ok: false })
    off()
    const other = setup('Notes/Today.md')
    expect(await other.mock.api.commands.execute('excalidraw:present')).toMatchObject({ ok: false })
    expect(await other.mock.api.commands.execute('excalidraw:find', { query: 'x' })).toMatchObject({ ok: false })
    other.off()
  })

  it('labels every new command and message in every locale', async () => {
    for (const locale of ['en', 'de', 'es', 'fr', 'zh-CN']) {
      const catalog = (await import(`../locales/${locale}.json`)).default as Record<string, string>
      for (const key of ['excalidraw.command.find', 'excalidraw.command.goToFrame', 'excalidraw.command.present', 'excalidraw.command.present.next', 'excalidraw.command.present.previous', 'excalidraw.command.present.stop', 'excalidraw.command.fullscreen', 'excalidraw.present.start', 'excalidraw.present.noFrames', 'excalidraw.present.fullscreenRefused', 'excalidraw.navigate.noMatch', 'excalidraw.navigate.frame']) expect(catalog[key], `${locale} ${key}`).toBeTruthy()
      expect(catalog['excalidraw.navigate.noMatch']).toContain('{{query}}')
    }
  })
})
