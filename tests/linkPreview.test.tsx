import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { initRuntime } from '../src/runtime'
import { initLocalization } from '../src/localization'
import { LinkPreviewCard, linkPreviewSettings, previewTarget, useHoveredLink } from '../src/LinkPreview'
import { installTextLinks, type ToolsApi } from '../src/drawingTools'
import { notePart } from '../src/RealmEmbed'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn() }))
afterEach(() => { cleanup(); vi.useRealTimers() })

function setup(settings: Record<string, unknown> = {}) {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings, files: { 'Notes/Plan.md': '# Plan\n\nIntro text\n\n## Goals\n\nShip the board\n\n### Detail\n\nSmall print\n\n## Later\n\nNot now ^idea', 'Pictures/Cat.png': 'png' } })
  const api = mock.api as ValleyPluginApi
  initRuntime(api)
  initLocalization(api)
  Object.assign(api.workspace, { resolveWikilink: (target: string) => target === 'Plan' || target === 'Notes/Plan.md' ? 'Notes/Plan.md' : target === 'Cat.png' ? 'Pictures/Cat.png' : null })
  Object.assign(api.ui, { FilePreview: ({ relPath, subpath }: { relPath: string; subpath?: string }) => <div data-testid="preview">{relPath}{subpath ?? ''}</div>, MarkdownView: ({ value }: { value: string }) => <pre data-testid="note">{value}</pre>, ContentLoader: () => <div>loading</div> })
  vi.spyOn(api.documents, 'links').mockResolvedValue({ outgoing: [], backlinks: [
    { target: { kind: 'file', path: 'Notes/Zeta.md' }, title: 'Zeta' }, { target: { kind: 'file', path: 'Boards/Map.excalidraw' }, title: 'Map' },
    { target: { kind: 'file', path: 'Boards/Here.excalidraw' }, title: 'Here' }] } as never)
  const openFile = vi.spyOn(api.workspace, 'openFile').mockImplementation(() => {})
  return { api, openFile }
}

describe('link preview targets and settings', () => {
  it('tells a realm file (with its part), a note still to create and a web address apart', () => {
    const { api } = setup()
    expect(previewTarget(api, '[[Plan#Goals]]', 'Boards/Here.excalidraw')).toEqual({ kind: 'file', path: 'Notes/Plan.md', subpath: '#Goals' })
    expect(previewTarget(api, 'Notes/Plan.md', 'Boards/Here.excalidraw')).toEqual({ kind: 'file', path: 'Notes/Plan.md' })
    expect(previewTarget(api, '[[Someday]]', 'Boards/Here.excalidraw')).toEqual({ kind: 'missing', name: 'Someday' })
    expect(previewTarget(api, ' https://example.com/a ', 'Boards/Here.excalidraw')).toEqual({ kind: 'url', href: 'https://example.com/a' })
    expect(linkPreviewSettings(api)).toEqual({ withoutKey: false, secondOrder: true })
    expect(linkPreviewSettings(setup({ linkPreviewWithoutKey: true, secondOrderLinks: false }).api)).toEqual({ withoutKey: true, secondOrder: false })
  })
})

describe('the part of a note a link names', () => {
  it('cuts a heading section (with its subheadings) or a block paragraph, and keeps the whole note otherwise', () => {
    const note = '# Plan\n\nIntro\n\n## Goals\n\nShip it\n\n### Detail\n\nSmall\n\n## Later\n\nFirst line\nNot now ^idea\n\nAfter'
    expect(notePart(note, '#goals')).toBe('## Goals\n\nShip it\n\n### Detail\n\nSmall\n')
    expect(notePart(note, '#^idea')).toBe('First line\nNot now')
    expect(notePart(note, '#Nowhere')).toBe(note)
    expect(notePart(note, '#^gone')).toBe(note)
    expect(notePart(note)).toBe(note)
  })
})

