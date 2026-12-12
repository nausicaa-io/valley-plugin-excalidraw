import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { render, fireEvent, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { codeBlockSvg, codeLanguage, fencedCode, highlightCode, textColumns } from '../src/inserts/codeImage'
import { cssColor, simplifyPoints, splitPath } from '../src/inserts/svgImport'
import { parsePageRange } from '../src/inserts/pdfPages'
import { noteMarkdown, renderNoteSvg } from '../src/inserts/noteImage'
import { latexHtml, preambleMacros, LatexError } from '../src/inserts/latex'
import { isNotePath, isPdfPath, isPlainSvgPath, pictureSource, svgPictureUrl } from '../src/inserts/pictures'
import { DEFAULT_INSERT_SETTINGS, insertSettings } from '../src/settings'
import { embeddedFormula, embeddedPage, parseMarkdownDrawing, serializeMarkdownDrawing } from '../src/markdownDrawing'
import { registerPictureCommands } from '../src/inserts/commands'
import { initRuntime } from '../src/runtime'
import { registerDrawingSession } from '../src/session'

const renderers = {
  renderLatexImage: vi.fn(async (tex: string) => {
    if (tex.includes('\\bad')) throw new Error('Undefined control sequence: \\bad')
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg"><text>${tex}</text></svg>`, width: 120, height: 40 }
  }),
  renderNoteImage: vi.fn(async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', width: 500, height: 320, clipped: false })),
  countPdfPages: vi.fn(async () => 4),
  renderPdfPageImages: vi.fn(async (_bytes: Uint8Array, pages: number[]) => pages.map((page) => ({ page, dataURL: `data:image/png;base64,${page}`, width: 595, height: 842 }))),
  importSvgShapes: vi.fn(async () => ({ elements: [{ type: 'rectangle', x: 0, y: 0, width: 10, height: 10, strokeColor: '#000000', backgroundColor: 'transparent', strokeWidth: 1, opacity: 100 }], width: 10, height: 10, skipped: 1 }))
}
vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: vi.fn(), insertRenderers: vi.fn(async () => renderers) }))

describe('code blocks as pictures', () => {
  it('names fence languages and highlights keywords, strings, comments and numbers', () => {
    expect(['ts', 'py', 'c++', 'SQL', 'unknown'].map(codeLanguage)).toEqual(['typescript', 'python', 'cpp', 'sql', 'plain'])
    const [line] = highlightCode('const n = 42 // answer', 'ts')
    expect(line.map((token) => [token.kind, token.text.trim()]).filter(([, text]) => text)).toEqual([['keyword', 'const'], ['plain', 'n ='], ['number', '42'], ['comment', '// answer']])
    expect(highlightCode('select "a" from t', 'sql')[0].find((token) => token.kind === 'string')?.text).toBe('"a"')
    expect(highlightCode('a\n\nb', 'plain')).toHaveLength(3)
    expect(textColumns('ab漢字')).toBe(6)
  })

  it('draws a light, escaped card sized to the longest line, with the language caption', () => {
    const { svg, width, height } = codeBlockSvg('if (a < b) {\n  return "x & y"\n}', 'js')
    expect(svg).toContain('&lt;')
    expect(svg).toContain('&amp;')
    expect(svg).not.toContain('<script')
    expect(svg).toContain('javascript')
    expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull()
    expect(width).toBeGreaterThan(16 * 0.6 * 'if (a < b) {'.length)
    expect(height).toBeGreaterThan(3 * 16)
  })

  it('finds the first fenced block in pasted text', () => {
    expect(fencedCode('Intro\n```python\nprint(1)\n```\nmore')).toEqual({ language: 'python', code: 'print(1)' })
    expect(fencedCode('~~~\nplain\n~~~')).toEqual({ language: '', code: 'plain' })
    expect(fencedCode('no fence here')).toBeNull()
  })
})

