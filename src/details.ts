import { WORKSPACE_DETAILS_V1, type ValleyPluginApi, type WorkspaceDetailsProvider, type WorkspaceDetailsSnapshot, type WorkspaceDetailValue } from '@valley/plugin-sdk'
import { DRAWING_EXTENSIONS } from './formats'
import { uiText } from './localization'
import { mountedDrawingSession, drawingSession, subscribeDrawing, type DrawingDetails } from './session'

/** Every figure the footer can show for a drawing; Info lists all of them. The footer starts with what a note's shows. */
export const DRAWING_DETAIL_ITEMS = ['backlinks', 'words', 'characters', 'elements', 'selected', 'frames', 'images', 'links', 'zoom', 'tool', 'status', 'saved'] as const
export type DrawingDetailItem = typeof DRAWING_DETAIL_ITEMS[number]
export const DRAWING_DETAIL_DEFAULTS: DrawingDetailItem[] = ['backlinks', 'words', 'characters']
const TOOLS = ['selection', 'lasso', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'image', 'eraser', 'hand', 'frame', 'magicframe', 'embeddable', 'laser']
const REFRESH_MS = 600

const count = (key: string, value: number, language: string): string => uiText(value === 1 ? `${key}_one` : key, { count: value.toLocaleString(language) })

const savedAtFormats = new Map<string, Intl.DateTimeFormat>()
const savedAtFormat = (language: string): Intl.DateTimeFormat => {
  let format = savedAtFormats.get(language)
  if (!format) savedAtFormats.set(language, format = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }))
  return format
}

/** The figures of one open drawing as footer values; `backlinks` is undefined until the link index answered. */
export function detailValues(details: DrawingDetails, backlinks: number | undefined, language: string): Record<DrawingDetailItem, WorkspaceDetailValue> {
  const { stats } = details
  const time = details.savedAt === null ? '' : savedAtFormat(language).format(new Date(details.savedAt))
  const tool = TOOLS.includes(details.tool) ? uiText(`excalidraw.details.tool.${details.tool}`) : details.tool
  return {
    backlinks: backlinks === undefined ? { available: false } : { text: count('excalidraw.details.backlinks', backlinks, language), value: backlinks },
    words: { text: count('excalidraw.details.words', stats.words, language), value: stats.words },
    characters: { text: count('excalidraw.details.characters', stats.characters, language), value: stats.characters },
    elements: { text: count('excalidraw.details.elements', stats.elements, language), value: stats.elements },
    selected: details.selected ? { text: count('excalidraw.details.selected', details.selected, language), value: details.selected } : { text: uiText('excalidraw.details.selected.none'), value: 0 },
    frames: { text: count('excalidraw.details.frames', stats.frames, language), value: stats.frames },
    images: { text: count('excalidraw.details.images', stats.images, language), value: stats.images },
    links: { text: count('excalidraw.details.links', stats.links, language), value: stats.links },
    zoom: { text: new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 }).format(details.zoom) },
    tool: { text: tool, value: tool },
    status: { text: uiText(`excalidraw.details.status.${details.status}`), value: uiText(`excalidraw.details.status.${details.status}`) },
    saved: time ? { text: uiText('excalidraw.details.saved', { time }), value: time } : { available: false }
  }
}

/** Distinct notes and drawings linking to `path`, read from the link index and kept until a realm change. */
function createBacklinkCounts(pluginApi: ValleyPluginApi, notify: () => void) {
  const counts = new Map<string, number>()
  const loading = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  const load = (path: string): void => {
    if (loading.has(path) || disposed) return
    loading.add(path)
    void pluginApi.documents.links(path).then((links) => {
      const sources = new Set(links.backlinks.map((link) => link.target.kind === 'file' ? link.target.path : JSON.stringify(link.target.ref)).filter((source) => source !== path))
      if (!disposed && counts.get(path) !== sources.size) { counts.set(path, sources.size); notify() }
    }).catch(() => {}).finally(() => loading.delete(path))
  }
  // The index takes in a change after the realm event; read again once it settled, never per keystroke.
  const offChanged = pluginApi.realm.onChanged(() => {
    if (disposed || !counts.size) return
    clearTimeout(timer)
    timer = setTimeout(() => { for (const path of counts.keys()) load(path) }, REFRESH_MS)
  })
  return {
    get(path: string): number | undefined { if (!counts.has(path)) load(path); return counts.get(path) },
    dispose(): void { disposed = true; clearTimeout(timer); offChanged(); counts.clear() }
  }
}

export function registerDrawingDetails(pluginApi: ValleyPluginApi): () => void {
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }
  const backlinks = createBacklinkCounts(pluginApi, notify)
  const label = (item: DrawingDetailItem) => ({ id: item, label: uiText(`excalidraw.details.item.${item}`), labelKey: `excalidraw.details.item.${item}`, kind: 'text' as const })
  const provider: WorkspaceDetailsProvider = {
    id: 'excalidraw.details', label: uiText('manifest.name'), labelKey: 'manifest.name', fileExtensions: DRAWING_EXTENSIONS,
    items: DRAWING_DETAIL_ITEMS.map(label), defaultItems: [...DRAWING_DETAIL_DEFAULTS],
    getSnapshot: (context): WorkspaceDetailsSnapshot => {
      const path = context.mountedView?.filePath ?? context.filePath
      if (!path) return { items: {} }
      let details: DrawingDetails | undefined
      try { details = (context.mountedView ? mountedDrawingSession(context.mountedView, pluginApi) : drawingSession(path))?.details?.() } catch { details = undefined }
      if (!details) return { items: {} }
      return { items: detailValues(details, backlinks.get(path), pluginApi.ui.language()) }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      const off = subscribeDrawing(listener)
      const offLanguage = pluginApi.ui.onLanguageChanged(listener)
      return () => { listeners.delete(listener); off(); offLanguage() }
    }
  }
  const off = pluginApi.interop.extensions.provide(WORKSPACE_DETAILS_V1, provider)
  return () => { off(); backlinks.dispose(); listeners.clear() }
}
