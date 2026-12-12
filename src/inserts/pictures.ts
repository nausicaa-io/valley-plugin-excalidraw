/**
 * The pictures the insert commands place: formulas, code blocks, notes and PDF pages, each with the custom data that
 * lets it be edited again or follow its file.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { insertRenderers } from '../island'
import type { InsertedPicture } from '../islandRuntime'
import { insertSettings } from '../settings'
import { codeBlockSvg } from './codeImage'
import { parsePageRange } from './pdfPages'

const NOTE_FILE = /\.(md|markdown)$/i
const DRAWING_FILE = /\.excalidraw(?:\.md|\.json|\.svg)?$/i

/** A Markdown note (not a Markdown drawing): it can go into a drawing as a rendered picture. */
export const isNotePath = (path: string): boolean => NOTE_FILE.test(path) && !DRAWING_FILE.test(path)
export const isPdfPath = (path: string): boolean => /\.pdf$/i.test(path)
/** An SVG file that is not an Excalidraw drawing: it can be imported as editable shapes. */
export const isPlainSvgPath = (path: string): boolean => /\.svg$/i.test(path) && !DRAWING_FILE.test(path)

/** An SVG document as a `data:` URL (UTF-8, base64). */
export function svgPictureUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

/** What a picture element was made from: a formula, a code block, a note or a PDF page; null for any other picture. */
export function pictureSource(element: Record<string, unknown> | undefined): { latex: string } | { code: string; language: string } | { note: string } | { pdf: string; page: number } | null {
  if (!element || element.type !== 'image') return null
  const data = (element.customData ?? {}) as { latex?: unknown; codeBlock?: { code?: unknown; language?: unknown }; realmFile?: unknown; pdfPage?: unknown }
  if (typeof data.latex === 'string') return { latex: data.latex }
  if (data.codeBlock && typeof data.codeBlock.code === 'string') return { code: data.codeBlock.code, language: typeof data.codeBlock.language === 'string' ? data.codeBlock.language : '' }
  if (typeof data.realmFile === 'string' && isPdfPath(data.realmFile)) return { pdf: data.realmFile, page: typeof data.pdfPage === 'number' ? data.pdfPage : 1 }
  if (typeof data.realmFile === 'string' && isNotePath(data.realmFile)) return { note: data.realmFile }
  return null
}

async function readText(api: ValleyPluginApi, path: string): Promise<string> {
  if (!path) return ''
  const content = await api.realm.readFile(path)
  if (content === null || content === undefined) throw new Error(`${path} could not be read.`)
  return content
}

/** The formula `tex` as a picture, with the preamble the settings name. */
export async function latexPicture(api: ValleyPluginApi, tex: string, owner = document): Promise<InsertedPicture> {
  const preamble = await readText(api, insertSettings(api).latexPreamble)
  const { svg, width, height } = await (await insertRenderers(owner, api)).renderLatexImage(tex, preamble)
  return { file: { mimeType: 'image/svg+xml', dataURL: svgPictureUrl(svg) }, width, height, element: { customData: { latex: tex, naturalWidth: width } } }
}

/** The code block as a highlighted picture. */
export function codePicture(code: string, language: string): InsertedPicture {
  const { svg, width, height } = codeBlockSvg(code, language)
  return { file: { mimeType: 'image/svg+xml', dataURL: svgPictureUrl(svg) }, width, height, element: { customData: { codeBlock: { code, language }, naturalWidth: width } } }
}

/** The note at `path` rendered as a picture in the style the settings choose; null when it cannot be read. */
export async function notePicture(api: ValleyPluginApi, path: string, owner = document): Promise<{ mimeType: string; dataURL: string; width: number; height: number } | null> {
  const content = await api.realm.readFile(path)
  if (content === null || content === undefined) return null
  const settings = insertSettings(api)
  const css = await readText(api, settings.noteCss).catch(() => '')
  const image = async (target: string): Promise<string | null> => {
    let resolved = target
    try { resolved = api.workspace.resolveWikilink(target) ?? target } catch { resolved = target }
    const read = await readRealmImage(api, resolved).catch(() => null)
    return read?.dataURL ?? null
  }
  const style = { width: settings.noteWidth, maxHeight: settings.noteMaxHeight, font: settings.noteFont, fontSize: settings.noteFontSize, color: settings.noteColor, background: settings.noteBackground, border: settings.noteBorder, css: css.replace(/<\/?style[^>]*>/gi, '') }
  const { svg, width, height } = await (await insertRenderers(owner, api)).renderNoteImage(content, style, image)
  return { mimeType: 'image/svg+xml', dataURL: svgPictureUrl(svg), width, height }
}