describe('SVG files as editable shapes', () => {
  it('splits paths into closed and open subpaths with relative commands made absolute', () => {
    const parts = splitPath('M10 10 h20 v20 h-20 z m40 0 l10 10')
    expect(parts).toHaveLength(2)
    expect(parts[0]).toMatchObject({ closed: true, vertices: [[10, 10], [30, 10], [30, 30], [10, 30], [10, 10]] })
    expect(parts[1].closed).toBe(false)
    expect(parts[1].vertices).toEqual([[50, 10], [60, 20]])
    expect(splitPath('M0 0 C 10 0 10 10 0 10')[0].vertices).toBeNull()
    expect(splitPath('M0 0 a5 5 0 105 5')[0].d).toMatch(/A/)
  })

  it('simplifies sampled points without losing corners', () => {
    const line = Array.from({ length: 11 }, (_, index) => [index, 0] as [number, number])
    expect(simplifyPoints(line, 0.5)).toEqual([[0, 0], [10, 0]])
    expect(simplifyPoints([[0, 0], [5, 5], [10, 0]], 0.5)).toHaveLength(3)
  })

  it('reads colours and their transparency', () => {
    expect(cssColor('rgb(255, 0, 128)')).toEqual({ color: '#ff0080', alpha: 1 })
    expect(cssColor('rgba(0,0,0,0.5)')).toEqual({ color: '#000000', alpha: 0.5 })
    expect(cssColor('#abc')).toEqual({ color: '#aabbcc', alpha: 1 })
    expect(cssColor('none')).toEqual({ color: 'transparent', alpha: 0 })
    expect(cssColor('rgba(1,2,3,0)').alpha).toBe(0)
  })
})

describe('PDF page ranges', () => {
  it('takes all pages, single pages, ranges and open ends, each page once', () => {
    expect(parsePageRange('', 3)).toEqual([1, 2, 3])
    expect(parsePageRange('1-3, 5', 10)).toEqual([1, 2, 3, 5])
    expect(parsePageRange('8-', 10)).toEqual([8, 9, 10])
    expect(parsePageRange('-2 2 2', 10)).toEqual([1, 2])
    expect(parsePageRange('9-20', 10)).toEqual([9, 10])
    expect(parsePageRange('12', 10)).toEqual([])
  })

  it('refuses what is not a range', () => {
    expect(() => parsePageRange('a-b', 4)).toThrow('Invalid page range')
    expect(() => parsePageRange('3-1', 4)).toThrow('Invalid page range')
  })
})

describe('notes as pictures', () => {
  it('drops frontmatter and comments, shows links as text and images as placeholders, leaves code alone', () => {
    const { markdown, embeds } = noteMarkdown('---\ntags: x\n---\n# Plan\nSee [[Other Note#Goals|the goals]] and [[Folder/Deep]].\n![[Pictures/map.png|300]]\n![[Elsewhere]]\n%% hidden %%\n```\n[[not a link]]\n```\n')
    expect(markdown).not.toContain('tags: x')
    expect(markdown).not.toContain('hidden')
    expect(markdown).toContain('<span class="note-link">the goals</span>')
    expect(markdown).toContain('<span class="note-link">Deep</span>')
    expect(markdown).toContain('<img data-embed="0" alt="map.png" width="300">')
    expect(markdown).toContain('<span class="note-link">Elsewhere</span>')
    expect(markdown).toContain('[[not a link]]')
    expect(embeds).toEqual(['Pictures/map.png'])
  })

  it('renders a self-contained, scriptless picture at the chosen width with realm images inlined', async () => {
    const image = vi.fn(async () => 'data:image/png;base64,AAAA')
    const note = await renderNoteSvg('# Title\n\n<script>alert(1)</script>\n<img src="x" onerror="alert(2)">\n\n==marked== text\n\n![[a.png]]\n\n![web](https://example.com/a.png)', { ...DEFAULT_INSERT_SETTINGS, width: 420, maxHeight: 800, font: '', fontSize: 16, color: '', background: '', border: '', css: '.vnp h1{color:red}' }, document, image)
    expect(note.width).toBe(420)
    expect(note.svg).not.toContain('<script')
    expect(note.svg).not.toContain('onerror')
    expect(note.svg).not.toContain('https://example.com')
    expect(note.svg).toContain('data:image/png;base64,AAAA')
    expect(note.svg).toContain('<mark>marked</mark>')
    expect(note.svg).toContain('.vnp h1{color:red}')
    expect(image).toHaveBeenCalledWith('a.png')
    expect(document.querySelectorAll('.vnp')).toHaveLength(0)
  })
})

describe('LaTeX formulas', () => {
  it('lays a formula out with the preamble macros and names what is wrong', () => {
    expect(latexHtml('e=mc^2')).toContain('katex-display')
    expect(preambleMacros('\\newcommand{\\RR}{\\mathbb{R}}')).toHaveProperty('\\RR')
    expect(latexHtml('x \\in \\RR', '\\newcommand{\\RR}{\\mathbb{R}}')).toContain('mathbb')
    expect(() => latexHtml('\\frac{1}')).toThrow(LatexError)
    expect(() => latexHtml('  ')).toThrow('empty')
    expect(() => latexHtml('x', '\\newcommand{')).toThrow('Preamble')
    expect(latexHtml('\\href{javascript:alert(1)}{x}')).not.toContain('javascript:')
  })
})

