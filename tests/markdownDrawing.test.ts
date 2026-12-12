import { describe, expect, it, vi } from 'vitest'
import { compressToBase64 } from 'lz-string'
import type { PluginBackendApi, ValleyPluginApi } from '@valley/plugin-sdk'
import { EMPTY_MARKDOWN_DRAWING, embeddedFileTarget, frontmatterKeyProblem, frontmatterProperties, isMarkdownDrawingPath, parseMarkdownDrawing, serializeMarkdownDrawing, setFrontmatterProperty } from '../src/markdownDrawing'
import { isDrawingPath, readScene, realmFileImage, realmFileOf, svgDataUrl, writeScene } from '../src/formats'
import { DOCUMENT_MIME_TYPES, REALM_FILE_LIMIT, ensureRealmFolder, readRealmChunk, registerRealmFiles, writeRealmBase64 } from '../src/backend/realmFiles'
import { readRealmImage } from '../src/inserts/pictures'
import { drawingSettings } from '../src/settings'
import type { RawScene } from '../src/sceneSerialization'

const island = vi.hoisted(() => ({ render: vi.fn() }))
vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: island.render }))

const base = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false }
const text = (id: string, value: string, extra: Record<string, unknown> = {}) => ({ ...base, id, type: 'text', x: 0, y: 0, width: 80, height: 20, text: value, originalText: value, fontSize: 20, fontFamily: 5, textAlign: 'left', verticalAlign: 'top', containerId: null, autoResize: true, lineHeight: 1.25, ...extra })
const box = (id: string, link: string | null = null) => ({ ...base, id, type: 'rectangle', x: 100, y: 0, width: 50, height: 40, link })
const image = (id: string, fileId: string, extra: Record<string, unknown> = {}) => ({ ...base, id, type: 'image', x: 0, y: 100, width: 10, height: 10, fileId, status: 'saved', scale: [1, 1], ...extra })
const scene = (elements: unknown[], files: Record<string, unknown> = {}): RawScene => ({ type: 'excalidraw', version: 2, source: 'test', elements, appState: { viewBackgroundColor: '#ffffff', gridSize: null }, files } as RawScene)
const pixel = 'data:image/png;base64,iVBORw0KGgo='

/** A drawing in the layout other Markdown drawing tools write: blank-padded frontmatter, a notice line, links of shapes inside Text Elements. */
function foreignDrawing(elements: unknown[], { compressed = true, embedded = '' } = {}): string {
  const json = JSON.stringify(scene(elements))
  const block = compressed ? `\`\`\`compressed-json\n${compressToBase64(json).match(/.{1,256}/g)!.join('\n\n')}\n\`\`\`` : `\`\`\`json\n${json}\n\`\`\``
  return `---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n\n---\n==⚠  Open this file as a drawing. ⚠==\n\n# Excalidraw Data\n\n## Text Elements\nSee [[Readme]] and https://example.com ^Up4nmT7t\n\n# Overview ^K0ca2Y0Q\n\n[[Plugin]] ^xnD5hOgu\n\n${embedded}%%\n## Drawing\n${block}\n%%`
}

