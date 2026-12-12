/**
 * PDF pages as pictures, offline: the bundled PDF.js (served from the plugin's assets, loaded on first use) draws
 * each chosen page onto a canvas at the chosen scale.
 */

/** Pages a range like `1-3, 5, 8-` names in a document of `count` pages, in order without repeats; empty = all. */
export function parsePageRange(text: string, count: number): number[] {
  const pages: number[] = []
  const add = (page: number) => { if (page >= 1 && page <= count && !pages.includes(page)) pages.push(page) }
  const spec = text.trim()
  if (!spec) { for (let page = 1; page <= count; page++) add(page); return pages }
  for (const part of spec.split(/[,;\s]+/).filter(Boolean)) {
    const range = /^(\d*)\s*[-–]\s*(\d*)$/.exec(part)
    if (range) {
      const first = range[1] ? Number(range[1]) : 1, last = range[2] ? Number(range[2]) : count
      if (first > last) throw new Error(`Invalid page range: ${part}`)
      for (let page = first; page <= Math.min(last, count); page++) add(page)
    } else if (/^\d+$/.test(part)) add(Number(part))
    else throw new Error(`Invalid page range: ${part}`)
  }
  return pages
}

export interface PdfPage { page: number; dataURL: string; width: number; height: number }
interface PdfJs {
  GlobalWorkerOptions: { workerPort: unknown; workerSrc: string }
  getDocument(source: PdfSource): PdfLoading
}
interface PdfSource {
  data: Uint8Array; isEvalSupported: boolean; useSystemFonts: boolean; disableFontFace: boolean; enableXfa: boolean; stopAtErrors: boolean
  cMapUrl: string; cMapPacked: boolean; standardFontDataUrl: string; wasmUrl: string; useWorkerFetch: boolean; BinaryDataFactory: new () => PdfData
}
interface PdfData { fetch(request: { kind: string; filename: string }): Promise<Uint8Array> }
const DATA_FOLDERS: Record<string, string> = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' }
interface PdfLoading { promise: Promise<PdfDocument>; destroy(): Promise<void> }
interface PdfDocument { numPages: number; getPage(page: number): Promise<{ getViewport(options: { scale: number }): { width: number; height: number }; render(options: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: unknown; background?: string }): { promise: Promise<void> }; cleanup(): void }> }

/**
 * PDF.js's CMaps (text in fonts a PDF does not embed, such as CJK), standard fonts and JPEG 2000 / JBIG2 decoders, read
 * from the bundled base64 modules: the plugin's assets load by import, not fetch.
 */
export function bundledPdfData(assetBase: string, load: (url: string) => Promise<{ default: string }> = (url) => import(/* @vite-ignore */ url)): new () => PdfData {
  return class {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      const folder = DATA_FOLDERS[kind]
      if (!folder || /^Liberation/.test(filename) || !/^[\w.-]+$/.test(filename)) throw new Error(`No bundled PDF data ${kind} ${filename}.`)
      const text = atob((await load(`${assetBase}pdfjs/${folder}/${filename}.js`)).default)
      const bytes = new Uint8Array(text.length)
      for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index)
      return bytes
    }
  }
}

/**
 * Fonts a PDF names but does not embed come from the bundled standard fonts; the sans family (its font files are
 * OFL-licensed and not bundled) falls back to the system's sans-serif.
 */
export const pdfSource = (bytes: Uint8Array, assetBase: string): PdfSource => ({
  data: bytes.slice(), isEvalSupported: false, useSystemFonts: false, disableFontFace: false, enableXfa: false, stopAtErrors: false,
  cMapUrl: `${assetBase}pdfjs/cmaps/`, cMapPacked: true, standardFontDataUrl: `${assetBase}pdfjs/standard_fonts/`, wasmUrl: `${assetBase}pdfjs/wasm/`,
  useWorkerFetch: false, BinaryDataFactory: bundledPdfData(assetBase)
})
const open = (pdfjs: PdfJs, bytes: Uint8Array, assetBase: string): PdfLoading => pdfjs.getDocument(pdfSource(bytes, assetBase))

let library: Promise<PdfJs> | null = null
/** PDF.js from the plugin's assets, with its worker in a background thread when the frame allows one. */
function loadPdfJs(assetBase: string, owner: Document): Promise<PdfJs> {
  library ??= (async () => {
    const view = owner.defaultView ?? window
    const pdfjs = await import(/* @vite-ignore */ `${assetBase}pdfjs/pdf.min.mjs`) as PdfJs
    const workerUrl = `${assetBase}pdfjs/pdf.worker.min.mjs`
    try { pdfjs.GlobalWorkerOptions.workerPort = new view.Worker(workerUrl, { type: 'module' }) }
    catch {
      // Without a worker thread, PDF.js parses on this thread from the same bundled worker module.
      ;(view as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = await import(/* @vite-ignore */ workerUrl)
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    }
    return pdfjs
  })()
  library.catch(() => { library = null })
  return library
}

/** The page count of the PDF in `bytes`. */
export async function pdfPageCount(bytes: Uint8Array, assetBase: string, owner: Document): Promise<number> {
  const pdfjs = await loadPdfJs(assetBase, owner)
  const loading = open(pdfjs, bytes, assetBase)
  try { return (await loading.promise).numPages } finally { await loading.destroy() }
}

/**
 * `pages` of the PDF in `bytes` as PNG pictures, `scale` times their size in points; their `width`/`height` are the
 * page size in points (the size they are placed at).
 */
export async function renderPdfPages(bytes: Uint8Array, pages: number[], scale: number, assetBase: string, owner: Document): Promise<PdfPage[]> {
  const pdfjs = await loadPdfJs(assetBase, owner)
  const loading = open(pdfjs, bytes, assetBase)
  try {
    const document = await loading.promise
    const rendered: PdfPage[] = []
    for (const number of pages) {
      if (number < 1 || number > document.numPages) throw new Error(`The PDF has no page ${number}.`)
      const page = await document.getPage(number)
      const size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale })
      const canvas = owner.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width)); canvas.height = Math.max(1, Math.round(viewport.height))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No canvas to draw the PDF page on.')
      await page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' }).promise
      rendered.push({ page: number, dataURL: canvas.toDataURL('image/png'), width: Math.round(size.width), height: Math.round(size.height) })
      page.cleanup()
      canvas.width = canvas.height = 0
    }
    return rendered
  } finally { await loading.destroy() }
}