describe('picture files and their references', () => {
  it('tells notes, PDFs and plain SVG files from drawings', () => {
    expect(['Notes/a.md', 'b.markdown'].every(isNotePath)).toBe(true)
    expect(['Art/a.excalidraw.md', 'c.txt'].some(isNotePath)).toBe(false)
    expect(isPdfPath('Docs/Paper.PDF')).toBe(true)
    expect(isPlainSvgPath('icons/x.svg')).toBe(true)
    expect(isPlainSvgPath('Art/a.excalidraw.svg')).toBe(false)
    expect(svgPictureUrl('<svg>ä</svg>')).toBe(`data:image/svg+xml;base64,${Buffer.from('<svg>ä</svg>').toString('base64')}`)
  })

  it('knows what a picture element was made from', () => {
    expect(pictureSource({ type: 'image', customData: { latex: 'x^2' } })).toEqual({ latex: 'x^2' })
    expect(pictureSource({ type: 'image', customData: { codeBlock: { code: 'a', language: 'ts' } } })).toEqual({ code: 'a', language: 'ts' })
    expect(pictureSource({ type: 'image', customData: { realmFile: 'Docs/p.pdf', pdfPage: 3 } })).toEqual({ pdf: 'Docs/p.pdf', page: 3 })
    expect(pictureSource({ type: 'image', customData: { realmFile: 'Notes/n.md' } })).toEqual({ note: 'Notes/n.md' })
    expect(pictureSource({ type: 'image', customData: { realmFile: 'a.png' } })).toBeNull()
    expect(pictureSource({ type: 'rectangle', customData: { latex: 'x' } })).toBeNull()
  })

  it('reads formula and page references of Markdown drawings', () => {
    expect(embeddedFormula('$$e=mc^2$$')).toBe('e=mc^2')
    expect(embeddedFormula('$$ $$')).toBeNull()
    expect(embeddedFormula('[[a.png]]')).toBeNull()
    expect(embeddedPage('[[Docs/Paper.pdf#page=3]]')).toBe(3)
    expect(embeddedPage('[[Docs/Paper.pdf#page=3|Paper]]')).toBe(3)
    expect(embeddedPage('[[Docs/Paper.pdf]]')).toBeNull()
  })

  it('keeps one-line formulas as LaTeX and PDF pages as page links in a Markdown drawing, without their picture data', () => {
    const image = (id: string, fileId: string, customData: Record<string, unknown>) => ({ id, type: 'image', fileId, x: 0, y: 0, width: 10, height: 10, isDeleted: false, customData })
    const scene = {
      type: 'excalidraw', version: 2, source: 'test', appState: {},
      elements: [image('a', 'f1', { latex: 'e=mc^2' }), image('b', 'f2', { realmFile: 'Docs/Paper.pdf', pdfPage: 2 }), image('c', 'f3', { latex: 'a\\\\\nb' })],
      files: { f1: { id: 'f1', mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml;base64,AAA' }, f2: { id: 'f2', mimeType: 'image/png', dataURL: 'data:image/png;base64,BBB' }, f3: { id: 'f3', mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml;base64,CCC' } }
    }
    const markdown = serializeMarkdownDrawing(scene as never, null, { compress: false })
    expect(markdown).toContain('f1: $$e=mc^2$$')
    expect(markdown).toContain('f2: [[Docs/Paper.pdf#page=2]]')
    expect(markdown).not.toContain('f3: $$')
    const parsed = parseMarkdownDrawing(markdown)
    expect(parsed.embedded.get('f1')).toBe('$$e=mc^2$$')
    expect(parsed.embedded.get('f2')).toBe('[[Docs/Paper.pdf#page=2]]')
    expect(markdown).not.toContain('AAA')
    expect(markdown).not.toContain('BBB')
    expect(markdown).toContain('CCC')
  })
})

