/**
 * Parts of a drawing a link or an embed can name after `#`, in the common Markdown drawing link syntax:
 *
 *   [[Drawing#^elementId]]          the element (with its label text)
 *   [[Drawing#^group=elementId]]    every element of the element's outermost group
 *   [[Drawing#^area=elementId]]     everything that overlaps the element's box
 *   [[Drawing#^frame=frameId]]      the frame and its contents (frame id or frame name)
 *   [[Drawing#^clippedframe=id]]    the frame, contents clipped to the frame
 *   [[Drawing#Heading]]             the area around a `# Heading` text element
 *
 * Any of them may end in `,padding=N` (export padding in scene pixels, default 10).
 */
import type { RawScene } from './sceneSerialization'

export type SceneViewKind = 'element' | 'group' | 'area' | 'frame' | 'clippedframe' | 'heading'
export interface SceneViewSpec { kind: SceneViewKind; ref: string; padding: number | null }
export interface SceneView {
  scene: RawScene
  /** Ids of the elements the view names: what an editor selects and zooms to. */
  focusIds: string[]
  /** A frame the export clips to (`clippedframe`). */
  exportingFrameId: string | null
  padding: number
  /** False when the named part does not exist; the scene is then the whole drawing. */
  found: boolean
}

type Element = Record<string, unknown> & { id: string; type: string }
const DEFAULT_PADDING = 10
const MAX_PADDING = 1000

export function parseSceneView(raw: string | null | undefined): SceneViewSpec | null {
  const value = (raw ?? '').trim().replace(/^#/, '')
  if (!value) return null
  const padded = /^(.*?),\s*padding\s*=\s*(\d+)\s*$/i.exec(value)
  const body = (padded ? padded[1] : value).trim()
  const padding = padded ? Math.min(MAX_PADDING, Number(padded[2])) : null
  if (!body.startsWith('^')) return body ? { kind: 'heading', ref: body, padding } : null
  const named = /^\^(group|area|frame|clippedframe)=(.+)$/i.exec(body)
  if (named) return { kind: named[1].toLowerCase() as SceneViewKind, ref: named[2].trim(), padding }
  const ref = body.slice(1).trim()
  return ref ? { kind: 'element', ref, padding } : null
}

/** The `#…` text that names `spec` again (links copied from a selection use this). */
export function formatSceneView(spec: SceneViewSpec): string {
  const body = spec.kind === 'heading' ? spec.ref : spec.kind === 'element' ? `^${spec.ref}` : `^${spec.kind}=${spec.ref}`
  return spec.padding === null ? body : `${body},padding=${spec.padding}`
}

const liveElements = (scene: RawScene): Element[] => ((scene.elements ?? []) as Element[]).filter((element) => element && typeof element.id === 'string' && !element.isDeleted)

function bounds(element: Element): [number, number, number, number] {
  const x = Number(element.x) || 0, y = Number(element.y) || 0
  const points = Array.isArray(element.points) ? element.points as [number, number][] : null
  if (points?.length) {
    const xs = points.map((point) => x + point[0]), ys = points.map((point) => y + point[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  return [x, y, x + (Number(element.width) || 0), y + (Number(element.height) || 0)]
}

const overlaps = (a: [number, number, number, number], b: [number, number, number, number]): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/** Text bound inside `ids`' containers and the containers of texts in `ids`, so a label never shows without its shape. */
function withLabels(elements: Element[], ids: Set<string>): Set<string> {
  const next = new Set(ids)
  for (const element of elements) {
    if (typeof element.containerId === 'string' && ids.has(element.containerId)) next.add(element.id)
    if (element.type === 'text' && ids.has(element.id) && typeof element.containerId === 'string') next.add(element.containerId)
  }
  return next
}

function headingElement(elements: Element[], heading: string): Element | undefined {
  const wanted = heading.trim().toLowerCase()
  return elements.find((element) => element.type === 'text' && /^#{1,6}\s/.test(String(element.originalText ?? element.text ?? ''))
    && String(element.originalText ?? element.text).replace(/^#{1,6}\s+/, '').split('\n')[0].trim().toLowerCase() === wanted)
}

function frameElement(elements: Element[], ref: string): Element | undefined {
  const isFrame = (element: Element) => element.type === 'frame' || element.type === 'magicframe'
  return elements.find((element) => isFrame(element) && element.id === ref) ?? elements.find((element) => isFrame(element) && typeof element.name === 'string' && element.name.trim().toLowerCase() === ref.toLowerCase())
}

/** The part of `scene` that `spec` names; the whole scene (found false) when it names nothing that exists. */
export function sceneForView(scene: RawScene, spec: SceneViewSpec | null): SceneView {
  const elements = liveElements(scene)
  const whole: SceneView = { scene, focusIds: [], exportingFrameId: null, padding: spec?.padding ?? DEFAULT_PADDING, found: !spec }
  if (!spec) return whole
  let ids: Set<string> | null = null
  let focus: string[] = []
  let exportingFrameId: string | null = null
  if (spec.kind === 'frame' || spec.kind === 'clippedframe') {
    const frame = frameElement(elements, spec.ref)
    if (frame) {
      ids = new Set([frame.id, ...elements.filter((element) => element.frameId === frame.id).map((element) => element.id)])
      focus = [frame.id]
      if (spec.kind === 'clippedframe') exportingFrameId = frame.id
    }
  } else {
    const target = spec.kind === 'heading' ? headingElement(elements, spec.ref) : elements.find((element) => element.id === spec.ref)
    if (target) {
      focus = [target.id]
      if (spec.kind === 'element') ids = new Set([target.id])
      else if (spec.kind === 'group') {
        const groups = Array.isArray(target.groupIds) ? target.groupIds as string[] : []
        const outer = groups.at(-1)
        ids = new Set(outer ? elements.filter((element) => Array.isArray(element.groupIds) && (element.groupIds as string[]).includes(outer)).map((element) => element.id) : [target.id])
        focus = [...ids]
      } else {
        const box = bounds(target)
        ids = new Set(elements.filter((element) => overlaps(bounds(element), box)).map((element) => element.id))
      }
    }
  }
  if (!ids) return { ...whole, found: false }
  const kept = withLabels(elements, ids)
  const picked = elements.filter((element) => kept.has(element.id))
  const fileIds = new Set(picked.map((element) => element.fileId).filter((id): id is string => typeof id === 'string'))
  const files = Object.fromEntries(Object.entries(scene.files ?? {}).filter(([id]) => fileIds.has(id)))
  return { scene: { ...scene, elements: picked, files } as RawScene, focusIds: focus, exportingFrameId, padding: spec.padding ?? DEFAULT_PADDING, found: true }
}
