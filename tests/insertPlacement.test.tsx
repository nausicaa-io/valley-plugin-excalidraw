import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { freePlace, occupiedBoxes, type Box } from '../src/inserts/placement'
import { bundledPdfData, pdfSource } from '../src/inserts/pdfPages'
import { openAtDrawing, popoverAnchor } from '../src/popoverAnchor'
import { registerDrawingSession } from '../src/session'
import { initRuntime } from '../src/runtime'

const view: Box = { x: 0, y: 0, width: 1000, height: 800 }
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('free placement of inserts', () => {
  it('uses the middle of the view while it is free', () => {
    expect(freePlace({ width: 200, height: 100 }, view, [])).toEqual({ x: 400, y: 350 })
    expect(freePlace({ width: 200, height: 100 }, view, [{ x: 0, y: 0, width: 50, height: 50 }])).toEqual({ x: 400, y: 350 })
  })

  it('places inserts made one after another beside each other, a gap apart, and inside the view', () => {
    const placed: Box[] = []
    for (const size of [{ width: 300, height: 200 }, { width: 240, height: 120 }, { width: 180, height: 180 }, { width: 120, height: 60 }]) {
      const spot = freePlace(size, view, placed, 24)
      const box = { ...spot, ...size }
      for (const other of placed) expect(overlap({ x: box.x - 23, y: box.y - 23, width: box.width + 46, height: box.height + 46 }, other)).toBe(false)
      expect(box.x >= view.x && box.y >= view.y && box.x + box.width <= view.width && box.y + box.height <= view.height).toBe(true)
      placed.push(box)
    }
  })

  it('goes beside the content when the view is full, nearest the middle first', () => {
    const full = [{ x: -50, y: -50, width: 1100, height: 900 }]
    const spot = freePlace({ width: 100, height: 100 }, view, full, 20)
    expect(overlap({ ...spot, width: 100, height: 100 }, full[0])).toBe(false)
    expect(spot).toEqual({ x: 450, y: 870 })
  })

  it('measures lines by their points and skips deleted elements and bound text', () => {
    expect(occupiedBoxes([
      { x: 10, y: 20, width: 30, height: 40 },
      { x: 100, y: 100, width: 50, height: 50, points: [[0, 0], [-20, 30], [40, -10]] },
      { x: 0, y: 0, width: 999, height: 999, isDeleted: true },
      { x: 0, y: 0, width: 999, height: 999, containerId: 'box' },
      { x: Number.NaN, y: 0, width: 1, height: 1 }
    ])).toEqual([{ x: 10, y: 20, width: 30, height: 40 }, { x: 80, y: 90, width: 60, height: 40 }])
  })
})

describe('bundled PDF data', () => {
  it('reads CMaps, standard fonts and decoders from the base64 modules', async () => {
    const load = vi.fn(async (url: string) => ({ default: btoa(`bytes of ${url.split('/').pop()}`) }))
    const Data = bundledPdfData('valley-plugin-runtime://excalidraw/assets/', load)
    const data = new Data()
    expect(new TextDecoder().decode(await data.fetch({ kind: 'cMapUrl', filename: 'UniJIS-UCS2-H.bcmap' }))).toBe('bytes of UniJIS-UCS2-H.bcmap.js')
    await data.fetch({ kind: 'standardFontDataUrl', filename: 'FoxitSerif.pfb' })
    await data.fetch({ kind: 'wasmUrl', filename: 'openjpeg.wasm' })
    expect(load.mock.calls.map(([url]) => url)).toEqual([
      'valley-plugin-runtime://excalidraw/assets/pdfjs/cmaps/UniJIS-UCS2-H.bcmap.js',
      'valley-plugin-runtime://excalidraw/assets/pdfjs/standard_fonts/FoxitSerif.pfb.js',
      'valley-plugin-runtime://excalidraw/assets/pdfjs/wasm/openjpeg.wasm.js'
    ])
  })

  it('refuses data it does not bundle without loading anything', async () => {
    const load = vi.fn(async () => ({ default: '' }))
    const data = new (bundledPdfData('base/', load))()
    await expect(data.fetch({ kind: 'standardFontDataUrl', filename: 'LiberationSans-Regular.ttf' })).rejects.toThrow()
    await expect(data.fetch({ kind: 'iccUrl', filename: 'x.icc' })).rejects.toThrow()
    await expect(data.fetch({ kind: 'cMapUrl', filename: '../island.js' })).rejects.toThrow()
    expect(load).not.toHaveBeenCalled()
  })

  it('opens PDFs with the bundled data, read on this side of the worker', () => {
    const bytes = new Uint8Array([1, 2, 3])
    const source = pdfSource(bytes, 'base/')
    expect(source).toMatchObject({ cMapUrl: 'base/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'base/pdfjs/standard_fonts/', wasmUrl: 'base/pdfjs/wasm/', useWorkerFetch: false, useSystemFonts: false, isEvalSupported: false })
    expect(source.data).toEqual(bytes)
    expect(source.data).not.toBe(bytes)
  })
})

describe('popovers over the drawing', () => {
  afterEach(() => { document.body.innerHTML = '' })
  const host = () => {
    const element = document.createElement('div')
    document.body.append(element)
    element.getBoundingClientRect = () => ({ left: 300, top: 100, right: 1300, bottom: 900, width: 1000, height: 800, x: 300, y: 100, toJSON() {} })
    return element
  }

  it('anchors at the pointer over the drawing, else centred near its top', () => {
    const drawing = host()
    const atPointer = popoverAnchor(drawing, { x: 640, y: 420 }, 400)
    expect([atPointer.style.position, atPointer.style.left, atPointer.style.top]).toEqual(['fixed', '640px', '420px'])
    const outside = popoverAnchor(drawing, { x: 20, y: 20 }, 400)
    expect([outside.style.left, outside.style.top]).toEqual(['600px', '196px'])
    expect(popoverAnchor(drawing, null, 2000).style.left).toBe('300px')
    expect(atPointer.getAttribute('aria-hidden')).toBe('true')
  })

  it('opens forms at the active drawing and removes the anchor afterwards', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    const api = mock.api as unknown as ValleyPluginApi
    initRuntime(api)
    Object.assign(api, { getState: () => ({ activePath: 'Art/a.excalidraw.md' }) })
    const drawing = host()
    const off = registerDrawingSession('Art/a.excalidraw.md', { get: () => ({}), popoverAnchor: (width: number) => popoverAnchor(drawing, null, width) } as never)
    let seen: unknown
    const result = await openAtDrawing(api, 400, async (target) => { seen = target; expect(document.querySelectorAll('.excalidraw-popover-anchor')).toHaveLength(1); return 'done' })
    expect(result).toBe('done')
    expect(seen).toMatchObject({ align: 'start', gap: 0 })
    expect((seen as { anchor: HTMLElement }).anchor.style.left).toBe('600px')
    expect(document.querySelectorAll('.excalidraw-popover-anchor')).toHaveLength(0)
    await expect(openAtDrawing(api, 400, async () => { throw new Error('closed') })).rejects.toThrow('closed')
    expect(document.querySelectorAll('.excalidraw-popover-anchor')).toHaveLength(0)
    off()
    Object.assign(api, { getState: () => ({ activePath: 'Notes/a.md' }) })
    await openAtDrawing(api, 400, async (target) => { seen = target })
    expect(seen).toEqual({ x: expect.any(Number), y: expect.any(Number) })
  })
})