describe('insert settings', () => {
  it('fills defaults, clamps numbers and keeps CSS values from breaking out of their rule', () => {
    expect(insertSettings(undefined)).toEqual(DEFAULT_INSERT_SETTINGS)
    const settings = insertSettings({ settings: { get: () => ({ noteWidth: 99999, pdfScale: '3', pdfColumns: 0, noteColor: 'red;} body{x', latexPreamble: '/Macros/pre.tex', pdfFrames: false }) } } as never)
    expect(settings).toMatchObject({ noteWidth: 3000, pdfScale: 3, pdfColumns: 1, noteColor: 'red bodyx', latexPreamble: 'Macros/pre.tex', pdfFrames: false })
  })
})

function setup(files: Record<string, string>, options: { settings?: Record<string, unknown>; selected?: string[]; elements?: Record<string, unknown>[]; activePath?: string } = {}) {
  const activePath = options.activePath ?? 'Art/Board.excalidraw'
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files, activePath, settings: options.settings ?? {}, indexEntries: [] as never })
  const api = mock.api as ValleyPluginApi
  const entries = Object.keys(files).map((relPath, index) => ({ relPath, mtimeMs: index }))
  Object.assign(api.index, { observe: vi.fn(async () => ({ read: async () => ({ status: 'ready', version: null, count: entries.length, reset: false, missing: [], next: null, entries }), dispose: async () => {} })) })
  const call = vi.fn(async (method: string, payload: { path: string; kind?: string }) => method === 'realm.readFileChunk' && payload.kind === 'document' ? { mimeType: 'application/pdf', base64: 'JVBERg==', nextOffset: 4, done: true } : method === 'realm.readFileChunk' ? { mimeType: 'image/png', base64: payload.path, nextOffset: 1, done: true } : { mimeType: 'image/png', dataURL: `data:image/png;base64,${payload.path}` })
  Object.assign(api.backend, { call })
  Object.assign(api.ui, { readClipboardText: vi.fn(async () => 'Look:\n```py\nprint("hi")\n```') })
  initRuntime(api)
  const insertPictures = vi.fn(async (pictures: unknown[]) => pictures.map((_, index) => `new-${index}`))
  const replacePicture = vi.fn(async () => {})
  const insertShapes = vi.fn(async () => ['shape-0'])
  const session = { insertPictures, replacePicture, insertShapes, get: () => ({ scene: { elements: options.elements ?? [] }, view: { selectedIds: options.selected ?? [] } }) }
  const offSession = registerDrawingSession(activePath, session as never)
  const off = registerPictureCommands(api)
  return { mock, api, call, insertPictures, replacePicture, insertShapes, off: () => { off(); offSession() } }
}

