export interface RawScene {
  elements?: readonly unknown[]
  appState?: Record<string, unknown>
  files?: Record<string, unknown>
}

export const LOCAL_APP_STATE_KEYS = ['gridSize', 'gridStep', 'gridModeEnabled', 'viewBackgroundColor'] as const
/** The style the next shape, line or text gets: kept with the drawing, so it reopens with the colours, fill, stroke,
 *  font and arrowheads last picked in it. Excalidraw reads them back when the drawing loads. */
export const STYLE_APP_STATE_KEYS = ['currentItemStrokeColor', 'currentItemBackgroundColor', 'currentItemFillStyle', 'currentItemStrokeWidth',
  'currentItemStrokeStyle', 'currentItemRoughness', 'currentItemOpacity', 'currentItemFontFamily', 'currentItemFontSize', 'currentItemTextAlign',
  'currentItemStartArrowhead', 'currentItemEndArrowhead', 'currentItemArrowType', 'currentItemRoundness'] as const
const KEPT_APP_STATE_KEYS = [...LOCAL_APP_STATE_KEYS, ...STYLE_APP_STATE_KEYS]
const APP_STATE_MARK = '\n  "appState": {'
/** The `source` every saved drawing names: one stable address, so a save never differs from the last only by where the
 *  editor happened to run (its frame's origin changes with every launch). */
export const SCENE_SOURCE = 'https://github.com/nausicaa-io/valley-plugin-excalidraw'
const SOURCE_LINE = /\n  "source": "(?:[^"\\]|\\.)*"/

/** Names {@link SCENE_SOURCE} as the source of a scene encoded with two-space indentation (top-level keys only). */
export function withSource(json: string): string {
  return json.replace(SOURCE_LINE, `\n  "source": ${JSON.stringify(SCENE_SOURCE)}`)
}

/** Adds the drawing's current style to the appState of a scene encoded with two-space indentation. Top-level keys sit
 *  at two spaces after a line break, which no element value can contain, so the mark is the scene's own appState. */
export function withStyle(json: string, appState: Record<string, unknown>): string {
  const at = json.indexOf(APP_STATE_MARK)
  if (at < 0) return json
  const entries = STYLE_APP_STATE_KEYS.flatMap((key) => {
    const value = appState[key]
    return value === undefined || typeof value === 'function' ? [] : [`\n    ${JSON.stringify(key)}: ${JSON.stringify(value)}`]
  })
  if (!entries.length) return json
  const open = at + APP_STATE_MARK.length
  const empty = json[open] === '}'
  return json.slice(0, open) + entries.join(',') + (empty ? '\n  ' : ',') + json.slice(open)
}

type SceneValues = Required<RawScene>

export function createSceneSerialization(read: () => SceneValues, encode: (scene: SceneValues) => string) {
  let fingerprint: unknown[][] | null = null
  let current: SceneValues | null = null
  let json: string | null = null
  let needsRead = true
  let disposed = false
  let version = 0
  const observe = (scene: SceneValues): void => {
    if (disposed) return
    const next: unknown[][] = []
    const files = new Set<string>()
    for (const raw of scene.elements) {
      const element = raw as Record<string, unknown>
      next.push([element.id, element.version, element.versionNonce, element.isDeleted,
        element.version === undefined ? raw : null])
      if (!element.isDeleted && typeof element.fileId === 'string') files.add(element.fileId)
    }
    next.push(KEPT_APP_STATE_KEYS.map((key) => { const value = scene.appState[key]; return value && typeof value === 'object' ? JSON.stringify(value) : value }))
    for (const id of files) {
      const file = scene.files[id]
      next.push([id, ...(file && typeof file === 'object' ? Object.entries(file).flat() : [file])])
    }
    if (!fingerprint || next.length !== fingerprint.length || next.some((row, index) =>
      row.length !== fingerprint![index].length || row.some((value, column) => value !== fingerprint![index][column]))) { json = null; version++ }
    fingerprint = next
    current = scene
    needsRead = false
  }
  return {
    observe,
    invalidate(): void { if (!disposed) { json = null; needsRead = true; version++ } },
    /** The scene as last observed and a number that changes whenever its saved content may have: views and selections leave it. */
    current(): { scene: SceneValues; version: number } | null {
      if (disposed) return null
      if (needsRead) observe(read())
      return current && { scene: current, version }
    },
    serialize(): string {
      if (disposed) return ''
      if (needsRead) observe(read())
      return json ?? (json = encode(current!))
    },
    dispose(): void { disposed = true; fingerprint = null; current = null; json = null }
  }
}