describe('link preview card', () => {
  it('previews the linked file and lists who links to it, without the drawing itself; entries open', async () => {
    const { api, openFile } = setup()
    const onClose = vi.fn(), onKeep = vi.fn()
    const view = render(<LinkPreviewCard pluginApi={api} fromPath="Boards/Here.excalidraw" link={{ href: '[[Plan#Goals]]', elementId: 'box', clientX: 40, clientY: 40 }} secondOrder onKeep={onKeep} onClose={onClose} />)
    expect((await view.findByTestId('note')).textContent).toBe('## Goals\n\nShip the board\n\n### Detail\n\nSmall print\n')
    expect(view.getByText('Plan.md#Goals')).toBeTruthy()
    expect(await view.findByText('Linked from 2')).toBeTruthy()
    expect(view.queryByText('Here')).toBeNull()
    fireEvent.click(view.getByText('Map'))
    expect(openFile).toHaveBeenCalledWith('Boards/Map.excalidraw', undefined, { newTab: false })
    expect(onClose).toHaveBeenCalled()
    fireEvent.click(view.getByText('Plan.md#Goals'), { metaKey: true })
    expect(openFile).toHaveBeenLastCalledWith('Notes/Plan.md', undefined, { newTab: true })
    fireEvent.pointerEnter(view.getByRole('dialog'))
    expect(onKeep).toHaveBeenLastCalledWith(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(3)
    fireEvent.pointerDown(view.getByText('Map'))
    expect(onClose).toHaveBeenCalledTimes(3)
    fireEvent.pointerDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(4)
    window.dispatchEvent(new Event('blur'))
    expect(onClose).toHaveBeenCalledTimes(5)
    fireEvent.mouseLeave(document.documentElement)
    expect(onKeep).toHaveBeenLastCalledWith(false)
  })

  it('shows a web address or a missing note without a preview, and no second-order list when switched off', () => {
    const { api } = setup()
    const web = render(<LinkPreviewCard pluginApi={api} fromPath="A.excalidraw" link={{ href: 'https://example.com', elementId: 'w', clientX: 0, clientY: 0 }} secondOrder onKeep={() => {}} onClose={() => {}} />)
    expect(web.getByText('https://example.com')).toBeTruthy()
    expect(web.getByText('Web address: opens in the browser.')).toBeTruthy()
    expect(web.queryByTestId('preview')).toBeNull()
    web.unmount()
    const missing = render(<LinkPreviewCard pluginApi={api} fromPath="A.excalidraw" link={{ href: '[[Someday]]', elementId: 'm', clientX: 0, clientY: 0 }} secondOrder onKeep={() => {}} onClose={() => {}} />)
    expect(missing.getByText('Not created yet: a click creates this note.')).toBeTruthy()
    missing.unmount()
    const plain = render(<LinkPreviewCard pluginApi={api} fromPath="A.excalidraw" link={{ href: '[[Cat.png]]', elementId: 'p', clientX: 0, clientY: 0 }} secondOrder={false} onKeep={() => {}} onClose={() => {}} />)
    expect(plain.getByTestId('preview').textContent).toBe('Pictures/Cat.png')
    expect(plain.queryByText(/Linked from|Looking for links/)).toBeNull()
    expect(api.documents.links).not.toHaveBeenCalled()
  })

  it('appears after a short rest, lingers while the pointer is on it and goes when it leaves', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useHoveredLink(300, 200))
    const link = { href: '[[Plan]]', elementId: 'b', clientX: 1, clientY: 2 }
    act(() => result.current.hover(link))
    expect(result.current.link).toBeNull()
    act(() => { vi.advanceTimersByTime(300) })
    expect(result.current.link).toEqual(link)
    act(() => { result.current.keep(true); result.current.hover(null); vi.advanceTimersByTime(500) })
    expect(result.current.link).toEqual(link)
    act(() => { result.current.keep(false); vi.advanceTimersByTime(200) })
    expect(result.current.link).toBeNull()
    act(() => { result.current.hover(link); vi.advanceTimersByTime(100); result.current.hover(null); vi.advanceTimersByTime(500) })
    expect(result.current.link).toBeNull()
  })
})

describe('link hover on the canvas', () => {
  it('reports the link of the element or label under the pointer while Cmd/Ctrl is held, or always when set', () => {
    const host = document.createElement('div')
    const canvas = document.createElement('canvas')
    host.append(canvas)
    document.body.append(host)
    const state = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 800, height: 600, offsetLeft: 0, offsetTop: 0, viewModeEnabled: false, selectedElementIds: {} }
    const elements = [
      { id: 'box', type: 'rectangle', x: 0, y: 0, width: 200, height: 100, link: '[[Plan]]', boundElements: [{ id: 'label', type: 'text' }] },
      { id: 'label', type: 'text', x: 60, y: 40, width: 80, height: 20, text: 'Plan', originalText: 'Plan', containerId: 'box' },
      { id: 'web', type: 'ellipse', x: 400, y: 0, width: 100, height: 100, link: 'https://example.com' },
      { id: 'bare', type: 'rectangle', x: 0, y: 300, width: 100, height: 100 },
      { id: 'frame', type: 'frame', x: -40, y: -40, width: 280, height: 180, name: 'Around the box' }
    ]
    const api = { getSceneElements: () => elements, getSceneElementsIncludingDeleted: () => elements, getAppState: () => state, updateScene: vi.fn(), setToast: vi.fn(), setActiveTool: vi.fn() } as unknown as ToolsApi
    let withoutKey = false
    const show = vi.fn()
    const off = installTextLinks(host, () => api, vi.fn(), { withoutKey: () => withoutKey, show })
    const move = (x: number, y: number, init: PointerEventInit = {}) => canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, ...init }))
    move(100, 50)
    expect(show).not.toHaveBeenCalled()
    move(100, 50, { metaKey: true })
    expect(show).toHaveBeenLastCalledWith({ href: '[[Plan]]', elementId: 'box', clientX: 100, clientY: 50 })
    move(102, 51, { metaKey: true })
    expect(show).toHaveBeenCalledTimes(1)
    move(450, 50, { ctrlKey: true })
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ href: 'https://example.com', elementId: 'web' }))
    move(50, 350, { metaKey: true })
    expect(show).toHaveBeenLastCalledWith(null)
    withoutKey = true
    move(100, 50)
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ elementId: 'box' }))
    move(100, 50, { buttons: 1 })
    expect(show).toHaveBeenLastCalledWith(null)
    move(100, 50)
    host.dispatchEvent(new PointerEvent('pointerleave'))
    expect(show).toHaveBeenLastCalledWith(null)
    off()
    host.remove()
  })
})