describe('insert commands', () => {
  it('inserts a formula from the CLI and refuses one that cannot be drawn', async () => {
    const { mock, insertPictures, off } = setup({ 'Macros/pre.tex': '\\newcommand{\\RR}{\\mathbb{R}}' }, { settings: { latexPreamble: 'Macros/pre.tex' } })
    expect(await mock.api.commands.execute('excalidraw:insert-latex', { tex: 'x \\in \\RR' })).toEqual({ ok: true, value: { into: 'Art/Board.excalidraw', ids: ['new-0'] } })
    expect(renderers.renderLatexImage).toHaveBeenLastCalledWith('x \\in \\RR', '\\newcommand{\\RR}{\\mathbb{R}}')
    const [[pictures, layout]] = insertPictures.mock.calls as unknown as [[{ file: { mimeType: string }; element: { customData: Record<string, unknown> } }[], unknown]]
    expect(pictures[0].file.mimeType).toBe('image/svg+xml')
    expect(pictures[0].element.customData).toEqual({ latex: 'x \\in \\RR', naturalWidth: 120 })
    expect(layout).toEqual({ columns: 1, gap: 0 })
    expect(await mock.api.commands.execute('excalidraw:insert-latex', { tex: '\\bad' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-latex', { tex: 'x', other: 1 })).toMatchObject({ ok: false })
    off()
  })

  it('opens a formula form with e=mc^2, a live preview, and inserts what is typed', async () => {
    const { mock, insertPictures, off } = setup({})
    const running = mock.api.commands.execute('excalidraw:insert-latex')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const view = render(mock.popovers[0].node as ReactElement)
    const area = view.container.querySelector('textarea')!
    expect(area.value).toBe('e=mc^2')
    await waitFor(() => expect(view.container.querySelector('.excalidraw-insert-preview img')).not.toBeNull())
    fireEvent.change(area, { target: { value: '\\bad' } })
    await waitFor(() => expect(view.getByRole('alert').textContent).toContain('Undefined control sequence'))
    expect((view.container.querySelector('button[type=submit]') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(area, { target: { value: 'a^2+b^2' } })
    await waitFor(() => expect(view.queryByRole('alert')).toBeNull())
    await waitFor(() => expect((view.container.querySelector('button[type=submit]') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.submit(view.container.querySelector('form')!)
    expect(await running).toMatchObject({ ok: true })
    expect((insertPictures.mock.calls[0] as unknown as [{ element: { customData: { latex: string } } }[]])[0][0].element.customData.latex).toBe('a^2+b^2')
    view.unmount()
    const cancelled = mock.api.commands.execute('excalidraw:insert-latex')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(2))
    mock.popovers[1].close()
    expect(await cancelled).toMatchObject({ ok: false })
    off()
  })

  it('fills the code form from a fenced block on the clipboard and keeps code and language on the picture', async () => {
    const { mock, insertPictures, off } = setup({})
    const running = mock.api.commands.execute('excalidraw:insert-code')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const view = render(mock.popovers[0].node as ReactElement)
    expect(view.container.querySelector('textarea')!.value).toBe('print("hi")')
    expect((view.container.querySelector('.excalidraw-insert-language') as HTMLInputElement).value).toBe('py')
    await waitFor(() => expect((view.container.querySelector('button[type=submit]') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.submit(view.container.querySelector('form')!)
    expect(await running).toMatchObject({ ok: true })
    const [[pictures]] = insertPictures.mock.calls as unknown as [[{ element: { customData: Record<string, unknown> } }[]]]
    expect(pictures[0].element.customData.codeBlock).toEqual({ code: 'print("hi")', language: 'py' })
    view.unmount()
    expect(await mock.api.commands.execute('excalidraw:insert-code', { code: 'SELECT 1', language: 'sql' })).toMatchObject({ ok: true })
    expect(await mock.api.commands.execute('excalidraw:insert-code', { code: 7 })).toMatchObject({ ok: false })
    off()
  })

  it('edits the selected formula or code block in place and refuses any other selection', async () => {
    const elements = [
      { id: 'f', type: 'image', customData: { latex: 'x^2' } },
      { id: 'c', type: 'image', customData: { codeBlock: { code: 'a()', language: 'js' } } },
      { id: 'p', type: 'image', customData: { realmFile: 'a.png' } }
    ]
    const { mock, replacePicture, off } = setup({}, { elements, selected: ['f'] })
    expect(await mock.api.commands.execute('excalidraw:edit-picture', { tex: 'x^3' })).toMatchObject({ ok: true, value: { ids: ['f'] } })
    expect((replacePicture.mock.calls[0] as unknown as [string, { element: { customData: { latex: string } } }])[1].element.customData.latex).toBe('x^3')
    expect(await mock.api.commands.execute('excalidraw:edit-picture', { id: 'c', code: 'b()' })).toMatchObject({ ok: true })
    expect((replacePicture.mock.calls[1] as unknown as [string, { element: { customData: { codeBlock: unknown } } }])[1].element.customData.codeBlock).toEqual({ code: 'b()', language: 'js' })
    expect(await mock.api.commands.execute('excalidraw:edit-picture', { id: 'p' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:edit-picture', { id: 'missing' })).toMatchObject({ ok: false })
    off()
  })

  it('inserts a note as a picture that links to it and follows it', async () => {
    const { mock, insertPictures, off } = setup({ 'Notes/Plan.md': '# Plan', 'Art/Inner.excalidraw.md': 'x' })
    expect(await mock.api.commands.execute('excalidraw:insert-note-picture', { path: 'Notes/Plan.md' })).toMatchObject({ ok: true, value: { path: 'Notes/Plan.md' } })
    const [[pictures]] = insertPictures.mock.calls as unknown as [[{ width: number; element: { link: string; customData: Record<string, unknown> } }[]]]
    expect(pictures[0]).toMatchObject({ width: 500, element: { customData: { realmFile: 'Notes/Plan.md' } } })
    expect(pictures[0].element.link).toMatch(/^\[\[.*Plan.*\]\]$/)
    expect((renderers.renderNoteImage.mock.calls.at(-1) as unknown[] | undefined)?.[1]).toMatchObject({ width: 500, maxHeight: 800, fontSize: 16 })
    expect(await mock.api.commands.execute('excalidraw:insert-note-picture', { path: 'Art/Inner.excalidraw.md' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-note-picture', { path: 'Notes/Gone.md' })).toMatchObject({ ok: false })
    off()
  })

  it('places chosen PDF pages in a grid, framed and named, each linking to its page', async () => {
    const { mock, call, insertPictures, off } = setup({ 'Docs/Paper.pdf': '%PDF' }, { settings: { pdfGap: 30 } })
    expect(await mock.api.commands.execute('excalidraw:insert-pdf-pages', { path: 'Docs/Paper.pdf', pages: '2-3', columns: 2, lock: true })).toMatchObject({ ok: true, value: { pages: [2, 3] } })
    expect(call).toHaveBeenCalledWith('realm.readFileChunk', { path: 'Docs/Paper.pdf', offset: 0, kind: 'document' })
    const [[pictures, layout]] = insertPictures.mock.calls as unknown as [[{ element: { link: string; customData: Record<string, unknown> } }[], Record<string, unknown>]]
    expect(pictures.map((picture) => picture.element.link)).toEqual(['[[Docs/Paper.pdf#page=2]]', '[[Docs/Paper.pdf#page=3]]'])
    expect(pictures[1].element.customData).toMatchObject({ realmFile: 'Docs/Paper.pdf', pdfPage: 3 })
    expect(layout).toEqual({ columns: 2, gap: 30, frames: ['Paper – page 2', 'Paper – page 3'], lock: true })
    expect(await mock.api.commands.execute('excalidraw:insert-pdf-pages', { path: 'Docs/Paper.pdf', pages: '9' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-pdf-pages', { path: 'Docs/Paper.pdf', pages: 'x' })).toMatchObject({ ok: false })
    expect(await mock.api.commands.execute('excalidraw:insert-pdf-pages', { path: 'Docs/Paper.pdf', scale: 9 })).toMatchObject({ ok: false })
    off()
  })

  it('asks for the PDF and its pages from the palette', async () => {
    const { mock, insertPictures, off } = setup({ 'Docs/Paper.pdf': '%PDF', 'Notes/a.md': 'x' })
    const running = mock.api.commands.execute('excalidraw:insert-pdf-pages')
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(1))
    const picker = render(mock.popovers[0].node as ReactElement)
    expect([...picker.container.querySelectorAll('.excalidraw-picker-name')].map((node) => node.textContent)).toEqual(['Paper.pdf'])
    fireEvent.keyDown(picker.getByRole('textbox'), { key: 'Enter' })
    picker.unmount()
    await vi.waitFor(() => expect(mock.popovers).toHaveLength(2))
    const form = render(mock.popovers[1].node as ReactElement)
    const pages = form.getByPlaceholderText(/4/)
    fireEvent.change(pages, { target: { value: 'z' } })
    expect(form.getByRole('alert')).toBeTruthy()
    fireEvent.change(pages, { target: { value: '1, 4' } })
    fireEvent.click(form.getByLabelText(/Frame each page/))
    fireEvent.submit(form.container.querySelector('form')!)
    expect(await running).toMatchObject({ ok: true, value: { pages: [1, 4] } })
    expect((insertPictures.mock.calls[0] as unknown as [unknown, Record<string, unknown>])[1]).toMatchObject({ columns: 3, gap: 20, frames: undefined, lock: false })
    form.unmount()
    off()
  })

  it('imports an SVG file as one group of shapes and refuses drawings saved as SVG', async () => {
    const { mock, insertShapes, off } = setup({ 'Icons/star.svg': '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>', 'Art/a.excalidraw.svg': '<svg/>' })
    expect(await mock.api.commands.execute('excalidraw:import-svg', { path: 'Icons/star.svg' })).toMatchObject({ ok: true, value: { ids: ['shape-0'], skipped: 1 } })
    expect(insertShapes).toHaveBeenCalledWith(expect.any(Array), { width: 10, height: 10 })
    expect(await mock.api.commands.execute('excalidraw:import-svg', { path: 'Art/a.excalidraw.svg' })).toMatchObject({ ok: false })
    off()
  })

  it('needs an open drawing', async () => {
    const { mock, off } = setup({ 'Notes/Today.md': 'x' }, { activePath: 'Notes/Today.md' })
    for (const [id, input] of [['insert-latex', { tex: 'x' }], ['insert-code', { code: 'x' }], ['insert-note-picture', { path: 'Notes/Today.md' }], ['import-svg', { path: 'a.svg' }]] as const) {
      expect(await mock.api.commands.execute(`excalidraw:${id}`, input)).toMatchObject({ ok: false })
    }
    off()
  })
})
