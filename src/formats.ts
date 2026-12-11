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

export function parseScene(content: string): RawScene {
  try {
    const scene = JSON.parse(content)
    if (!scene || typeof scene !== 'object' || Array.isArray(scene) || !Array.isArray(scene.elements)
      || (scene.type !== undefined && scene.type !== 'excalidraw')
      || scene.elements.some((element: Record<string, unknown> | null) => !element || typeof element !== 'object' || Array.isArray(element)
        || typeof element.id !== 'string' || !element.id || !ELEMENT_TYPES.has(String(element.type))
        || ['x', 'y', 'width', 'height'].some((key) => element[key] !== undefined && (typeof element[key] !== 'number' || !Number.isFinite(element[key]))))
      || ['appState', 'files'].some((key) => scene[key] !== undefined && (!scene[key] || typeof scene[key] !== 'object' || Array.isArray(scene[key])))) throw new Error()
    return scene as RawScene
  } catch { throw new Error(uiText('excalidraw.error.invalid')) }
}

type RealmImage = { mimeType: string; dataURL: string }

/** Load the realm images a Markdown drawing lists under Embedded Files into its file store; a missing image stays a placeholder. */
async function readMarkdownScene(content: string, sessionApi: ValleyPluginApi | undefined): Promise<RawScene> {
  let drawing: ReturnType<typeof parseMarkdownDrawing>
  try { drawing = parseMarkdownDrawing(content) } catch { throw new Error(uiText('excalidraw.error.markdown')) }
  const scene = parseScene(JSON.stringify(drawing.scene))
  if (!drawing.embedded.size || !sessionApi) return scene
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
  return { ...scene, files } as RawScene
}

export async function readScene(path: string, content: string, owner = document, sessionApi?: ValleyPluginApi): Promise<RawScene> {
  if (isMarkdownDrawingPath(path)) return readMarkdownScene(content, sessionApi ?? pluginApi)
  if (!path.toLowerCase().endsWith('.excalidraw.svg')) return parseScene(content)
  try {
    return parseScene(JSON.stringify(await decodeDrawingSvg(content, owner, sessionApi)))
  } catch { throw new Error(uiText('excalidraw.error.svg')) }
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