type FileChunk = { mimeType: string; base64: string; nextOffset: number; done: boolean }

// Realm images and PDFs come over in chunks of whole base64 groups: the backend's sandbox cannot hold a large file as one string.
async function readRealmChunks(api: ValleyPluginApi, path: string, kind: 'image' | 'document'): Promise<{ mimeType: string; parts: string[] }> {
  const parts: string[] = []
  let mimeType = ''
  let offset = 0
  for (;;) {
    const chunk = await api.backend.call<FileChunk>('realm.readFileChunk', { path, offset, kind })
    mimeType = chunk.mimeType
    parts.push(chunk.base64)
    if (chunk.done || !(chunk.nextOffset > offset)) break
    offset = chunk.nextOffset
  }
  return { mimeType, parts }
}

/** A realm image as a data URL for the drawing's file store; the chunks join as they are. */
export async function readRealmImage(api: ValleyPluginApi, path: string): Promise<{ mimeType: string; dataURL: string }> {
  const { mimeType, parts } = await readRealmChunks(api, path, 'image')
  return { mimeType, dataURL: `data:${mimeType};base64,${parts.join('')}` }
}

async function readDocument(api: ValleyPluginApi, path: string): Promise<Uint8Array> {
  const parts = (await readRealmChunks(api, path, 'document')).parts.map((base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)))
  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  parts.reduce((at, part) => { bytes.set(part, at); return at + part.length }, 0)
  return bytes
}

// The bytes of a PDF stay read for a moment, so placing or refreshing many of its pages reads it once.
const pdfReads = new Map<string, { at: number; bytes: Promise<Uint8Array> }>()
async function pdfBytes(api: ValleyPluginApi, path: string): Promise<Uint8Array> {
  const now = Date.now()
  for (const [key, read] of pdfReads) if (now - read.at > 10_000) pdfReads.delete(key)
  let read = pdfReads.get(path)
  if (!read) {
    read = { at: now, bytes: readDocument(api, path) }
    pdfReads.set(path, read)
    read.bytes.catch(() => pdfReads.delete(path))
  }
  return read.bytes
}

/** How many pages the PDF at `path` has. */
export async function pdfPageTotal(api: ValleyPluginApi, path: string, owner = document): Promise<number> {
  return (await insertRenderers(owner, api)).countPdfPages(await pdfBytes(api, path))
}

/** Pages `range` names of the PDF at `path` as pictures that link to their page. */
export async function pdfPictures(api: ValleyPluginApi, path: string, range: string, scale: number, link: (page: number) => string, owner = document): Promise<InsertedPicture[]> {
  const renderers = await insertRenderers(owner, api)
  const bytes = await pdfBytes(api, path)
  const pages = parsePageRange(range, await renderers.countPdfPages(bytes))
  if (!pages.length) throw new Error('No pages in that range.')
  const rendered = await renderers.renderPdfPageImages(bytes, pages, scale)
  return rendered.map((page) => ({ file: { mimeType: 'image/png', dataURL: page.dataURL }, width: page.width, height: page.height, element: { link: link(page.page), customData: { realmFile: path, pdfPage: page.page, naturalWidth: page.width } } }))
}

/** One PDF page as the picture of an element that follows the PDF. */
export async function pdfPagePicture(api: ValleyPluginApi, path: string, page: number, owner = document): Promise<{ mimeType: string; dataURL: string } | null> {
  const renderers = await insertRenderers(owner, api)
  const [rendered] = await renderers.renderPdfPageImages(await pdfBytes(api, path), [page], insertSettings(api).pdfScale)
  return rendered ? { mimeType: 'image/png', dataURL: rendered.dataURL } : null
}
