import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { initRuntime } from '../src/runtime'
import { ISLAND_LOAD_TIMEOUT_MS, renderExportImage, renderPreviewSvg } from '../src/island'

vi.mock('@excalidraw/excalidraw/index.css', () => ({ default: '' }))

const frame = (): HTMLIFrameElement => {
  const iframe = document.createElement('iframe')
  document.body.append(iframe)
  return iframe
}
const scripts = (owner: Document) => owner.head.querySelectorAll('script').length

describe('loading the drawing runtime into a frame', () => {
  it('settles when the frame is torn down mid-load, and the next preview starts a fresh load', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    initRuntime(mock.api)
    const iframe = frame()
    const owner = iframe.contentDocument!
    const first = renderPreviewSvg({ elements: [], appState: {}, files: {} } as never, false, owner, () => true, mock.api)
    expect(scripts(owner)).toBe(1)
    iframe.contentWindow!.dispatchEvent(new Event('pagehide'))
    await expect(first).rejects.toThrow('Drawing frame was closed while the drawing runtime loaded')
    expect(scripts(owner)).toBe(0)
    const second = renderPreviewSvg({ elements: [], appState: {}, files: {} } as never, false, owner, () => true, mock.api)
    expect(scripts(owner)).toBe(1)
    iframe.contentWindow!.dispatchEvent(new Event('pagehide'))
    await expect(second).rejects.toThrow()
    iframe.remove()
  })

  it('gives up on a runtime script that never loads, and a frame without a window', async () => {
    vi.useFakeTimers()
    try {
      const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
      initRuntime(mock.api)
      const iframe = frame()
      const stalled = renderPreviewSvg({ elements: [], appState: {}, files: {} } as never, false, iframe.contentDocument!, () => true, mock.api)
      const outcome = stalled.catch((error: Error) => error.message)
      await vi.advanceTimersByTimeAsync(ISLAND_LOAD_TIMEOUT_MS)
      expect(await outcome).toBe('Drawing runtime took too long to load')
      iframe.remove()
      const detached = document.implementation.createHTMLDocument('detached')
      await expect(renderPreviewSvg({ elements: [], appState: {}, files: {} } as never, false, detached, () => true, mock.api)).rejects.toThrow('Drawing frame is gone')
    } finally { vi.useRealTimers() }
  })

  it('gives static pictures the texts in their display form: SVGs get a display scene, PNGs the canvas display', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings: { linkBrackets: false, parseTodo: true } })
    initRuntime(mock.api)
    const iframe = frame()
    const owner = iframe.contentDocument!
    const island = { configureAssets: vi.fn(), renderPreviewSvg: vi.fn(async () => null), renderExportImage: vi.fn(async () => new Blob()) }
    Object.assign(iframe.contentWindow!, { valleyExcalidrawIsland: island })
    const scene = { elements: [{ id: 't', type: 'text', text: '- [x] [[Note]]' }], appState: {}, files: {} } as never
    const options = { scale: 1, padding: 10, background: false, dark: false, embedScene: false }
    const preview = renderPreviewSvg(scene, false, owner, () => true, mock.api)
    const script = owner.head.querySelector('script') as HTMLScriptElement
    script.onload!(new Event('load'))
    await preview
    expect(island.renderPreviewSvg).toHaveBeenCalledWith({ elements: [{ id: 't', type: 'text', text: '☑ Note' }], appState: {}, files: {} }, false, expect.any(Function))
    await renderExportImage(scene, { ...options, format: 'svg' }, owner, mock.api)
    expect(island.renderExportImage).toHaveBeenLastCalledWith({ elements: [{ id: 't', type: 'text', text: '☑ Note' }], appState: {}, files: {} }, { ...options, format: 'svg' })
    await renderExportImage(scene, { ...options, format: 'png' }, owner, mock.api)
    expect(island.renderExportImage).toHaveBeenLastCalledWith(scene, { ...options, format: 'png' }, expect.objectContaining({ brackets: false, parseTodo: true }))
    iframe.remove()
  })
})
