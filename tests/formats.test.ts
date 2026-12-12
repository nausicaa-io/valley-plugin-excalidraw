import { execFileSync } from 'node:child_process'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { InvalidDrawingError, isDrawingPath, parseScene, readScene, readSceneReport, salvageScene, writeScene } from '../src/formats'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { initRuntime } from '../src/runtime'
import { readDrawing, updateDrawing } from '../src/commands'
import { registerDrawingSurfaces } from '../src/surfaces'
import { PLUGIN_SURFACE_V1 } from '@valley/plugin-sdk'
import { pendingDrawingView } from '../src/session'
import { createDrawingPreviews } from '../src/previews'
import type { RawScene } from '../src/sceneSerialization'

const island = vi.hoisted(() => ({ decode: vi.fn(), encode: vi.fn() }))
vi.mock('../src/island', () => ({ decodeDrawingSvg: island.decode, encodeDrawingSvg: island.encode }))
let restoreCanvas: () => void

beforeAll(async () => {
  const source = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { build } from 'esbuild';
    const result = await build({ entryPoints: ['src/islandRuntime.ts'], bundle: true, write: false,
      platform: 'browser', format: 'iife', globalName: 'drawingCodec', conditions: ['production'], loader: { '.css': 'empty' },
      define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent' });
    process.stdout.write(result.outputFiles[0].text);
  `], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ filter: 'none' } as CanvasRenderingContext2D)
  restoreCanvas = () => canvas.mockRestore()
  const codec = new Function(`${source}; return drawingCodec`)() as typeof import('../src/islandRuntime')
  island.decode.mockImplementation(codec.decodeDrawingSvg)
  island.encode.mockImplementation(codec.encodeDrawingSvg)
})

afterAll(() => restoreCanvas?.())

const shape = { id: 'fern', type: 'rectangle', x: 10, y: 20, width: 100, height: 50, angle: 0,
  strokeColor: '#1b1b1f', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
  strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null,
  seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1,
  link: '[[Blätter äöüß.md]]', locked: false, index: 'a0' }
const drawing = { type: 'excalidraw', version: 2, elements: [shape], appState: { viewBackgroundColor: '#ffffff' }, files: {} }

describe('drawing file formats with the pinned Excalidraw codec', () => {
  it.each(['.excalidraw', '.excalidraw.json', '.excalidraw.svg'])('edits, saves and reopens %s with reversible guarded commands', async (extension) => {
    const path = `Drawings/Blätter${extension.toUpperCase()}`
    const content = await writeScene(path, JSON.stringify(drawing))
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { [path]: content } })
    initRuntime(mock.api)
    const before = await readDrawing(mock.api, path)
    expect(before.scene.elements).toEqual([expect.objectContaining({ id: 'fern', link: shape.link })])
    const off = registerDrawingSurfaces(mock.api)
    await mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1)[0].extension.restore({ v: 1, path, selectedIds: ['fern'], zoom: 2 })
    expect(mock.api.workspace.openFile).toHaveBeenCalledWith(path)
    expect(pendingDrawingView(path)).toMatchObject({ selectedIds: ['fern'], zoom: 2 })
    off()
    const preview = vi.fn(async (_scene: RawScene) => document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    const previews = createDrawingPreviews(mock.api, preview)
    const lease = previews.acquire(path, false, document, () => {})
    expect(await lease.load()).not.toBeNull()
    expect(preview.mock.calls[0][0]).toMatchObject({ elements: [expect.objectContaining({ id: 'fern' })] })
    lease.release(); previews.dispose()
    const changed = await updateDrawing(mock.api, path, { elements: [{ ...shape, width: 180 }] }, before.revision)
    const saved = await mock.api.realm.readFile(path)
    if (extension === '.excalidraw.svg') {
      const svg = new DOMParser().parseFromString(saved!, 'image/svg+xml')
      expect(svg.querySelector('parsererror')).toBeNull()
      expect(svg.querySelector('metadata')?.innerHTML).toContain('payload-start')
      expect(svg.querySelector('path')).not.toBeNull()
    } else expect(JSON.parse(saved!).elements[0].width).toBe(180)
    expect((await readDrawing(mock.api, path)).scene.elements?.[0]).toMatchObject({ width: 180, link: shape.link })
    await changed.revert!.run()
    expect(await mock.api.realm.readFile(path)).toBe(content)
    await changed.revert!.reapply()
    expect(await mock.api.realm.readFile(path)).toBe(saved)
    await mock.api.realm.writeFile(path, 'external edit')
    await expect(changed.revert!.run()).rejects.toThrow()
    expect(await mock.api.realm.readFile(path)).toBe('external edit')
  })

  it('round-trips an empty editable SVG with finite image bounds', async () => {
    const svg = await writeScene('Empty.excalidraw.svg', JSON.stringify({ ...drawing, elements: [] }))
    expect(svg).not.toMatch(/NaN|Infinity/)
    expect((await readScene('Empty.excalidraw.svg', svg)).elements).toEqual([])
  })

  it.each(['', '{}', 'null', '{"elements":false}', '{"elements":[null]}', '{"elements":[{}]}', '{"elements":[{"id":"broken","type":"unknown"}]}', '{"elements":[{"id":"broken","type":"rectangle","x":"bad"}]}', '{"elements":[],"files":[]}'])('rejects invalid JSON %j', (content) => {
    expect(() => parseScene(content)).toThrow('Invalid Excalidraw')
  })

  it('opens a drawing with some unreadable elements with the rest, counts what it left out and clears references to it', async () => {
    const content = JSON.stringify({ type: 'excalidraw', elements: [
      { id: 'box', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, boundElements: [{ id: 'label', type: 'text' }, { id: 'gone', type: 'arrow' }] },
      { id: 'label', type: 'text', x: 1, y: 1, width: 5, height: 5, containerId: 'box', frameId: 'lost-frame' },
      { id: 'gone', type: 'arrow', x: 'wide', y: 0 },
      { id: 'hex', type: 'hexagon', x: 0, y: 0 },
      { type: 'text', x: 0, y: 0 },
      null,
      { id: 'link', type: 'arrow', x: 0, y: 0, startBinding: { elementId: 'box' }, endBinding: { elementId: 'hex' } }
    ] })
    const { scene: salvaged, dropped } = salvageScene(content)
    const scene = salvaged as { elements: Array<Record<string, unknown>> }
    expect(dropped).toBe(4)
    expect(scene.elements.map((element) => element.id)).toEqual(['box', 'label', 'link'])
    expect(scene.elements[0]).toMatchObject({ boundElements: [{ id: 'label', type: 'text' }] })
    expect(scene.elements[1]).toMatchObject({ containerId: 'box', frameId: null })
    expect(scene.elements[2]).toMatchObject({ startBinding: { elementId: 'box' }, endBinding: null })
    expect(() => parseScene(content)).toThrow('Invalid Excalidraw')
    await expect(readSceneReport('Broken.excalidraw', content)).resolves.toMatchObject({ dropped: 4 })
    await expect(readScene('Broken.excalidraw', content)).resolves.toMatchObject({ elements: [{ id: 'box' }, { id: 'label' }, { id: 'link' }] })
    expect(salvageScene('{"type":"excalidraw","elements":[]}').dropped).toBe(0)
  })

  it('reads a Markdown drawing exactly as the same scene in a plain drawing file, salvage included', async () => {
    const scene = { type: 'excalidraw', version: 2, source: 'test', elements: [
      { id: 'box', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, boundElements: [{ id: 'gone', type: 'arrow' }] },
      { id: 'gone', type: 'arrow', x: 'wide', y: 0 },
      { id: 'note', type: 'text', x: 1, y: 2, width: 3, height: 4, text: 'Ünïcode \u2028 line', originalText: 'Ünïcode \u2028 line', containerId: 'missing' },
      null
    ], appState: { viewBackgroundColor: '#ffffff', gridSize: null }, files: {} }
    const json = JSON.stringify(scene, null, 2)
    const markdown = `---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n\n## Drawing\n\`\`\`json\n${json}\n\`\`\`\n%%\n`
    const plain = await readSceneReport('Same.excalidraw', json)
    const fromMarkdown = await readSceneReport('Same.excalidraw.md', markdown)
    expect(fromMarkdown.dropped).toBe(2)
    expect(JSON.stringify(fromMarkdown)).toBe(JSON.stringify(plain))
    await expect(readSceneReport('Not.excalidraw.md', '# Excalidraw Data\n\n## Drawing\n```json\n{"type":"excalidraw","elements":{}}\n```\n')).rejects.toBeInstanceOf(InvalidDrawingError)
  })

  it('names the line where a truncated drawing stops being JSON', () => {
    const content = '{\n  "type": "excalidraw",\n  "elements": [\n    { "id": "a", "type": "text", "x"'
    let caught: unknown
    try { salvageScene(content) } catch (reason) { caught = reason }
    expect(caught).toBeInstanceOf(InvalidDrawingError)
    expect((caught as InvalidDrawingError).line).toBe(4)
    expect(() => salvageScene('{"elements":false}')).toThrow('Invalid Excalidraw')
  })

  it.each(['<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10"/></svg>', '<svg><metadata>broken</metadata>'])('rejects SVGs without a valid scene', async (svg) => {
    await expect(readScene('Drawing.excalidraw.svg', svg)).rejects.toThrow('no valid embedded')
  })

  it('recognizes only the three drawing suffixes', () => {
    for (const path of ['a.excalidraw', 'a.EXCALIDRAW.JSON', 'a.excalidraw.svg']) expect(isDrawingPath(path)).toBe(true)
    for (const path of ['a.json', 'a.svg', 'a.excalidraw.svg.backup']) expect(isDrawingPath(path)).toBe(false)
  })
})
