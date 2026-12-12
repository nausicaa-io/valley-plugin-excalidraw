import { api } from './runtime'
import excalidrawCss from '@excalidraw/excalidraw/index.css'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import type { EditorHandle, MountOptions, PreviewOptions, RawScene } from './islandRuntime'
import type { ExportOptions } from './exportImage'
import { drawingSettings } from './settings'
import { drawingIsDark, watchDrawingTheme } from './drawingTheme'
import { displayScene, textDisplaySettings } from './textDisplay'
export type { EditorHandle, MountOptions, PreviewOptions, RawScene } from './islandRuntime'

type Island = Pick<typeof import('./islandRuntime'), 'configureAssets' | 'mountEditor' | 'renderPreviewSvg' | 'renderExportImage' | 'decodeDrawingSvg' | 'encodeDrawingSvg' | 'renderLatexImage' | 'renderNoteImage' | 'countPdfPages' | 'renderPdfPageImages' | 'importSvgShapes'>
const islands = new WeakMap<Document, WeakMap<ValleyPluginApi, Promise<Island>>>()
/** The drawing runtime script must load within this; a frame torn down mid-load settles at once. */
export const ISLAND_LOAD_TIMEOUT_MS = 20_000

function loadIsland(document: Document, sessionApi = api): Promise<Island> {
  const sessions = islands.get(document) ?? new WeakMap<ValleyPluginApi, Promise<Island>>()
  islands.set(document, sessions)
  const existing = sessions.get(sessionApi)
  if (existing) return existing
  const assetBase = sessionApi.assets.url('')
  const pending = new Promise<Island>((resolve, reject) => {
    const view = document.defaultView
    if (!view) { sessions.delete(sessionApi); reject(new Error('Drawing frame is gone')); return }
    const script = document.createElement('script')
    let settled = false
    const settle = (island: Island | null, error?: string): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      view.removeEventListener('pagehide', gone)
      script.remove()
      if (island) { resolve(island); return }
      // Forget the failed load so the next preview or editor in this frame starts a fresh one.
      if (sessions.get(sessionApi) === pending) sessions.delete(sessionApi)
      reject(new Error(error))
    }
    const gone = (): void => settle(null, 'Drawing frame was closed while the drawing runtime loaded')
    const timeout = setTimeout(() => settle(null, 'Drawing runtime took too long to load'), ISLAND_LOAD_TIMEOUT_MS)
    view.addEventListener('pagehide', gone)
    script.type = 'module'
    script.src = sessionApi.assets.url('island.js')
    script.onload = () => {
      const island = (view as unknown as { valleyExcalidrawIsland?: Island }).valleyExcalidrawIsland
      if (!island) { settle(null, 'Drawing runtime did not initialize'); return }
      island.configureAssets(assetBase)
      settle(island)
    }
    script.onerror = () => settle(null, 'Unable to load drawing runtime')
    document.head.appendChild(script)
  })
  sessions.set(sessionApi, pending)
  return pending
}

export function ensureExcalidrawStyles(): void {
  const id = 'excalidraw-lib-styles'
  if (document.getElementById(id)) return
  const style = document.createElement('style')
  style.id = id
  style.textContent = excalidrawCss.replace(/url\((["']?)\.\/(fonts\/[^"')]+)\1\)/g,
    (_match, _quote, relativePath) => `url(${JSON.stringify(api.assets.url(relativePath))})`)
  document.head.appendChild(style)
}

export function disposeExcalidrawStyles(): void { document.getElementById('excalidraw-lib-styles')?.remove() }

export async function mountEditor(host: HTMLElement, options: MountOptions): Promise<EditorHandle> {
  ensureExcalidrawStyles()
  const island = await loadIsland(host.ownerDocument)
  const writeClipboardText = (api.ui as { writeClipboardText?: (text: string) => Promise<void> }).writeClipboardText
  const theme = drawingIsDark(drawingSettings(api).theme, host.ownerDocument) ? 'dark' : 'light'
  const initialData = { ...options.initialData, appState: { ...options.initialData.appState, theme } }
  // Read once and on every settings change, not on every painted line.
  let display = textDisplaySettings(api)
  const handle = await island.mountEditor(host, { ...(writeClipboardText ? { writeClipboardText: (text: string) => writeClipboardText.call(api.ui, text) } : {}), textDisplay: () => display, ...options, initialData, language: api.ui.language() })
  let disposed = false
  const updateLanguage = () => { if (!disposed) handle.setLanguage(api.ui.language()) }
  const offLanguage = api.ui.onLanguageChanged(updateLanguage)
  updateLanguage()
  const offTheme = watchDrawingTheme(api, host.ownerDocument, (dark) => { if (!disposed) handle.setTheme(dark) })
  let offDisplay = () => {}
  try {
    offDisplay = api.settings?.subscribe(() => {
      const next = textDisplaySettings(api)
      if (JSON.stringify(next) === JSON.stringify(display)) return
      display = next
      if (!disposed) handle.refreshTextDisplay?.()
    }) ?? offDisplay
  } catch { /* settings are optional in previews */ }
  const unsubscribe = () => { offLanguage(); offTheme(); offDisplay() }
  return {
    ...handle,
    unmount() {
      if (disposed) return
      disposed = true
      unsubscribe()
      handle.unmount()
    }
  }
}

export async function renderPreviewSvg(scene: RawScene, darkMode = false, owner = document, active = () => true, sessionApi = api, options?: PreviewOptions): Promise<SVGSVGElement | null> {
  if (!active()) throw new Error('Drawing preview is no longer active')
  const island = await loadIsland(owner, sessionApi)
  if (!active()) throw new Error('Drawing preview is no longer active')
  const shown = displayScene(scene, textDisplaySettings(sessionApi))
  return options ? island.renderPreviewSvg(shown, darkMode, active, options) : island.renderPreviewSvg(shown, darkMode, active)
}

/** An SVG gets the texts in their display form; a PNG is painted on canvas, where the drawing's own text display applies. */
export async function renderExportImage(scene: RawScene, options: ExportOptions, owner = document, sessionApi = api): Promise<Blob> {
  const island = await loadIsland(owner, sessionApi)
  const display = textDisplaySettings(sessionApi)
  return options.format === 'svg' ? island.renderExportImage(displayScene(scene, display), options) : island.renderExportImage(scene, options, display)
}

export async function decodeDrawingSvg(content: string, owner = document, sessionApi = api): Promise<RawScene> {
  return (await loadIsland(owner, sessionApi)).decodeDrawingSvg(content)
}

export async function encodeDrawingSvg(scene: RawScene, owner = document, sessionApi = api): Promise<string> {
  return (await loadIsland(owner, sessionApi)).encodeDrawingSvg(scene)
}

/** The renderers behind the insert commands, from the drawing runtime of `owner` (each loads its own chunk on first use). */
export async function insertRenderers(owner = document, sessionApi = api): Promise<Pick<Island, 'renderLatexImage' | 'renderNoteImage' | 'countPdfPages' | 'renderPdfPageImages' | 'importSvgShapes'>> {
  const island = await loadIsland(owner, sessionApi)
  return { renderLatexImage: island.renderLatexImage, renderNoteImage: island.renderNoteImage, countPdfPages: island.countPdfPages, renderPdfPageImages: island.renderPdfPageImages, importSvgShapes: island.importSvgShapes }
}