describe('Markdown drawing files', () => {
  it('recognises .excalidraw.md as a drawing format alongside the JSON and SVG formats', () => {
    expect(isMarkdownDrawingPath('Notes/Plan.excalidraw.md')).toBe(true)
    expect(isMarkdownDrawingPath('Notes/Plan.md')).toBe(false)
    expect(isDrawingPath('Notes/Plan.Excalidraw.MD')).toBe(true)
    expect(isDrawingPath('Notes/Plan.md')).toBe(false)
  })

  it.each([true, false])('reads files other tools wrote (compressed %s), including shape links listed under Text Elements', (compressed) => {
    const elements = [text('Up4nmT7t', 'See [[Readme]] and https://example.com'), box('xnD5hOgu', '[[Plugin]]'), text('K0ca2Y0Q', '# Overview')]
    const parsed = parseMarkdownDrawing(foreignDrawing(elements, { compressed }))
    expect(parsed.compressed).toBe(compressed)
    expect(parsed.body).toBe('==⚠  Open this file as a drawing. ⚠==')
    expect(parsed.frontmatter).toContain('excalidraw-plugin: parsed')
    expect(parsed.scene.elements).toEqual(elements)
    expect(parsed.texts.get('xnD5hOgu')).toBe('[[Plugin]]')
  })

  it('round-trips a scene and keeps frontmatter, notes above the data and text with umlauts', () => {
    const elements = [text('t1', 'Grüße\nzweite Zeile'), box('b1', '[[Blätter äöüß]]'), text('t2', '# Überblick')]
    const previous = '---\ntags: [project]\nstatus: draft\n---\nMy notes about the **sketch**.\n\n- [[Linked note]]\n'
    for (const compress of [true, false]) {
      const written = serializeMarkdownDrawing(scene(elements), previous, { compress })
      expect(written).toMatch(/^---\nexcalidraw-plugin: parsed\ntags: \[project\]\nstatus: draft\n---\n/)
      expect(written).toContain('My notes about the **sketch**.\n\n- [[Linked note]]\n\n# Excalidraw Data\n')
      expect(written).toContain('## Text Elements\nGrüße\nzweite Zeile ^t1\n\n[[Blätter äöüß]] ^b1\n\n# Überblick ^t2\n')
      expect(written).toContain(compress ? '```compressed-json\n' : '```json\n')
      const back = parseMarkdownDrawing(written)
      expect(back.scene.elements).toEqual(elements)
      expect(back.body).toBe('My notes about the **sketch**.\n\n- [[Linked note]]')
      expect(serializeMarkdownDrawing(back.scene, written, { compress })).toBe(written)
    }
  })

  it('wraps compressed data in lines of at most 256 characters', () => {
    const elements = Array.from({ length: 60 }, (_, index) => text(`t${index}`, `Label ${index} ${'x'.repeat(index)}`))
    const block = /```compressed-json\n([\s\S]*?)\n```/.exec(serializeMarkdownDrawing(scene(elements), null, { compress: true }))![1]
    expect(block.split('\n').filter(Boolean).every((line) => line.length <= 256)).toBe(true)
    expect(block.split('\n').filter(Boolean).length).toBeGreaterThan(1)
  })

  it('lets edits to the Text Elements section win over the scene data', () => {
    const written = serializeMarkdownDrawing(scene([text('t1', 'Old title'), box('b1', '[[Old]]')]), null, { compress: true })
    const edited = written.replace('Old title ^t1', 'New title with [[Target]] ^t1').replace('[[Old]] ^b1', '[[New target]] ^b1')
    const elements = parseMarkdownDrawing(edited).scene.elements as Record<string, unknown>[]
    expect(elements[0]).toMatchObject({ text: 'New title with [[Target]]', originalText: 'New title with [[Target]]' })
    expect(elements[1]).toMatchObject({ link: '[[New target]]' })
  })

  it('reads an Element Links section with id: link lines', () => {
    const written = serializeMarkdownDrawing(scene([box('b1')]), null, { compress: false })
    const withLinks = written.replace('%%\n## Drawing', '## Element Links\nb1: https://example.com\n\n%%\n## Drawing')
    expect((parseMarkdownDrawing(withLinks).scene.elements as Record<string, unknown>[])[0].link).toBe('https://example.com')
  })

  it('keeps realm image references out of the scene data and drops references of deleted images', () => {
    const previous = foreignDrawing([image('i1', 'f1'), image('i2', 'f2')], { embedded: '## Embedded Files\nf1: [[Assets/photo.png]]\n\nf2: [[Assets/old.png|old]]\n\n' })
    expect([...parseMarkdownDrawing(previous).embedded]).toEqual([['f1', '[[Assets/photo.png]]'], ['f2', '[[Assets/old.png|old]]']])
    const files = { f1: { id: 'f1', mimeType: 'image/png', dataURL: pixel, created: 1 }, f3: { id: 'f3', mimeType: 'image/png', dataURL: pixel, created: 1 } }
    const written = serializeMarkdownDrawing(scene([image('i1', 'f1'), image('i2', 'f2', { isDeleted: true }), image('i3', 'f3')], files), previous, { compress: false })
    expect(written).toContain('## Embedded Files\nf1: [[Assets/photo.png]]\n')
    expect(written).not.toContain('old.png')
    const back = parseMarkdownDrawing(written).scene
    expect(Object.keys(back.files ?? {})).toEqual(['f3'])
  })

  it('writes images inserted from the realm as references to their file, not as stored image data', () => {
    const files = { r1: { id: 'r1', mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml;base64,PHN2Zy8+', created: 1 } }
    const written = serializeMarkdownDrawing(scene([image('i1', 'r1', { customData: { realmFile: 'Sketches/Plan.excalidraw.md' } }), image('i2', 'r2', { customData: { realmFile: 'Gone.png' }, isDeleted: true })], files), null, { compress: false })
    expect(written).toContain('## Embedded Files\nr1: [[Sketches/Plan.excalidraw.md]]\n')
    expect([...parseMarkdownDrawing(written).embedded]).toEqual([['r1', '[[Sketches/Plan.excalidraw.md]]']])
    expect(parseMarkdownDrawing(written).scene.files).toEqual({})
  })

  it('opens an empty or frontmatter-only file as an empty drawing and refuses plain notes', () => {
    expect(parseMarkdownDrawing('').scene.elements).toEqual([])
    expect(parseMarkdownDrawing('---\nexcalidraw-plugin: parsed\n---\n').scene.elements).toEqual([])
    expect(() => parseMarkdownDrawing('# Just a note\n\nSome text.')).toThrow()
    expect(() => parseMarkdownDrawing('%%\n## Drawing\n```compressed-json\nnot-lz-data\n```\n%%')).toThrow()
    expect(parseMarkdownDrawing(EMPTY_MARKDOWN_DRAWING).scene.elements).toEqual([])
    expect(EMPTY_MARKDOWN_DRAWING).toMatch(/^---\nexcalidraw-plugin: parsed\ntags: \[excalidraw\]\n---\n\n# Excalidraw Data\n/)
  })

  it('names the realm path of an embedded file reference', () => {
    expect(embeddedFileTarget('[[Assets/photo.png]]')).toBe('Assets/photo.png')
    expect(embeddedFileTarget('![[photo.png|300]]')).toBe('photo.png')
    expect(embeddedFileTarget('https://example.com/a.png')).toBeNull()
  })
})

describe('Markdown drawings through the plugin formats', () => {
  const sessionApi = (call: ReturnType<typeof vi.fn>, settings: Record<string, unknown> = {}) => ({
    backend: { call },
    workspace: { resolveWikilink: (ref: string) => ref === 'photo' ? 'Assets/photo.png' : null },
    settings: { get: () => settings }
  }) as unknown as ValleyPluginApi

  it('loads listed realm images through the backend and keeps a placeholder for missing ones', async () => {
    const call = vi.fn(async (_method: string, payload: { path: string }) => {
      if (payload.path === 'Assets/photo.png') return { mimeType: 'image/png', base64: pixel.split(',')[1], nextOffset: 8, done: true }
      throw new Error('missing')
    })
    const content = foreignDrawing([image('i1', 'f1'), image('i2', 'f2')], { embedded: '## Embedded Files\nf1: [[photo]]\nf2: [[gone.png]]\n\n' })
    const read = await readScene('Plan.excalidraw.md', content, document, sessionApi(call))
    expect(call).toHaveBeenCalledWith('realm.readFileChunk', { path: 'Assets/photo.png', offset: 0, kind: 'image' })
    expect(call).toHaveBeenCalledWith('realm.readFileChunk', { path: 'gone.png', offset: 0, kind: 'image' })
    expect(read.files).toEqual({ f1: { id: 'f1', mimeType: 'image/png', dataURL: pixel, created: 0 } })
  })

  it('refuses a damaged Markdown drawing with a readable error', async () => {
    await expect(readScene('Plan.excalidraw.md', '# A note\n\nNo drawing here.', document, sessionApi(vi.fn()))).rejects.toThrow('no readable drawing data')
  })

  it('writes Markdown drawings with the compression setting and the previous file content', async () => {
    const json = JSON.stringify(scene([text('t1', 'Hallo Welt')]))
    const previous = '---\ncssclasses: wide\n---\nBack of the note\n'
    const plain = await writeScene('Plan.excalidraw.md', json, document, sessionApi(vi.fn(), { compressMarkdown: false }), previous)
    expect(plain).toContain('cssclasses: wide')
    expect(plain).toContain('Back of the note\n\n# Excalidraw Data')
    expect(plain).toContain('```json\n')
    const packed = await writeScene('Plan.excalidraw.md', json, document, sessionApi(vi.fn()), previous)
    expect(packed).toContain('```compressed-json\n')
    expect((await readScene('Plan.excalidraw.md', packed, document, sessionApi(vi.fn()))).elements).toEqual(JSON.parse(json).elements)
    expect(await writeScene('Plan.excalidraw', json, document, sessionApi(vi.fn()))).toBe(json)
  })
})

describe('drawing settings', () => {
  it('fills defaults and ignores invalid values', () => {
    expect(drawingSettings(undefined)).toEqual({ newDrawingFormat: '.excalidraw.md', drawingFolder: '', drawingTemplate: '', compressMarkdown: true, namePrefix: 'Drawing ', nameDate: 'YYYY-MM-DD HH.mm.ss', theme: 'app', libraryPath: 'Excalidraw/Libraries/local-library.excalidrawlib' })
    expect(drawingSettings({ settings: { get: () => ({ newDrawingFormat: '.excalidraw.md', drawingFolder: '/Sketches/', drawingTemplate: ' Templates/Base.excalidraw.md ', compressMarkdown: false, namePrefix: 'Sketch ', nameDate: ' YYYY ' }) } } as unknown as ValleyPluginApi))
      .toEqual({ newDrawingFormat: '.excalidraw.md', drawingFolder: 'Sketches', drawingTemplate: 'Templates/Base.excalidraw.md', compressMarkdown: false, namePrefix: 'Sketch ', nameDate: 'YYYY', theme: 'app', libraryPath: 'Excalidraw/Libraries/local-library.excalidrawlib' })
    expect(drawingSettings({ settings: { get: () => ({ newDrawingFormat: '.svg', compressMarkdown: 'yes', namePrefix: 3, nameDate: null }) } } as unknown as ValleyPluginApi)).toMatchObject({ newDrawingFormat: '.excalidraw.md', compressMarkdown: true, namePrefix: 'Drawing ', nameDate: 'YYYY-MM-DD HH.mm.ss' })
  })
})

describe('backend realm image access', () => {
  function storage(files: Record<string, Uint8Array>) {
    const written: Record<string, string> = {}
    const grants = new Map<string, { path: string; mode: string }>()
    const api = {
      storage: {
        open: vi.fn(async ({ path, mode }: { path: string; mode: string }) => { const handle = `h${grants.size}`; grants.set(handle, { path, mode }); return { handle } }),
        readBytes: vi.fn(async ({ handle }: { handle: string }, { offset, maxBytes }: { offset: number; maxBytes: number }) => {
          const bytes = files[grants.get(handle)!.path]
          if (!bytes) throw new Error('ENOENT')
          const slice = bytes.slice(offset, offset + maxBytes)
          return { base64: Buffer.from(slice).toString('base64'), nextOffset: offset + slice.length, done: offset + slice.length >= bytes.length }
        }),
        writeBytes: vi.fn(async ({ handle }: { handle: string }, base64: string) => { written[grants.get(handle)!.path] = base64 }),
        mkdir: vi.fn(async ({ handle }: { handle: string }) => { written[`${grants.get(handle)!.path}/`] = 'dir' }),
        close: vi.fn(async () => {})
      },
      rpc: { handle: vi.fn(() => () => {}) }
    }
    return { api: api as unknown as PluginBackendApi, written }
  }

  // The frame's side: backend calls go to the handlers the backend registered.
  function frame(api: PluginBackendApi) {
    const handlers = new Map<string, (payload: unknown) => unknown>()
    ;(api.rpc.handle as unknown as ReturnType<typeof vi.fn>).mockImplementation((method: string, handler: (payload: unknown) => unknown) => { handlers.set(method, handler); return () => {} })
    registerRealmFiles(api)
    const call = vi.fn(async (method: string, payload: unknown) => handlers.get(method)!(payload))
    return { sessionApi: { backend: { call } } as unknown as ValleyPluginApi, call }
  }

  it('reads an image in chunks as a data URL, also when chunks end mid base64 group', async () => {
    const bytes = new Uint8Array(1024 * 1024 * 2 + 5).map((_, index) => index % 251)
    const { api } = storage({ 'Assets/big.png': bytes, 'Assets/a.JPG': new Uint8Array([1, 2, 3]) })
    const { sessionApi } = frame(api)
    const big = await readRealmImage(sessionApi, 'Assets/big.png')
    expect(big.mimeType).toBe('image/png')
    expect(Buffer.from(big.dataURL.split(',')[1], 'base64').equals(Buffer.from(bytes))).toBe(true)
    expect((await readRealmImage(sessionApi, 'Assets/a.JPG')).dataURL).toBe('data:image/jpeg;base64,AQID')
  })

  it('joins a large image without decoding it again, also when the host returns chunks that end mid group', async () => {
    const bytes = new Uint8Array(1024 * 1024 * 3 + 2).map((_, index) => (index * 7) % 256)
    const { api } = storage({ 'Assets/press.webp': bytes })
    const reads = (api.storage.readBytes as unknown as ReturnType<typeof vi.fn>)
    const original = reads.getMockImplementation()!
    reads.mockImplementation((location: unknown, options: { offset: number; maxBytes: number }) => original(location, { ...options, maxBytes: Math.min(options.maxBytes, 1000 * 1000) }))
    const { sessionApi } = frame(api)
    const atob = vi.spyOn(globalThis, 'atob')
    const btoa = vi.spyOn(globalThis, 'btoa')
    const image = await readRealmImage(sessionApi, 'Assets/press.webp')
    expect(Buffer.from(image.dataURL.split(',')[1], 'base64').equals(Buffer.from(bytes))).toBe(true)
    expect(atob).not.toHaveBeenCalled()
    expect(btoa).not.toHaveBeenCalled()
    atob.mockRestore(); btoa.mockRestore()
  })

  it('reads an image just under 32 MB whole, one bounded chunk per backend call, and refuses one past the limit', async () => {
    const near = new Uint8Array(REALM_FILE_LIMIT - 1).map((_, index) => (index * 31) % 256)
    const { api } = storage({ 'Assets/near.png': near, 'Assets/over.png': new Uint8Array(REALM_FILE_LIMIT + 4) })
    const { sessionApi, call } = frame(api)
    const image = await readRealmImage(sessionApi, 'Assets/near.png')
    const base64 = image.dataURL.slice('data:image/png;base64,'.length)
    expect(base64.length).toBe(Math.ceil(near.length / 3) * 4)
    expect(Buffer.from(base64, 'base64').equals(Buffer.from(near))).toBe(true)
    const results = await Promise.all(call.mock.results.map((result) => result.value as Promise<{ base64: string }>))
    expect(results.length).toBeGreaterThan(40)
    expect(Math.max(...results.map((result) => result.base64.length))).toBeLessThanOrEqual(1024 * 1024)
    await expect(readRealmImage(sessionApi, 'Assets/over.png')).rejects.toThrow('larger than 32 MB')
  }, 60_000)

  it('reads a PDF one chunk per call in whole base64 groups, and refuses other files, bad offsets and files past 32 MB', async () => {
    const bytes = new Uint8Array(1024 * 1024 + 7).map((_, index) => (index * 13) % 256)
    const { api } = storage({ 'Docs/press.pdf': bytes, 'Docs/a.png': new Uint8Array([1]) })
    const parts: Buffer[] = []
    let offset = 0
    let calls = 0
    for (;;) {
      const chunk = await readRealmChunk(api, 'Docs/press.pdf', offset, DOCUMENT_MIME_TYPES)
      calls++
      expect(chunk.mimeType).toBe('application/pdf')
      if (!chunk.done) expect(chunk.base64.endsWith('=')).toBe(false)
      parts.push(Buffer.from(chunk.base64, 'base64'))
      if (chunk.done) break
      offset = chunk.nextOffset
    }
    expect(calls).toBe(2)
    expect(Buffer.concat(parts).equals(Buffer.from(bytes))).toBe(true)
    await expect(readRealmChunk(api, 'Docs/a.png', 0, DOCUMENT_MIME_TYPES)).rejects.toThrow('Only PDF files')
    await expect(readRealmChunk(api, 'Docs/press.pdf', -1, DOCUMENT_MIME_TYPES)).rejects.toThrow('byte offset')
    await expect(readRealmChunk(api, 'Docs/press.pdf', 33 * 1024 * 1024, DOCUMENT_MIME_TYPES)).rejects.toThrow('larger than 32 MB')
    await expect(readRealmChunk(api, '../press.pdf', 0, DOCUMENT_MIME_TYPES)).rejects.toThrow('realm-relative')
  })

  it('refuses paths outside the realm, configuration files and non-images', async () => {
    const { api } = storage({})
    for (const path of ['../x.png', '/etc/x.png', '.valley/x.png', 'a//b.png', '', 3]) await expect(readRealmChunk(api, path, 0)).rejects.toThrow('realm-relative')
    await expect(readRealmChunk(api, 'Notes/a.md', 0)).rejects.toThrow('Only image files')
    await expect(writeRealmBase64(api, '../out.png', 'AAAA')).rejects.toThrow('realm-relative')
    await expect(writeRealmBase64(api, 'out.png', 'not base64!')).rejects.toThrow('base64')
  })

  it('reads a PDF as a document but never as a picture, and nothing else as a document', async () => {
    const { api } = storage({ 'Docs/Paper.PDF': new Uint8Array([37, 80, 68, 70]), 'Assets/a.png': new Uint8Array([1]) })
    expect(await readRealmChunk(api, 'Docs/Paper.PDF', 0, DOCUMENT_MIME_TYPES)).toEqual({ mimeType: 'application/pdf', base64: 'JVBERg==', nextOffset: 4, done: true })
    await expect(readRealmChunk(api, 'Docs/Paper.PDF', 0)).rejects.toThrow('Only image files')
    await expect(readRealmChunk(api, 'Assets/a.png', 0, DOCUMENT_MIME_TYPES)).rejects.toThrow('Only PDF files')
    await expect(readRealmChunk(api, '../Paper.pdf', 0, DOCUMENT_MIME_TYPES)).rejects.toThrow('realm-relative')
    const { call } = frame(api)
    expect(await call('realm.readFileChunk', { path: 'Docs/Paper.PDF', offset: 0, kind: 'document' })).toMatchObject({ mimeType: 'application/pdf' })
    await expect(call('realm.readFileChunk', { path: 'Docs/Paper.PDF', offset: 0, kind: 'image' })).rejects.toThrow('Only image files')
    await expect(call('realm.readFileChunk', { path: 'Docs/Paper.PDF', offset: 0 })).rejects.toThrow('Only image files')
  })

  it('writes base64 bytes, creates folders and registers the RPC methods', async () => {
    const { api, written } = storage({})
    expect(await writeRealmBase64(api, 'Exports/a.png', 'AQID')).toEqual({ size: 3 })
    expect(written).toEqual({ 'Exports/a.png': 'AQID' })
    expect(await ensureRealmFolder(api, 'Sketches/2026')).toEqual({ path: 'Sketches/2026' })
    expect(written['Sketches/2026/']).toBe('dir')
    await expect(ensureRealmFolder(api, '.valley/plugins')).rejects.toThrow('realm-relative')
    const off = registerRealmFiles(api)
    expect((api.rpc.handle as ReturnType<typeof vi.fn>).mock.calls.map(([method]) => method)).toEqual(['realm.ensureFolder', 'realm.readFileChunk', 'realm.writeBase64'])
    off()
  })
})

describe('realm files shown inside drawings', () => {
  const svgBlob = (body: string) => new Blob([`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`], { type: 'image/svg+xml' })
  const realmApi = (files: Record<string, string>, call = vi.fn()) => ({
    backend: { call },
    realm: { readFile: vi.fn(async (path: string) => files[path] ?? null) },
    workspace: { resolveWikilink: (ref: string) => ref },
    settings: { get: () => ({}) }
  }) as unknown as ValleyPluginApi

  it('encodes SVG text with umlauts as a base64 data URL', () => {
    const url = svgDataUrl('<svg>Grüße</svg>')
    expect(url.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(new TextDecoder().decode(Uint8Array.from(atob(url.split(',')[1]), (char) => char.charCodeAt(0)))).toBe('<svg>Grüße</svg>')
  })

  it('names the realm file of an image element only when it has one', () => {
    expect(realmFileOf(image('i', 'f', { customData: { realmFile: 'A.png' } }))).toBe('A.png')
    expect(realmFileOf(image('i', 'f'))).toBeNull()
    expect(realmFileOf({ ...box('b'), customData: { realmFile: 'A.png' } })).toBeNull()
  })

  it('reads images through the backend and renders drawings as SVG pictures', async () => {
    const call = vi.fn(async () => ({ mimeType: 'image/png', base64: pixel.split(',')[1], nextOffset: 8, done: true }))
    island.render.mockReset().mockResolvedValue(svgBlob('<rect/>'))
    const api = realmApi({ 'Inner.excalidraw': JSON.stringify(scene([box('b')])) }, call)
    expect(await realmFileImage(api, 'A.png')).toEqual({ mimeType: 'image/png', dataURL: pixel })
    const nested = await realmFileImage(api, 'Inner.excalidraw')
    expect(nested?.mimeType).toBe('image/svg+xml')
    expect(atob(nested!.dataURL.split(',')[1])).toContain('<rect/>')
    expect(island.render).toHaveBeenCalledWith(expect.objectContaining({ elements: [expect.objectContaining({ id: 'b' })] }), expect.objectContaining({ format: 'svg', embedScene: false }), document, api)
    expect(await realmFileImage(api, 'Missing.excalidraw')).toBeNull()
  })

  it('keeps the proportions of a picture that follows a drawing whose bounds changed', async () => {
    island.render.mockReset().mockResolvedValue(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 104 84" width="104" height="84"><rect/></svg>'], { type: 'image/svg+xml' }))
    const api = realmApi({ 'Marked.excalidraw': JSON.stringify(scene([box('b')])) })
    expect(await realmFileImage(api, 'Marked.excalidraw')).toMatchObject({ width: 104, height: 84 })
    const drawing = JSON.stringify(scene([image('pic', 'f-pic', { width: 84, height: 84, customData: { realmFile: 'Marked.excalidraw' } })], { 'f-pic': { id: 'f-pic', mimeType: 'image/svg+xml', dataURL: pixel, created: 1 } }))
    const read = await readScene('Holder.excalidraw', drawing, document, api)
    expect(read.elements?.[0]).toMatchObject({ width: 84, height: Math.round(84 * 84 / 104) })
  })

  it('refreshes pictures that follow realm files when a drawing opens, and stops at a drawing that contains itself', async () => {
    island.render.mockReset().mockResolvedValue(svgBlob('<circle/>'))
    const loop = JSON.stringify(scene([image('self', 'f-self', { customData: { realmFile: 'Loop.excalidraw' } })], { 'f-self': { id: 'f-self', mimeType: 'image/png', dataURL: pixel, created: 7 } }))
    const api = realmApi({ 'Loop.excalidraw': loop })
    const read = await readScene('Loop.excalidraw', loop, document, api)
    expect(read.files?.['f-self']).toMatchObject({ id: 'f-self', mimeType: 'image/svg+xml', created: 7 })
    expect((api.realm.readFile as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3)
  })

  it('renders a drawing listed under Embedded Files of a Markdown drawing instead of reading it as an image', async () => {
    island.render.mockReset().mockResolvedValue(svgBlob('<path/>'))
    const call = vi.fn()
    const api = realmApi({ 'Inner.excalidraw': JSON.stringify(scene([box('b')])) }, call)
    const content = foreignDrawing([image('i1', 'f1')], { embedded: '## Embedded Files\nf1: [[Inner.excalidraw]]\n\n' })
    const read = await readScene('Outer.excalidraw.md', content, document, api)
    expect(call).not.toHaveBeenCalled()
    expect(read.files?.f1).toMatchObject({ mimeType: 'image/svg+xml' })
  })
})


describe('frontmatter properties of a Markdown drawing', () => {
  const file = '---\nexcalidraw-plugin: parsed\ntags:\n  - excalidraw\n  - map\nstatus: draft\nnotes: |\n  first\n  second\n---\nAbove the data.\n\n# Excalidraw Data\n'

  it('lists the top-level properties in file order, block lists as inline lists', () => {
    expect(frontmatterProperties(file)).toEqual([
      { key: 'excalidraw-plugin', value: 'parsed' },
      { key: 'tags', value: '[excalidraw, map]' },
      { key: 'status', value: 'draft' },
      { key: 'notes', value: 'first\nsecond' }
    ])
    expect(frontmatterProperties('# Excalidraw Data\n')).toEqual([])
  })

  it('sets, renames, adds and removes one property and keeps everything else byte for byte', () => {
    expect(setFrontmatterProperty(file, 'status', { key: 'status', value: 'final' })).toBe(file.replace('status: draft', 'status: final'))
    expect(setFrontmatterProperty(file, 'status', { key: 'state', value: 'draft' })).toBe(file.replace('status: draft', 'state: draft'))
    expect(setFrontmatterProperty(file, 'tags', { key: 'tags', value: '[excalidraw, map, area]' })).toBe(file.replace('tags:\n  - excalidraw\n  - map', 'tags: [excalidraw, map, area]'))
    expect(setFrontmatterProperty(file, 'owner', { key: 'owner', value: 'Team A' })).toBe(file.replace('---\nAbove', 'owner: Team A\n---\nAbove'))
    expect(setFrontmatterProperty(file, 'notes', null)).toBe(file.replace('notes: |\n  first\n  second\n', ''))
    expect(setFrontmatterProperty(file, 'notes', { key: 'notes', value: 'one\ntwo' })).toBe(file.replace('first\n  second', 'one\n  two'))
    expect(setFrontmatterProperty(file, 'missing', null)).toBe(file)
  })

  it('gives a file without frontmatter one, and the drawing data survives the edit', () => {
    const plain = serializeMarkdownDrawing({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} } as RawScene, null, { compress: false }).replace(/^---\n[\s\S]*?\n---\n/, '')
    const edited = setFrontmatterProperty(plain, 'status', { key: 'status', value: 'draft' })
    expect(edited.startsWith('---\nstatus: draft\n---\n')).toBe(true)
    expect(parseMarkdownDrawing(edited).scene.elements).toEqual([])
    // Saving the drawing again keeps the property and adds the drawing marker.
    const saved = serializeMarkdownDrawing(parseMarkdownDrawing(edited).scene, edited, { compress: false })
    expect(frontmatterProperties(saved).map((property) => property.key)).toEqual(['excalidraw-plugin', 'status', 'tags'])
  })

  it('refuses an empty, malformed or already used property name', () => {
    expect(frontmatterKeyProblem(file, ' ')).toBe('empty')
    expect(frontmatterKeyProblem(file, 'a: b')).toBe('invalid')
    expect(frontmatterKeyProblem(file, '- item')).toBe('invalid')
    expect(frontmatterKeyProblem(file, 'status')).toBe('taken')
    expect(frontmatterKeyProblem(file, 'status', 'status')).toBeNull()
    expect(frontmatterKeyProblem(file, 'owner')).toBeNull()
  })
})
