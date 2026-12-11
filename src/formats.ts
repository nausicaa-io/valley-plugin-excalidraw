import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { decodeDrawingSvg, encodeDrawingSvg } from './island'
import type { RawScene } from './sceneSerialization'
import { uiText } from './localization'
import { embeddedFileTarget, isMarkdownDrawingPath, parseMarkdownDrawing, serializeMarkdownDrawing } from './markdownDrawing'
import { drawingSettings } from './settings'
import { api as pluginApi } from './runtime'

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
  if (!scene || typeof scene !== 'object' || Array.isArray(scene)) return { scene: null }
  const object = scene as Record<string, unknown>
  if (!Array.isArray(object.elements) || (object.type !== undefined && object.type !== 'excalidraw')
    || ['appState', 'files'].some((key) => object[key] !== undefined && (!object[key] || typeof object[key] !== 'object' || Array.isArray(object[key])))) return { scene: null }
  return { scene: object }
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

type RealmImage = { mimeType: string; dataURL: string }

/** Load the realm images a Markdown drawing lists under Embedded Files into its file store; a missing image stays a placeholder. */
async function readMarkdownScene(content: string, sessionApi: ValleyPluginApi | undefined): Promise<SceneRead> {
  let drawing: ReturnType<typeof parseMarkdownDrawing>
  try { drawing = parseMarkdownDrawing(content) } catch { throw new InvalidDrawingError(uiText('excalidraw.error.markdown')) }
  const { scene, dropped } = salvageScene(JSON.stringify(drawing.scene))
  if (!drawing.embedded.size || !sessionApi) return { scene, dropped }
  const files = { ...(scene.files ?? {}) } as Record<string, Record<string, unknown>>
  await Promise.all([...drawing.embedded].map(async ([fileId, reference]) => {
    if (typeof files[fileId]?.dataURL === 'string') return
    const target = embeddedFileTarget(reference)
    if (!target) return
    let path = target
    try { path = sessionApi.workspace.resolveWikilink(target) ?? target } catch { path = target }
    try {
      const image = await sessionApi.backend.call<RealmImage>('realm.readDataUrl', { path })
      files[fileId] = { id: fileId, mimeType: image.mimeType, dataURL: image.dataURL, created: 0 }
    } catch { /* the element shows Excalidraw's missing-image placeholder and keeps its reference */ }
  }))
  return { scene: { ...scene, files } as RawScene, dropped }
}

export type SceneRead = { scene: RawScene; dropped: number }

/** A drawing file's scene in any of the formats, with the count of unreadable elements that were left out. */
export async function readSceneReport(path: string, content: string, owner = document, sessionApi?: ValleyPluginApi): Promise<SceneRead> {
  if (isMarkdownDrawingPath(path)) return readMarkdownScene(content, sessionApi ?? pluginApi)
  if (!path.toLowerCase().endsWith('.excalidraw.svg')) return salvageScene(content)
  let decoded: unknown
  try { decoded = await decodeDrawingSvg(content, owner, sessionApi) } catch { throw new InvalidDrawingError(uiText('excalidraw.error.svg')) }
  try { return salvageScene(JSON.stringify(decoded)) } catch { throw new InvalidDrawingError(uiText('excalidraw.error.svg')) }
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
