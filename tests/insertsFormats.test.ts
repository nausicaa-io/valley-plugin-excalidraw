import { describe, expect, it, vi } from 'vitest'
import type { ValleyPluginApi } from '@valley/plugin-sdk'

const pictures = vi.hoisted(() => ({
  latexPicture: vi.fn(async (_api: unknown, tex: string) => ({ file: { mimeType: 'image/svg+xml', dataURL: `data:image/svg+xml,${encodeURIComponent(tex)}` } })),
  notePicture: vi.fn(async () => ({ mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml,note', width: 500, height: 650 })),
  pdfPagePicture: vi.fn(async (_api: unknown, _path: string, page: number) => ({ mimeType: 'image/png', dataURL: `data:image/png;base64,page${page}`, width: 612, height: 792 })),
}))
vi.mock('../src/inserts/pictures', async (original) => ({ ...(await original<typeof import('../src/inserts/pictures')>()), ...pictures }))
vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: vi.fn(), insertRenderers: vi.fn() }))

import { readScene } from '../src/formats'

const image = (id: string, fileId: string, extra: Record<string, unknown> = {}) => ({ id, type: 'image', fileId, x: 0, y: 0, width: 500, height: 400, status: 'saved', isDeleted: false, ...extra })
const drawing = (elements: unknown[], embedded: string[]) => `---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Embedded Files\n${embedded.map((line) => `${line}\n`).join('\n')}\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ type: 'excalidraw', version: 2, source: 'test', elements, appState: {}, files: {} })}\n\`\`\`\n%%\n`
const api = { workspace: { resolveWikilink: (target: string) => target }, realm: {}, backend: { call: vi.fn() } } as unknown as ValleyPluginApi

describe('inserted pictures in Markdown drawings', () => {
  it('draws formulas again from their LaTeX, PDF pages from their page link, and gives a grown note its new height', async () => {
    const content = drawing([
      image('formula', 'f1', { width: 120, height: 40 }),
      image('page', 'p2', { width: 612, height: 792, customData: { realmFile: 'Docs/Paper.pdf', pdfPage: 2 } }),
      image('note', 'n1', { customData: { realmFile: 'Notes/Plan.md' } }),
    ], ['f1: $$e=mc^2$$', 'p2: [[Docs/Paper.pdf#page=2]]', 'n1: [[Notes/Plan.md]]'])
    const scene = await readScene('Board.excalidraw.md', content, document, api)
    const files = scene.files as Record<string, { dataURL: string }>
    const elements = scene.elements as Record<string, unknown>[]
    expect(decodeURIComponent(files.f1.dataURL)).toContain('e=mc^2')
    expect(elements.find((element) => element.id === 'formula')?.customData).toEqual({ latex: 'e=mc^2' })
    expect(pictures.pdfPagePicture).toHaveBeenCalledWith(api, 'Docs/Paper.pdf', 2, document)
    expect(files.p2.dataURL).toBe('data:image/png;base64,page2')
    const note = elements.find((element) => element.id === 'note')!
    expect([note.width, note.height]).toEqual([500, 650])
    expect(pictures.notePicture).toHaveBeenCalledTimes(1)
  })
})
