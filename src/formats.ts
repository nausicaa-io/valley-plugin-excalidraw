import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { decodeDrawingSvg, encodeDrawingSvg, renderExportImage } from './island'
import type { RawScene } from './sceneSerialization'
import { uiText } from './localization'
import { embeddedFileTarget, embeddedFormula, embeddedPage, isMarkdownDrawingPath, parseMarkdownDrawing, serializeMarkdownDrawing } from './markdownDrawing'
import { drawingSettings } from './settings'
import { api as pluginApi } from './runtime'
import { isNotePath, isPdfPath, latexPicture, notePicture, pdfPagePicture, readRealmImage } from './inserts/pictures'

export const DRAWING_EXTENSIONS = ['.excalidraw.md', '.excalidraw', '.excalidraw.json', '.excalidraw.svg']
const ELEMENT_TYPES = new Set(['rectangle', 'diamond', 'ellipse', 'embeddable', 'iframe', 'image', 'frame', 'magicframe', 'text', 'line', 'arrow', 'freedraw'])

export function isDrawingPath(path: string): boolean {
  return DRAWING_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension))
}

const finite = (value: unknown): boolean => value === undefined || (typeof value === 'number' && Number.isFinite(value))
const validElement = (element: Record<string, unknown> | null): boolean => !!element && typeof element === 'object' && !Array.isArray(element)
  && typeof element.id === 'string' && !!element.id && ELEMENT_TYPES.has(String(element.type)) && ['x', 'y', 'width', 'height'].every((key) => finite(element[key]))

/** The drawing's JSON object, or `null` when the text is not a drawing at all; `position` is where JSON parsing stopped. */
function sceneObject(content: string): { scene: Record<string, unknown> | null; position?: number } {
  let scene: unknown
  try { scene = JSON.parse(content) } catch (reason) {
    const match = /position (\d+)/.exec(String((reason as Error)?.message))
    return { scene: null, position: match ? Number(match[1]) : content.length }
  }
  return { scene: sceneShape(scene) }
}

function sceneShape(scene: unknown): Record<string, unknown> | null {
  if (!scene || typeof scene !== 'object' || Array.isArray(scene)) return null
  const object = scene as Record<string, unknown>
  if (!Array.isArray(object.elements) || (object.type !== undefined && object.type !== 'excalidraw')
    || ['appState', 'files'].some((key) => object[key] !== undefined && (!object[key] || typeof object[key] !== 'object' || Array.isArray(object[key])))) return null
  return object
}

/** Why a file could not be read as a drawing; `line` is the 1-based line where its JSON breaks, when it does. */
export class InvalidDrawingError extends Error {
  constructor(message: string, readonly line?: number) { super(message) }
}

function invalid(content: string, position?: number, message = uiText('excalidraw.error.invalid')): InvalidDrawingError {
  return new InvalidDrawingError(message, position === undefined ? undefined : content.slice(0, position).split('\n').length)
}

/** Strict: every element must be readable. For content Valley writes itself (saves, drafts, templates). */
export function parseScene(content: string): RawScene {
  const { scene, position } = sceneObject(content)
  if (!scene || (scene.elements as Array<Record<string, unknown> | null>).some((element) => !validElement(element))) throw invalid(content, position)
  return scene as RawScene
}

/**
 * Tolerant: a file with some unreadable elements still opens with the rest. `dropped` counts the elements left out;
 * references to them (a bound text's container, a frame, bindings) are cleared so the remaining scene is consistent.
 */
export function salvageScene(content: string): { scene: RawScene; dropped: number } {
  const { scene, position } = sceneObject(content)
  if (!scene) throw invalid(content, position)
  return salvageShape(scene)
}

function salvageShape(scene: Record<string, unknown>): { scene: RawScene; dropped: number } {
  const all = scene.elements as Array<Record<string, unknown> | null>
  const kept = all.filter(validElement) as Array<Record<string, unknown>>
  if (kept.length === all.length) return { scene: scene as RawScene, dropped: 0 }
  const ids = new Set(kept.map((element) => element.id as string))
  const known = (id: unknown): boolean => typeof id === 'string' && ids.has(id)
  const elements = kept.map((element) => {
    const next = { ...element }
    if (next.containerId != null && !known(next.containerId)) next.containerId = null
    if (next.frameId != null && !known(next.frameId)) next.frameId = null
    if (Array.isArray(next.boundElements)) next.boundElements = (next.boundElements as Array<{ id?: unknown }>).filter((bound) => known(bound?.id))
    for (const key of ['startBinding', 'endBinding']) if (next[key] && !known((next[key] as { elementId?: unknown }).elementId)) next[key] = null
    return next
  })
  return { scene: { ...scene, elements } as RawScene, dropped: all.length - kept.length }
}

