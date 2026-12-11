import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { initRuntime } from '../src/runtime'
import { autoExportDrawing, autoExportPlan, blobBase64, DEFAULT_EXPORT_SETTINGS, drawingBase, drawingName, exportPath, exportSettings, freeExportPath, renderExport, writeRealmBlob } from '../src/exportImage'
import { registerRealmSaver } from '../src/islandRuntime'

const island = vi.hoisted(() => ({ exportImage: vi.fn(async (_scene: unknown, options: { format: string }) => new Blob([options.format === 'png' ? 'PNG' : '<svg/>'], { type: options.format === 'png' ? 'image/png' : 'image/svg+xml' })) }))
vi.mock('../src/island', () => ({ renderExportImage: island.exportImage, mountEditor: vi.fn(), renderPreviewSvg: vi.fn(), decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn() }))

const blobText = (blob: Blob): Promise<string> => new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob) })

const scene = { elements: [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 10, height: 10 }], appState: { viewBackgroundColor: '#fff' }, files: {} }

describe('export settings and names', () => {
  it('fills defaults, clamps numbers and ignores invalid values', () => {
    expect(exportSettings(undefined)).toEqual(DEFAULT_EXPORT_SETTINGS)
    const api = (raw: Record<string, unknown>) => ({ settings: { get: () => raw } }) as never
    expect(exportSettings(api({ exportScale: '3', exportPadding: 900, exportBackground: false, exportDark: true, exportEmbedScene: true, autoExport: 'both', autoExportBothThemes: true })))
      .toEqual({ scale: 3, padding: 500, background: false, dark: true, embedScene: true, autoExport: 'both', autoExportBothThemes: true })
    expect(exportSettings(api({ exportScale: 'x', exportPadding: -4, autoExport: 'gif', exportDark: 'yes' }))).toMatchObject({ scale: 1, padding: 0, autoExport: 'off', dark: false })
  })

  it('names exports after the drawing, next to it', () => {
    expect(drawingBase('Boards/Plan.excalidraw.md')).toBe('Boards/Plan')
    expect(drawingBase('Plan.Excalidraw')).toBe('Plan')
    expect(drawingBase('a/b.excalidraw.svg')).toBe('a/b')
    expect(drawingName('Boards/Big plan.excalidraw.json')).toBe('Big plan')
    expect(exportPath('Boards/Plan.excalidraw.md', 'png')).toBe('Boards/Plan.png')
    expect(exportPath('Plan.excalidraw.svg', 'svg', 'dark')).toBe('Plan.dark.svg')
  })

  it('plans auto-exports by format and theme', () => {
    expect(autoExportPlan(DEFAULT_EXPORT_SETTINGS)).toEqual([])
    expect(autoExportPlan({ ...DEFAULT_EXPORT_SETTINGS, autoExport: 'png' })).toEqual([{ format: 'png' }])
    expect(autoExportPlan({ ...DEFAULT_EXPORT_SETTINGS, autoExport: 'both', autoExportBothThemes: true })).toEqual([{ format: 'svg', theme: 'light' }, { format: 'svg', theme: 'dark' }, { format: 'png', theme: 'light' }, { format: 'png', theme: 'dark' }])
  })

  it('finds a free name for a copy and never picks the drawing itself', async () => {
    const taken = new Set(['A/Plan.png', 'A/Plan 2.png'])
    expect(await freeExportPath(async (path) => taken.has(path), 'A/Plan.png')).toBe('A/Plan 3.png')
    expect(await freeExportPath(async () => false, 'A/Plan.excalidraw', 'A/Plan.excalidraw')).toBe('A/Plan 2.excalidraw')
    expect(await freeExportPath(async () => false, 'README')).toBe('README')
  })
})

describe('rendering and writing exports', () => {
  it('passes scale, padding, background, theme and embedding to the renderer', async () => {
    const lib = { exportToBlob: vi.fn(async () => new Blob(['png'])), exportToSvg: vi.fn(async () => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', '10'); return svg }) }
    await renderExport(lib, scene, { format: 'png', scale: 3, padding: 24, background: false, dark: true, embedScene: true })
    expect(lib.exportToBlob).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'image/png', exportPadding: 24, elements: scene.elements, appState: expect.objectContaining({ exportScale: 3, exportBackground: false, exportWithDarkMode: true, exportEmbedScene: true, viewBackgroundColor: '#fff' }) }))
    const { getDimensions } = (lib.exportToBlob.mock.calls[0] as unknown as [{ getDimensions(width: number, height: number): unknown }])[0]
    expect(getDimensions(100, 40)).toEqual({ width: 300, height: 120, scale: 3 })
    const svg = await renderExport(lib, scene, { format: 'svg', scale: 3, padding: 0, background: true, dark: false, embedScene: false })
    expect(lib.exportToSvg).toHaveBeenCalledWith(expect.objectContaining({ exportPadding: 0, appState: expect.objectContaining({ exportScale: 1 }) }))
    expect(svg.type).toBe('image/svg+xml')
    expect(await blobText(svg)).toContain('<svg')
  })

  it('writes bytes through the backend, base64-encoded, and refuses paths outside the realm', async () => {
    const call = vi.fn(async () => ({ size: 3 }))
    const bytes = new Uint8Array(70_000).map((_, index) => index % 251)
    await writeRealmBlob({ backend: { call } } as never, 'Boards/Plan.png', new Blob([bytes]))
    const [[method, payload]] = call.mock.calls as unknown as [[string, { path: string; base64: string }]]
    expect(method).toBe('realm.writeBase64')
    expect(payload.path).toBe('Boards/Plan.png')
    expect(Uint8Array.from(atob(payload.base64), (char) => char.charCodeAt(0))).toEqual(bytes)
    expect(await blobBase64(new Blob(['hi']))).toBe('aGk=')
    await expect(writeRealmBlob({ backend: { call } } as never, '../outside.png', new Blob(['x']))).rejects.toThrow('Invalid export path')
  })

  it('auto-exports every planned image, light and dark copies included', async () => {
    const call = vi.fn(async () => ({ size: 1 }))
    const render = vi.fn(async (_scene: unknown, _options: { dark: boolean }) => new Blob(['x']))
    const written = await autoExportDrawing({ backend: { call } } as never, render, scene, 'Boards/Plan.excalidraw.md', { ...DEFAULT_EXPORT_SETTINGS, autoExport: 'svg', autoExportBothThemes: true })
    expect(written).toEqual(['Boards/Plan.light.svg', 'Boards/Plan.dark.svg'])
    expect(render.mock.calls.map(([, options]) => options.dark)).toEqual([false, true])
  })
})