type RealmImage = { mimeType: string; dataURL: string; width?: number; height?: number }

/** How deep drawings inside drawings render; a drawing that contains itself stops here. */
const NESTING_LIMIT = 3

const blobText = (blob: Blob): Promise<string> => typeof blob.text === 'function' ? blob.text() : new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsText(blob)
})

/** An SVG document as a `data:` URL (UTF-8, base64). */
export function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

/**
 * The picture of a realm file for an image element: the image itself, or for a drawing its current scene rendered as
 * SVG (drawings inside it included, up to a few levels). Null when the file cannot be read or shown.
 */
export async function realmFileImage(sessionApi: ValleyPluginApi, path: string, owner = document, depth = 0, page?: number): Promise<RealmImage | null> {
  try {
    if (isPdfPath(path)) return await pdfPagePicture(sessionApi, path, page ?? 1, owner)
    if (isNotePath(path)) return await notePicture(sessionApi, path, owner)
    if (!isDrawingPath(path)) return await readRealmImage(sessionApi, path)
    if (depth >= NESTING_LIMIT) return null
    const content = await sessionApi.realm.readFile(path)
    if (content === null || content === undefined) return null
    const { scene } = await readSceneReport(path, content, owner, sessionApi, depth + 1)
    const svg = await blobText(await renderExportImage(scene, { format: 'svg', scale: 1, padding: 10, background: false, dark: false, embedScene: false }, owner, sessionApi))
    // Its own size, so a picture following the drawing keeps the drawing's proportions as it grows or shrinks.
    const tag = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
    const width = Number(/\swidth="([\d.]+)"/.exec(tag)?.[1]), height = Number(/\sheight="([\d.]+)"/.exec(tag)?.[1])
    return { mimeType: 'image/svg+xml', dataURL: svgDataUrl(svg), ...(width > 0 && height > 0 ? { width, height } : {}) }
  } catch { return null }
}

/** The realm file an image element shows and follows (`customData.realmFile`), if any. */
export function realmFileOf(element: Record<string, unknown>): string | null {
  const file = (element.customData as { realmFile?: unknown } | undefined)?.realmFile
  return element.type === 'image' && typeof element.fileId === 'string' && typeof file === 'string' && file ? file : null
}

/** Reload the pictures of image elements that follow a realm file, so edits to that image, drawing, note or PDF show up. */
async function refreshRealmFiles(scene: RawScene, sessionApi: ValleyPluginApi, owner: Document, depth: number, done: ReadonlySet<string>): Promise<RawScene> {
  const follow = new Map<string, { path: string; page?: number }>()
  for (const element of (scene.elements ?? []) as Record<string, unknown>[]) {
    const file = element && !element.isDeleted ? realmFileOf(element) : null
    const page = (element?.customData as { pdfPage?: unknown } | undefined)?.pdfPage
    if (file && !done.has(element.fileId as string)) follow.set(element.fileId as string, { path: file, ...(typeof page === 'number' ? { page } : {}) })
  }
  if (!follow.size) return scene
  const files = { ...(scene.files ?? {}) } as Record<string, Record<string, unknown>>
  const sizes = new Map<string, { width: number; height: number }>()
  await Promise.all([...follow].map(async ([fileId, { path, page }]) => {
    const image = await realmFileImage(sessionApi, path, owner, depth, page)
    if (image) files[fileId] = { ...(files[fileId] ?? {}), id: fileId, mimeType: image.mimeType, dataURL: image.dataURL, created: (files[fileId]?.created as number | undefined) ?? 0 }
    if (image?.width && image.height) sizes.set(fileId, { width: image.width, height: image.height })
  }))
  return { ...scene, elements: withPictureSizes(scene.elements, sizes), files } as RawScene
}

/** A note picture keeps its width and takes the height of its note's new picture, so a longer note is not squeezed. */
function withPictureSizes(elements: RawScene['elements'], sizes: ReadonlyMap<string, { width: number; height: number }>): RawScene['elements'] {
  if (!sizes.size || !Array.isArray(elements)) return elements
  return (elements as Record<string, unknown>[]).map((element) => {
    const size = element && sizes.get(element.fileId as string)
    if (!size || typeof element.width !== 'number') return element
    const height = Math.max(1, Math.round(element.width * size.height / size.width))
    return Math.abs(height - Number(element.height)) < 1 ? element : { ...element, height }
  }) as RawScene['elements']
}

/** Load the realm images a Markdown drawing lists under Embedded Files into its file store; a missing image stays a placeholder. */
async function readMarkdownScene(content: string, sessionApi: ValleyPluginApi | undefined, owner: Document, depth: number): Promise<SceneRead> {
  let drawing: ReturnType<typeof parseMarkdownDrawing>
  try { drawing = parseMarkdownDrawing(content) } catch { throw new InvalidDrawingError(uiText('excalidraw.error.markdown')) }
  const shape = sceneShape(drawing.scene)
  if (!shape) throw invalid('')
  const { scene, dropped } = salvageShape(shape)
  if (!sessionApi) return { scene, dropped }
  const files = { ...(scene.files ?? {}) } as Record<string, Record<string, unknown>>
  const loaded = new Set<string>()
  const formulas = new Map<string, string>()
  const sizes = new Map<string, { width: number; height: number }>()
  await Promise.all([...drawing.embedded].map(async ([fileId, reference]) => {
    if (typeof files[fileId]?.dataURL === 'string') return
    // A formula is kept as its LaTeX and drawn again on open.
    const tex = embeddedFormula(reference)
    if (tex !== null) {
      formulas.set(fileId, tex)
      const picture = await latexPicture(sessionApi, tex, owner).catch(() => null)
      if (picture) files[fileId] = { id: fileId, mimeType: picture.file.mimeType, dataURL: picture.file.dataURL, created: 0 }
      return
    }
    const target = embeddedFileTarget(reference)
    if (!target) return
    let path = target
    try { path = sessionApi.workspace.resolveWikilink(target) ?? target } catch { path = target }
    loaded.add(fileId)
    const image = await realmFileImage(sessionApi, path, owner, depth, embeddedPage(reference) ?? undefined)
    // Without a picture the element shows Excalidraw's missing-image placeholder and keeps its reference.
    if (image) files[fileId] = { id: fileId, mimeType: image.mimeType, dataURL: image.dataURL, created: 0 }
    if (image?.width && image.height) sizes.set(fileId, { width: image.width, height: image.height })
  }))
  const elements = withPictureSizes(formulas.size ? (scene.elements as Record<string, unknown>[]).map((element) => {
    const tex = element?.type === 'image' ? formulas.get(element.fileId as string) : undefined
    const data = (element?.customData ?? {}) as Record<string, unknown>
    return tex === undefined || typeof data.latex === 'string' ? element : { ...element, customData: { ...data, latex: tex } }
  }) as RawScene['elements'] : scene.elements, sizes)
  return { scene: await refreshRealmFiles({ ...scene, elements, files } as RawScene, sessionApi, owner, depth, loaded), dropped }
}

export type SceneRead = { scene: RawScene; dropped: number }

/** A drawing file's scene in any of the formats, with the count of unreadable elements that were left out. */
export async function readSceneReport(path: string, content: string, owner = document, sessionApi?: ValleyPluginApi, depth = 0): Promise<SceneRead> {
  const realmApi = sessionApi ?? pluginApi
  if (isMarkdownDrawingPath(path)) return readMarkdownScene(content, realmApi, owner, depth)
  let read: SceneRead
  if (!path.toLowerCase().endsWith('.excalidraw.svg')) read = salvageScene(content)
  else {
    let decoded: unknown
    try { decoded = await decodeDrawingSvg(content, owner, sessionApi) } catch { throw new InvalidDrawingError(uiText('excalidraw.error.svg')) }
    try { read = salvageScene(JSON.stringify(decoded)) } catch { throw new InvalidDrawingError(uiText('excalidraw.error.svg')) }
  }
  return realmApi ? { ...read, scene: await refreshRealmFiles(read.scene, realmApi, owner, depth, new Set()) } : read
}

export async function readScene(path: string, content: string, owner = document, sessionApi?: ValleyPluginApi): Promise<RawScene> {
  return (await readSceneReport(path, content, owner, sessionApi)).scene
}

/**
 * The file content for `json` in `path`'s format. `previous` is the file's current content: a Markdown drawing keeps
 * its frontmatter, its notes above the data and its realm image references from it.
 */
export async function writeScene(path: string, json: string, owner = document, sessionApi?: ValleyPluginApi, previous?: string | null): Promise<string> {
  const scene = parseScene(json)
  if (isMarkdownDrawingPath(path)) return serializeMarkdownDrawing(scene, previous, { compress: drawingSettings(sessionApi ?? pluginApi).compressMarkdown })
  if (!path.toLowerCase().endsWith('.excalidraw.svg')) return json
  return encodeDrawingSvg(scene, owner, sessionApi)
}