describe('export commands', () => {
  function setup(settings: Record<string, unknown> = {}, activePath = 'Boards/Plan.excalidraw') {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings, files: { 'Boards/Plan.excalidraw': JSON.stringify(scene), 'Notes/Today.md': '' }, activePath })
    const call = vi.fn(async () => ({ size: 1 }))
    Object.assign(mock.api.backend, { call })
    initRuntime(mock.api)
    return { mock, call }
  }

  it('exports the active drawing as PNG or SVG next to it, with the settings and per-call options', async () => {
    const { registerExportCommands } = await import('../src/exportCommands')
    const { mock, call } = setup({ exportScale: '2', exportPadding: 30, exportDark: true })
    registerExportCommands(mock.api)
    island.exportImage.mockClear()
    expect(await mock.api.commands.execute('excalidraw:export-png')).toEqual({ ok: true, value: { path: 'Boards/Plan.png' } })
    expect(island.exportImage.mock.calls[0][1]).toEqual({ format: 'png', scale: 2, padding: 30, background: true, dark: true, embedScene: false })
    expect(call).toHaveBeenLastCalledWith('realm.writeBase64', { path: 'Boards/Plan.png', base64: btoa('PNG') })
    expect(await mock.api.commands.execute('excalidraw:export-svg', { path: 'Boards/Plan.excalidraw', dark: false, padding: 0 })).toEqual({ ok: true, value: { path: 'Boards/Plan.svg' } })
    expect(island.exportImage.mock.calls[1][1]).toMatchObject({ format: 'svg', dark: false, padding: 0 })
    expect((await mock.api.commands.execute('excalidraw:export-png', { scale: 9 })).ok).toBe(false)
    expect((await mock.api.commands.execute('excalidraw:export-png', { path: 'Notes/Today.md' })).ok).toBe(false)
  })

  it('refuses without a drawing and opens the stock dialog of the open one', async () => {
    const { registerExportCommands } = await import('../src/exportCommands')
    const { registerDrawingSession } = await import('../src/session')
    const none = setup({}, 'Notes/Today.md')
    registerExportCommands(none.mock.api)
    expect(await none.mock.api.commands.execute('excalidraw:export-png')).toMatchObject({ ok: false })
    expect(await none.mock.api.commands.execute('excalidraw:export-dialog')).toMatchObject({ ok: false })
    const { mock } = setup()
    registerExportCommands(mock.api)
    const exportDialog = vi.fn()
    const off = registerDrawingSession('Boards/Plan.excalidraw', { get: () => ({ revision: '', scene, view: { selectedIds: [], scrollX: 0, scrollY: 0, zoom: 1, readOnly: false }, error: '' }), commit: vi.fn(), restore: vi.fn(), exportDialog })
    expect(await mock.api.commands.execute('excalidraw:export-dialog')).toEqual({ ok: true, value: { path: 'Boards/Plan.excalidraw' } })
    expect(exportDialog).toHaveBeenCalledTimes(1)
    off()
  })
})

describe('the realm save picker', () => {
  it('writes the stock export and save buttons into the realm for the editor in use, and cancels quietly', async () => {
    const hostA = document.createElement('div'), hostB = document.createElement('div')
    document.body.append(hostA, hostB)
    const write = vi.fn(async () => {}), toast = vi.fn()
    const saveA = { choose: vi.fn(async (name: string) => `A/${name}`), write, saved: (path: string) => `Saved ${path}` }
    const saveB = { choose: vi.fn(async () => null), write, saved: (path: string) => path }
    const offA = registerRealmSaver(hostA, saveA, toast)
    const offB = registerRealmSaver(hostB, saveB, toast)
    hostA.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    const picker = (window as unknown as { showSaveFilePicker(options: { suggestedName: string }): Promise<any> }).showSaveFilePicker
    const handle = await picker({ suggestedName: 'Plan.png' })
    expect(saveA.choose).toHaveBeenCalledWith('Plan.png')
    expect(handle.name).toBe('Plan.png')
    expect(await handle.queryPermission()).toBe('granted')
    const writable = await handle.createWritable()
    await writable.write(new Blob(['PNG'], { type: 'image/png' }))
    await writable.close()
    expect(write).toHaveBeenCalledWith('A/Plan.png', expect.any(Blob))
    expect(toast).toHaveBeenCalledWith('Saved A/Plan.png')
    expect(await blobText(await handle.getFile())).toBe('PNG')
    hostB.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await expect(picker({ suggestedName: 'Plan.svg' })).rejects.toMatchObject({ name: 'AbortError' })
    offB()
    await picker({ suggestedName: 'x.svg' })
    expect(saveA.choose).toHaveBeenLastCalledWith('x.svg')
    offA()
    hostA.remove(); hostB.remove()
  })
})
