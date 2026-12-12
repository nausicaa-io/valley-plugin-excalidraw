import { freePlace, occupiedBoxes } from './inserts/placement'
import { drawingStats, type DrawingStats } from './drawingStats'
import type { ComponentProps } from 'react'
import { configureFontAssets } from './fontAssets'
let assetBase = ''
export function configureAssets(value: string): void { assetBase = value; configureFontAssets(value) }
import { createElement, useEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { NativeBridge, NativeRequest } from './nativeBridge'
import { renderExport, type ExportLib, type ExportOptions } from './exportImage'
import { installDrawingTools, installTextLinks, type DrawingTools, type ToolsApi, type ToolsLibrary, type ToolText } from './drawingTools'
import { installPresentation, type Presentation, type PresentationApi, type PresentationText } from './presentation'
import excalidrawCss from '@excalidraw/excalidraw/index.css'
import { createSceneSerialization, withSource, withStyle, type RawScene } from './sceneSerialization'
import type { ImportedElement } from './inserts/svgImport'
import type { NoteStyle } from './inserts/noteImage'
import { installTextDisplay, type TextDisplay } from './textDisplay'
export type { RawScene } from './sceneSerialization'

// `typeof import(...)` is a pure type query (erased at runtime), so these types
// cost nothing — the library JS only evaluates when `loadLib()` first runs.
type ExcalidrawModule = typeof import('@excalidraw/excalidraw')
type ExcalidrawProps = ComponentProps<ExcalidrawModule['Excalidraw']>
type ImperativeApi = Parameters<NonNullable<ExcalidrawProps['excalidrawAPI']>>[0]

let libPromise: Promise<ExcalidrawModule> | null = null
function loadLib(): Promise<ExcalidrawModule> {
  return (libPromise ??= import('@excalidraw/excalidraw'))
}

export interface EditorHandle {
  /** Serialize the live scene to canonical `.excalidraw` JSON (stable across pan/zoom). */
  serialize(): string
  /** Replace the on-canvas scene (used for external-change reloads). */
  updateScene(scene: RawScene, capture?: boolean): void
  getView(): { selectedIds: string[]; scrollX: number; scrollY: number; zoom: number; readOnly: boolean }
  restoreView(view: { selectedIds?: string[]; scrollX?: number; scrollY?: number; zoom?: number; readOnly?: boolean }): void
  /** Zoom and scroll so every element fits the canvas (nothing for an empty drawing); waits for the first layout. */
  /** Settles once Excalidraw has loaded the initial scene (its API exists before that, and the load replaces the view). */
  loaded?: Promise<void>
  fitToContent(): void
  /** After a view was restored or the canvas widened: when less than half of the content shows, frame it (keeping the zoom when it fits). */
  keepContentInView?(): void
  /** True while a gesture or a text edit is under way (typing, drawing, dragging, resizing), when a save would interrupt it. */
  busy?(): boolean
  /** What the drawing holds (counted again only after its content changed) and the tool in hand. */
  details?(): { stats: DrawingStats; tool: string }
  /** Select the elements and bring them into view (zoomed to fit, never past 100 %); false when none of them exists. */
  revealElements(ids: string[]): boolean
  setLanguage(language: string): void
  /** Show the drawing light or dark; the saved drawing does not change. */
  setTheme(dark: boolean): void
  /** Paint texts again after the link or task display settings changed; the scene does not change. */
  refreshTextDisplay?(): void
  controls?(): DrawingControls
  nativeAction?(name: string, value: unknown, beforePerform: () => void, beforeApply: () => void, beforeEffect?: () => Promise<void>): Promise<void>
  tool?(type: string, beforeEffect?: () => Promise<void>): void | Promise<void>
  pen?(enabled: boolean): void
  toolLock?(): void
  library?(): Promise<readonly unknown[]>
  updateLibrary?(items: unknown[], merge: boolean): Promise<void>
  sidebar?(open: boolean): void
  nativeControl?(form: string, action: string, value: unknown, beforeEffect: () => Promise<void>): Promise<void>
  nativeEdit?(action: string, value: Record<string, unknown>, beforeEffect: () => Promise<void>): Promise<void>
  /** Sticky note, bucket fill and stroke-to-shape (keys N, B, Shift+X and the toolbar buttons). */
  tools?: DrawingTools
  /** Frames as slides, and full screen (Shift+Alt+P, Shift+Alt+F and the toolbar buttons). */
  presentation?: Presentation
  /** Open the stock image export dialog. */
  openExportDialog?(): void
  /** Show a short message on the canvas. */
  toast?(message: string): void
  /** Add a picture at the middle of the view, at its own size up to `maxSize`, and select it. */
  insertImage?(file: { dataURL: string; mimeType: string }, element: { link?: string; customData?: Record<string, unknown> }, maxSize?: number): Promise<string>
  /** Add an embedded realm file (a live preview card) at the middle of the view and select it. */
  insertEmbeddable?(element: { link: string; width?: number; height?: number; customData?: Record<string, unknown> }): string
  /** Add pictures in a grid at the middle of the view (each in a frame when `frames` names them), grouped and selected. */
  insertPictures?(pictures: InsertedPicture[], layout: PictureLayout): string[]
  /** Give the picture element `id` a new picture and size, keeping its middle where it was. */
  replacePicture?(id: string, picture: InsertedPicture): void
  /**
   * Change elements as one undo step: `edit` gets the live elements and the drawing's files and returns the elements to
   * write (changed or new, by id), files to add and what to select; the ids written.
   */
  editElements?(edit: ElementEdit): string[]
  /** Add imported shapes (their positions relative to the import's top left) at the middle of the view as one group. */
  insertShapes?(shapes: ImportedElement[], size: { width: number; height: number }): string[]
  /** Tear the island down (unmounts its React root). */
  unmount(): void
}

export interface ElementEditResult { elements: Record<string, unknown>[]; files?: { id: string; mimeType: string; dataURL: string }[]; select?: string[] }
export type ElementEdit = (elements: readonly Record<string, unknown>[], files: Readonly<Record<string, { mimeType: string; dataURL: string }>>, place: (size: { width: number; height: number }) => { x: number; y: number }) => ElementEditResult
/** A picture to place: its data, the size it is placed at, and its element's link and custom data. */
export interface InsertedPicture { file: { dataURL: string; mimeType: string }; width: number; height: number; element: { link?: string | null; customData?: Record<string, unknown> } }
/** Room between a framed picture and its frame, in scene units. */
export const FRAME_PADDING = 32
export interface PictureLayout { columns: number; gap: number; frames?: string[]; lock?: boolean }

export interface RealmSave {
  /** The realm path a file the editor saves as `suggestedName` goes to; null cancels. */
  choose(suggestedName: string): Promise<string | null>
  write(path: string, blob: Blob): Promise<void>
  /** The message shown once `path` is written. */
  saved(path: string): string
}

interface RealmSaver { host: HTMLElement; save: RealmSave; toast(message: string): void }
const realmSavers: RealmSaver[] = []
let lastSaver: RealmSaver | undefined

/**
 * The stock export and "save to" buttons write through the File System Access save picker. In a drawing frame that
 * picker writes into the realm for the editor in use (focused, else last used), so nothing lands outside the realm.
 */
/** Let `host`'s editor take the frame's save picker while it is in use; returns the release. */
export function registerRealmSaver(host: HTMLElement, save: RealmSave, toast: (message: string) => void): () => void {
  const saver: RealmSaver = { host, save, toast }
  const use = () => { lastSaver = saver }
  installRealmSavePicker(host.ownerDocument.defaultView ?? window)
  realmSavers.push(saver)
  host.addEventListener('pointerdown', use, true)
  host.addEventListener('focusin', use)
  return () => {
    const index = realmSavers.indexOf(saver)
    if (index >= 0) realmSavers.splice(index, 1)
    if (lastSaver === saver) lastSaver = undefined
    host.removeEventListener('pointerdown', use, true)
    host.removeEventListener('focusin', use)
  }
}

function installRealmSavePicker(win: Window): void {
  const target = win as unknown as { showSaveFilePicker?: (options?: { suggestedName?: string }) => Promise<unknown>; valleyRealmSavePicker?: boolean }
  if (target.valleyRealmSavePicker) return
  target.valleyRealmSavePicker = true
  const native = target.showSaveFilePicker
  target.showSaveFilePicker = async (options) => {
    const focused = win.document.activeElement
    const saver = realmSavers.find((entry) => focused && entry.host.contains(focused)) ?? (lastSaver && realmSavers.includes(lastSaver) ? lastSaver : realmSavers.at(-1))
    if (!saver) { if (native) return native.call(win, options); throw new DOMException('Nothing to save from.', 'AbortError') }
    const path = await saver.save.choose(options?.suggestedName || 'Drawing')
    if (!path) throw new DOMException('Saving was cancelled.', 'AbortError')
    const name = path.slice(path.lastIndexOf('/') + 1)
    let latest = new Blob([])
    const handle = {
      kind: 'file', name,
      queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      isSameEntry: async (other: unknown) => other === handle,
      getFile: async () => new File([latest], name, { type: latest.type }),
      createWritable: async () => {
        const parts: BlobPart[] = []
        const unwrap = (data: unknown): BlobPart => data && typeof data === 'object' && 'type' in data && (data as { type: unknown }).type === 'write' ? (data as unknown as { data: BlobPart }).data : data as BlobPart
        const sink = {
          write: (data: unknown) => { parts.push(unwrap(data)) },
          close: async () => { latest = new Blob(parts, { type: parts[0] instanceof Blob ? parts[0].type : '' }); await saver.save.write(path, latest); saver.toast(saver.save.saved(path)) },
          abort: () => { parts.length = 0 }
        }
        // A real stream, so `blob.stream().pipeTo(writable)` works as with a native file handle.
        if (typeof WritableStream !== 'function') return { write: async (data: unknown) => sink.write(data), close: sink.close, abort: async () => sink.abort() }
        const stream = new WritableStream(sink)
        return Object.assign(stream, { write: async (data: unknown) => { const writer = stream.getWriter(); try { await writer.write(data) } finally { writer.releaseLock() } } })
      }
    }
    return handle
  }
}


const isRealmEmbedLink = (link: string): boolean => /^!?\[\[[^\]]+\]\]$/.test(link.trim())

const randomId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => byte.toString(16).padStart(2, '0')).join('')

/** The natural size of a picture; one without a size counts as 400 × 300. */
function imageSize(owner: Document, src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new (owner.defaultView ?? window).Image()
    const done = () => { clearTimeout(timer); resolve(image.naturalWidth && image.naturalHeight ? { width: image.naturalWidth, height: image.naturalHeight } : { width: 400, height: 300 }) }
    const timer = setTimeout(done, 3000)
    image.onload = done
    image.onerror = done
    image.src = src
  })
}

/** An embedded realm file: a box the editor draws the file into with Valley's own preview. */
function RealmEmbed({ link, element, render }: { link: string; element: { id: string; customData?: Record<string, unknown> }; render: NonNullable<MountOptions['renderRealmEmbed']> }) {
  const box = useRef<HTMLDivElement>(null)
  const path = typeof element.customData?.realmFile === 'string' ? element.customData.realmFile : ''
  useEffect(() => box.current ? render(box.current, link, element) : undefined, [link, path])
  return createElement('div', { ref: box, className: 'excalidraw-realm-embed' })
}

export interface DrawingControls {
  revision: string
  activeTool: string
  toolLocked: boolean
  penMode: boolean
  openMenu: string | null
  dialog: { name: string; tab: string | null } | null
  sidebar: { name: string; tab: string | null } | null
  history: { undo: boolean; redo: boolean }
  actions: { name: string; enabled: boolean; viewMode: boolean }[]
  values: Record<string, string | number | boolean | null>
  receipt: ReturnType<NativeBridge['receipt']>
  forms: Record<string, { revision: string; value: Record<string, unknown> }>
}

export interface MountOptions {
  initialData: RawScene
  language?: string
  /** Fired on every Excalidraw edit; the caller debounces + pulls `serialize()`. */
  onChange(): void
  onNativeRequest?(request: NativeRequest): Promise<void>
  /** Host clipboard writer; native copy actions write through it instead of the frame's navigator clipboard. */
  writeClipboardText?(text: string): Promise<void>
  acceptsNativeRequest?(request: NativeRequest): boolean
  /** Labels and messages of the drawing tools, in the user's language. */
  toolText?: ToolText
  /** Labels and messages of presentation and full screen, in the user's language. */
  presentationText?: PresentationText
  /** The drawing's name: the stock export dialog shows it and names its files after it. */
  name?: string
  /** Starting values of the stock image export dialog. */
  exportDefaults?: { scale: number; background: boolean; dark: boolean; embedScene: boolean }
  /** Where the stock export and save buttons write: into the realm instead of a download. */
  realmSave?: RealmSave
  /**
   * Draw the realm file an embedded element links to (`[[path]]`) into `container`; returns its cleanup. Without it
   * such elements stay empty frames.
   */
  renderRealmEmbed?(container: HTMLElement, link: string, element: { id: string; customData?: Record<string, unknown> }): () => void
  /** The drawing library to start with, and a call whenever it changes (added, removed, renamed or imported items). */
  libraryItems?: readonly unknown[]
  onLibraryChange?(items: readonly unknown[]): void
  /** The user panned or zoomed. */
  onViewport?(view: { scrollX: number; scrollY: number; zoom: number }): void
  /** The link under the pointer while Cmd/Ctrl is held (always with `previewWithoutKey`), for a preview card; null when it leaves. */
  onLinkHover?(link: { href: string; elementId: string; clientX: number; clientY: number } | null): void
  /** Preview links on plain hover, without Cmd/Ctrl. */
  previewWithoutKey?(): boolean
  /** How texts show links and task boxes on the canvas; read on every paint, so keep it cheap. */
  textDisplay?(): TextDisplay
  /** A hyperlink on an element was activated; `href` is its raw link string. */
  onLinkOpen(href: string, preventDefault: () => void, elementId?: string, nativeEvent?: { metaKey?: boolean; ctrlKey?: boolean }): void
}

/** Configure the read-only app-asset origin that serves Excalidraw's bundled fonts. */
function ensureAssetPath(): void {
  const w = window as unknown as { EXCALIDRAW_ASSET_PATH?: string }
  w.EXCALIDRAW_ASSET_PATH = assetBase
}

let stylesInjected = false
/** Inject the library's own stylesheet once (esbuild inlines it as text). */
export function ensureExcalidrawStyles(): void {
  if (stylesInjected) return
  stylesInjected = true
  const id = 'excalidraw-lib-styles'
  if (document.getElementById(id)) return
  const el = document.createElement('style')
  el.id = id
  el.textContent = excalidrawCss.replace(
    /url\((["']?)\.\/(fonts\/[^"')]+)\1\)/g,
    (_match, _quote, relativePath) => `url(${JSON.stringify(`${assetBase}${relativePath}`)})`
  )
  document.head.appendChild(el)
}

export function disposeExcalidrawStyles(): void {
  document.getElementById('excalidraw-lib-styles')?.remove()
  stylesInjected = false
}

/** How much of the content's bounding box (`[minX, minY, maxX, maxY]`, scene units) a view shows, from 0 to 1; a line counts by its length. */
export function visibleShare(bounds: readonly [number, number, number, number], view: { x: number; y: number; width: number; height: number }): number {
  const [minX, minY, maxX, maxY] = bounds
  const width = Math.max(1, maxX - minX), height = Math.max(1, maxY - minY)
  const overlapX = Math.min(minX + width, view.x + view.width) - Math.max(minX, view.x)
  const overlapY = Math.min(minY + height, view.y + view.height) - Math.max(minY, view.y)
  return overlapX <= 0 || overlapY <= 0 ? 0 : Math.min(1, overlapX / width) * Math.min(1, overlapY / height)
}

/** Mount a full, editable Excalidraw canvas into `host`, on its own React root. */
/** The canvas rectangle, in canvas pixels, that the toolbar, the style panel, an open sidebar and the footer leave clear,
 *  with a small margin; the whole canvas when nothing is drawn over it or the result would be too small to use. */
export function clearArea(host: ParentNode, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const root = host.querySelector('.excalidraw')
  if (!root) return { x: 0, y: 0, width, height }
  const base = root.getBoundingClientRect(), margin = 16
  const rects = (selector: string) => [...root.querySelectorAll(selector)].map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0)
  // A bar counts for the edge it sits at: the narrow layout puts `.App-toolbar` in the footer and stretches the bottom bar's wrapper over the whole height.
  const bar = (rect: DOMRect, upper: boolean) => rect.height < height / 2 && (rect.top + rect.height / 2 - base.top < height / 2) === upper
  let top = 0, left = 0, right = width, bottom = height
  for (const rect of rects('.App-toolbar, .App-toolbar-container, .layer-ui__wrapper__top-right, .App-menu_top__left')) if (bar(rect, true)) top = Math.max(top, rect.bottom - base.top)
  for (const rect of rects('.App-menu__left')) left = Math.max(left, rect.right - base.left)
  // The narrow layout's tool rail (reading mode, lock, hand, then undo and redo) runs down the right edge.
  for (const rect of rects('.sidebar, .default-sidebar, .mobile-misc-tools-container')) if (rect.left - base.left > width / 2) right = Math.min(right, rect.left - base.left)
  for (const rect of rects('.layer-ui__wrapper__footer-left, .layer-ui__wrapper__footer-right, .App-bottom-bar, .App-toolbar')) if (bar(rect, false)) bottom = Math.min(bottom, rect.top - base.top)
  const area = { x: left + margin, y: top + margin, width: right - left - 2 * margin, height: bottom - top - 2 * margin }
  return area.width < width / 4 || area.height < height / 4 ? { x: 0, y: 0, width, height } : area
}

export async function mountEditor(host: HTMLElement, opts: MountOptions): Promise<EditorHandle> {
  ensureAssetPath()
  ensureExcalidrawStyles()
  const lib = await loadLib()
  const { Excalidraw, serializeAsJSON, restoreElements, CaptureUpdateAction, getCommonBounds } = lib

  let imp: ImperativeApi | null = null
  let disposed = false
  let controlSource = '', controlRevision = 0
  const bridge = (): NativeBridge => {
    if (disposed || !imp) throw new Error('The Excalidraw viewer is unavailable.')
    const native = (imp as ImperativeApi & { __valleyNative?: NativeBridge }).__valleyNative
    if (!native) throw new Error('The pinned Excalidraw native action bridge is unavailable. Rebuild its owning plugin.')
    return native
  }
  let stats: DrawingStats | null = null, statsVersion = -1
  // Texts measured with other font metrics than the ones that loaded (a drawing saved elsewhere, a font that arrived
  // after the scene) are painted into a box of their stored size and cut off. Each is shown re-measured; the file keeps
  // its stored text until that element is edited, so looking at a drawing never makes it unsaved.
  const measuredText = new Map<string, { shown: Record<string, unknown>; version: unknown; nonce: unknown; stored: unknown }>()
  // Excalidraw edits an element in place and bumps its version: from then on the element itself is what gets saved.
  const unedited = (record: { shown: Record<string, unknown>; version: unknown; nonce: unknown } | undefined, element: unknown): boolean =>
    !!record && record.shown === element && record.version === (element as Record<string, unknown>).version && record.nonce === (element as Record<string, unknown>).versionNonce
  const storedElement = (element: unknown): unknown => {
    const record = measuredText.get((element as { id: string }).id)
    return unedited(record, element) ? record!.stored : element
  }
  const serialization = createSceneSerialization(
    () => ({ elements: imp!.getSceneElements(), appState: imp!.getAppState() as unknown as Record<string, unknown>, files: imp!.getFiles() }),
    ({ elements, appState, files }) => withStyle(withSource(serializeAsJSON((measuredText.size ? elements.map(storedElement) : elements) as Parameters<typeof serializeAsJSON>[0], appState, files as Parameters<typeof serializeAsJSON>[2], 'local')), appState)
  )
  const languageCodes: Record<string, string> = { en: 'en', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', 'zh-CN': 'zh-CN' }
  let langCode = languageCodes[opts.language ?? 'en'] ?? 'en'
  const root: Root = createRoot(host)
  const mac = /Mac|iPhone|iPad/.test(host.ownerDocument.defaultView?.navigator.platform ?? '')
  const labelControls = () => {
    for (const [action, shortcut, keys] of mac
      ? [['undo', '⌘Z', 'Meta+Z'], ['redo', '⇧⌘Z', 'Meta+Shift+Z']]
      : [['undo', 'Ctrl+Z', 'Control+Z'], ['redo', 'Ctrl+Shift+Z', 'Control+Shift+Z']]) {
      const button = host.querySelector<HTMLButtonElement>(`[data-testid="button-${action}"]`)
      if (!button) continue
      button.dataset.drawingTooltip = `${button.getAttribute('aria-label') ?? action} (${shortcut})`
      button.setAttribute('aria-keyshortcuts', keys)
    }
    for (const control of host.querySelectorAll<HTMLElement>('.mobile-misc-tools-container [title]')) {
      control.dataset.drawingTooltip = control.title
      control.removeAttribute('title')
    }
  }
  const historyObserver = new MutationObserver(labelControls)
  historyObserver.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'title'] })
  let pendingView: Parameters<EditorHandle['restoreView']>[0] | null = null
  // Excalidraw hands out its API from the constructor and loads `initialData` afterwards, replacing the view;
  // views and fits asked for earlier wait for that load, and `loaded` tells callers when the scene is in place.
  let loaded = false, markLoaded!: () => void
  const whenLoaded = new Promise<void>((resolve) => { markLoaded = resolve })
  const noteLoaded = (): void => {
    if (loaded || disposed || !imp || imp.getAppState().isLoading) return
    loaded = true
    const defaults = opts.exportDefaults
    if (opts.name !== undefined || defaults) imp.updateScene({ appState: { ...(opts.name !== undefined ? { name: opts.name } : {}), ...(defaults ? { exportScale: defaults.scale, exportBackground: defaults.background, exportWithDarkMode: defaults.dark, exportEmbedScene: defaults.embedScene } : {}) } as never, captureUpdate: CaptureUpdateAction.NEVER })
    if (pendingView) { const view = pendingView; pendingView = null; restoreView(view) }
    if (pendingFit) fitToContent()
    markLoaded()
    measureTextSoon()
  }
  let measureQueued = false
  const measureTextSoon = (): void => {
    if (measureQueued || disposed) return
    measureQueued = true
    // After the fonts' own load handling, which drops the shapes painted with a fallback font.
    setTimeout(() => { measureQueued = false; measureText() }, 0)
  }
  const measureText = (): void => {
    if (disposed || !imp || !loaded || !serialization.current()?.scene.elements.some((element) => (element as { type?: string }).type === 'text')) return
    const all = imp.getSceneElementsIncludingDeleted()
    const state = imp.getAppState() as { editingTextElement?: { id: string } | null; newElement?: { id: string } | null }
    const busyIds = new Set([state.editingTextElement?.id, state.newElement?.id])
    const texts = all.filter((element) => element.type === 'text' && !element.isDeleted && !busyIds.has(element.id)) as unknown as Record<string, unknown>[]
    if (!texts.length) return
    // Excalidraw's own measure on load (`refreshDimensions`), on free auto-sized copies: each text keeps its lines as
    // written (a label is not wrapped anew to its shape) and only its size is taken; the box keeps the stored one's anchor
    // (its alignment, and for a label in a shape its vertical alignment too), so centred labels stay centred.
    const measured = new Map(restoreElements(texts.map((text) => ({ ...text, containerId: null, autoResize: true })) as unknown as Parameters<typeof restoreElements>[0], null, { repairBindings: true, refreshDimensions: true })
      .map((element) => [element.id, element as unknown as Record<string, unknown>]))
    const shown = new Map<string, Record<string, unknown>>()
    for (const text of texts) {
      const next = measured.get(text.id as string)
      if (!next) continue
      const width = Number(next.width), height = Number(next.height), dw = Number(text.width) - width, dh = Number(text.height) - height
      if (!(Math.abs(dw) > 0.5 || Math.abs(dh) > 0.5)) continue
      const across = text.textAlign === 'center' ? 0.5 : text.textAlign === 'right' ? 1 : 0
      const down = !text.containerId ? 0 : text.verticalAlign === 'middle' ? 0.5 : text.verticalAlign === 'bottom' ? 1 : 0
      const copy = { ...text, x: Number(text.x) + dw * across, y: Number(text.y) + dh * down, width, height }
      const record = measuredText.get(text.id as string)
      measuredText.set(text.id as string, { shown: copy, version: text.version, nonce: text.versionNonce, stored: unedited(record, text) ? record!.stored : text })
      shown.set(text.id as string, copy)
    }
    if (!shown.size) return
    // The same versions: history, the saved scene and its fingerprint stay as they were.
    flushSync(() => imp?.updateScene({ elements: all.map((element) => shown.get(element.id) ?? element), captureUpdate: CaptureUpdateAction.NEVER } as unknown as Parameters<ImperativeApi['updateScene']>[0]))
  }
  const fontSet = host.ownerDocument.fonts as FontFaceSet | undefined
  fontSet?.addEventListener?.('loadingdone', measureTextSoon)
  const restoreView: EditorHandle['restoreView'] = (view) => {
    if (disposed) return
    if (!imp || !loaded) { pendingView = { ...pendingView, ...view }; return }
    const before = imp.getAppState()
    const selected = view.selectedIds ? Object.fromEntries(view.selectedIds.map((id) => [id, true])) : view.readOnly !== undefined && view.readOnly !== before.viewModeEnabled ? { ...before.selectedElementIds } : undefined
    // Commit synchronously so a receipt read right after sees this view, as updateScene does.
    flushSync(() => imp?.updateScene({ appState: { ...(selected ? { selectedElementIds: selected } : {}), ...(view.scrollX !== undefined ? { scrollX: view.scrollX } : {}), ...(view.scrollY !== undefined ? { scrollY: view.scrollY } : {}), ...(view.zoom !== undefined ? { zoom: { value: view.zoom } } : {}), ...(view.readOnly !== undefined ? { viewModeEnabled: view.readOnly } : {}) }, captureUpdate: CaptureUpdateAction.NEVER } as Parameters<ImperativeApi['updateScene']>[0]))
    // Excalidraw drops the selection whenever view mode flips (including the write fence's own lock), so re-apply it once that flip has committed.
    if (selected && view.readOnly !== undefined && JSON.stringify(imp.getAppState().selectedElementIds) !== JSON.stringify(selected)) flushSync(() => imp?.updateScene({ appState: { selectedElementIds: selected }, captureUpdate: CaptureUpdateAction.NEVER } as Parameters<ImperativeApi['updateScene']>[0]))
  }

  let pendingFit = false, lastWidth = 0
  const fitToContent = (): void => {
    if (disposed) return
    const state = imp?.getAppState()
    if (!imp || !loaded || !state?.width || !state.height) { pendingFit = true; return }
    pendingFit = false
    const elements = imp.getSceneElements()
    if (!elements.length) return
    // A small drawing is centred at 100 %, never magnified; a large one shrinks down to the stock 10 % floor.
    frameElements(elements, 1)
  }
  const keepContentInView = (): void => {
    const state = imp?.getAppState()
    if (disposed || !imp || !loaded || !state?.width || !state.height) return
    const elements = imp.getSceneElements()
    if (!elements.length) return
    const zoom = state.zoom.value, area = clearArea(host, state.width, state.height)
    const bounds = getCommonBounds(elements as Parameters<typeof getCommonBounds>[0])
    if (visibleShare(bounds, { x: area.x / zoom - state.scrollX, y: area.y / zoom - state.scrollY, width: area.width / zoom, height: area.height / zoom }) >= 0.5) return
    frameElements(elements, zoom)
  }
  // Fit elements into the part of the canvas no toolbar, style panel, sidebar or footer covers, so a fitted drawing
  // or a jump target is wholly visible rather than tucked behind the controls drawn over the canvas.
  const frameElements = (elements: readonly unknown[], maxZoom: number): void => {
    const state = imp?.getAppState()
    if (!imp || !state?.width || !state.height) return
    const [minX, minY, maxX, maxY] = getCommonBounds(elements as Parameters<typeof getCommonBounds>[0])
    const area = clearArea(host, state.width, state.height)
    const zoom = Math.min(maxZoom, Math.max(0.1, Math.min(area.width / Math.max(1, maxX - minX), area.height / Math.max(1, maxY - minY)) * 0.9))
    const scrollX = (area.x + area.width / 2) / zoom - (minX + maxX) / 2, scrollY = (area.y + area.height / 2) / zoom - (minY + maxY) / 2
    flushSync(() => imp?.updateScene({ appState: { zoom: { value: zoom }, scrollX, scrollY }, captureUpdate: CaptureUpdateAction.NEVER } as Parameters<ImperativeApi['updateScene']>[0]))
  }
  let offRouting: (() => void) | undefined, offClipboard: (() => void) | undefined
  let tools: DrawingTools | undefined, lastTool: string | undefined
  const toolText: ToolText = opts.toolText ?? ((key) => key)
  const toolIcon = (paths: string[]) => createElement('svg', { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, ...paths.map((d, index) => createElement('path', { key: index, d })))
  const presentationText: PresentationText = opts.presentationText ?? ((key) => key)
  const toolButton = (key: 'sticky' | 'bucket' | 'shape' | 'present' | 'fullscreen', paths: string[], run: () => void, pressed?: boolean) => createElement('button', { key, type: 'button', className: 'excalidraw-valley-tool', 'data-testid': `valley-tool-${key}`, title: key === 'present' ? presentationText('start') : key === 'fullscreen' ? presentationText('fullscreen') : toolText(key), 'aria-label': key === 'present' ? presentationText('start') : key === 'fullscreen' ? presentationText('fullscreen') : toolText(key), ...(pressed === undefined ? {} : { 'aria-pressed': pressed }), onClick: run }, toolIcon(paths))
  const renderTools = (_mobile: boolean, appState: { viewModeEnabled?: boolean }) => appState.viewModeEnabled || !tools ? null : createElement('div', { className: 'excalidraw-valley-tools', role: 'group' },
    toolButton('sticky', ['M5 4h14v10l-6 6H5z', 'M13 20v-6h6'], () => tools?.stickyNote()),
    toolButton('bucket', ['M5 11l7-7 7 7-7 7z', 'M5 11h14', 'M20 15c0 1.5-1 2.5-1 3.5a1 1 0 0 0 2 0c0-1-1-2-1-3.5'], () => tools?.toggleBucket(), tools.bucket),
    toolButton('shape', ['M4 16c2-6 4-9 7-6s4 4 9-4', 'M14 14h6v6h-6z'], () => tools?.strokeToShape()),
    toolButton('present', ['M4 5h16v11H4z', 'M12 16v4', 'M8 20h8', 'M10 8.5v4l3.5-2z'], () => { if (!presentation?.show()) toast(presentationText('noFrames')) }),
    toolButton('fullscreen', ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'], () => { void presentation?.toggleFullscreen() }))
  const props: ExcalidrawProps = {
    initialData: (opts.libraryItems ? { ...opts.initialData, libraryItems: opts.libraryItems } : opts.initialData) as ExcalidrawProps['initialData'],
    ...(opts.onLibraryChange ? { onLibraryChange: (items: readonly unknown[]) => { if (!disposed) opts.onLibraryChange!(items) } } : {}),
    handleKeyboardGlobally: true,
    excalidrawAPI: (a: ImperativeApi) => {
      if (disposed) return
      imp = a
      if (opts.onNativeRequest) { offRouting?.(); offRouting = bridge().routing(opts.onNativeRequest, opts.acceptsNativeRequest) }
      if (opts.writeClipboardText) { offClipboard?.(); offClipboard = bridge().clipboard(opts.writeClipboardText) }
      noteLoaded()
      opts.onChange()
    },
    onScrollChange: (scrollX, scrollY, zoom) => { if (!disposed && !pendingFit) opts.onViewport?.({ scrollX, scrollY, zoom: zoom.value }) },
    onChange: (elements, appState, files) => {
      if (disposed) return
      noteLoaded()
      const tool = (appState as { activeTool?: { type?: string } }).activeTool?.type
      // Picking another tool leaves the bucket; a change still on its way from before the bucket started does not.
      if (tools?.bucket && tool !== lastTool && tool !== 'selection') tools.toggleBucket(false)
      lastTool = tool
      if (pendingFit && loaded && (appState as { width?: number }).width) fitToContent()
      // A pane widened from narrow (a split closed, the window grown) brings back content its narrow view had lost.
      const width = (appState as { width?: number }).width ?? 0
      if (loaded && lastWidth > 0 && width > lastWidth * 1.25) queueMicrotask(keepContentInView)
      if (width) lastWidth = width
      serialization.observe({ elements, appState: appState as unknown as Record<string, unknown>, files })
      opts.onChange()
    },
    // Realm links (`[[path]]`) are always embeddable: Valley draws them, not a web frame.
    validateEmbeddable: (link: string) => isRealmEmbedLink(link) ? true : undefined,
    renderEmbeddable: (element) => {
      const link = element.link ?? ''
      if (!opts.renderRealmEmbed || !isRealmEmbedLink(link)) return null
      return createElement(RealmEmbed, { key: element.id, link, element: { id: element.id, customData: (element as { customData?: Record<string, unknown> }).customData }, render: opts.renderRealmEmbed })
    },
    onLinkOpen: (element, event) => {
      if (disposed) return
      const href = (element as { link?: string | null }).link ?? ''
      opts.onLinkOpen(href, () => event.preventDefault(), element.id, (event as { detail?: { nativeEvent?: { metaKey?: boolean; ctrlKey?: boolean } } }).detail?.nativeEvent)
    }
  }
  // A fresh top-right renderer each time, so the tool buttons follow the bucket's pressed state.
  const render = () => root.render(createElement(Excalidraw, { ...props, renderTopRightUI: ((mobile: boolean, appState: { viewModeEnabled?: boolean }) => renderTools(mobile, appState)) as ExcalidrawProps['renderTopRightUI'], langCode }))
  tools = installDrawingTools(host, () => disposed ? null : imp as unknown as ToolsApi | null, lib as unknown as ToolsLibrary, toolText, () => { if (!disposed) render() })
  const presentation = installPresentation(host, () => disposed ? null : imp as unknown as PresentationApi | null, CaptureUpdateAction.NEVER, presentationText, () => { if (!disposed) opts.onChange() })
  const sceneView = () => { const state = imp!.getAppState(), zoom = state.zoom.value; return { x: -state.scrollX, y: -state.scrollY, width: state.width / zoom, height: state.height / zoom } }
  // New content goes beside what is already in view, never on top of it.
  const placeFree = (size: { width: number; height: number }) => freePlace(size, sceneView(), occupiedBoxes(imp!.getSceneElements()))
  // Content placed outside the view (a crowded view) is scrolled to.
  const reveal = (box: { x: number; y: number; width: number; height: number }, created: readonly unknown[]) => {
    const view = sceneView()
    if (box.x < view.x || box.y < view.y || box.x + box.width > view.x + view.width || box.y + box.height > view.y + view.height) imp?.scrollToContent?.(created as Parameters<ImperativeApi['scrollToContent']>[0], { animate: false })
  }
  const addCentered = (partial: Record<string, unknown> & { width: number; height: number }): string => {
    const id = randomId()
    const { x, y } = placeFree(partial)
    const [created] = restoreElements([{ id, x, y, angle: 0, ...partial }] as unknown as Parameters<typeof restoreElements>[0], null, { repairBindings: true })
    flushSync(() => imp?.updateScene({ elements: [...imp!.getSceneElementsIncludingDeleted(), created], appState: { selectedElementIds: { [id]: true } }, captureUpdate: CaptureUpdateAction.IMMEDIATELY } as unknown as Parameters<ImperativeApi['updateScene']>[0]))
    reveal({ x, y, width: partial.width, height: partial.height }, [created])
    serialization.invalidate()
    opts.onChange()
    return id
  }
  const toast = (message: string) => { if (!disposed) imp?.setToast({ message, closable: true, duration: 5000 }) }
  const offRealmSave = opts.realmSave ? registerRealmSaver(host, opts.realmSave, toast) : () => {}
  const offTextLinks = installTextLinks(host, () => disposed ? null : imp as unknown as ToolsApi | null, (href, elementId, newTab) => { if (!disposed) opts.onLinkOpen(href, () => {}, elementId, { metaKey: newTab, ctrlKey: newTab }) }, opts.onLinkHover ? { withoutKey: () => !!opts.previewWithoutKey?.(), show: (link) => { if (!disposed) opts.onLinkHover?.(link) } } : undefined, opts.textDisplay)
  const offTextDisplay = opts.textDisplay && host.ownerDocument.defaultView ? installTextDisplay(host.ownerDocument.defaultView, opts.textDisplay) : () => {}
  render()

  return {
    loaded: whenLoaded,
    tools,
    presentation,
    serialize(): string {
      // Excalidraw hands out its API from the constructor, before `initialData` is loaded.
      if (!imp || imp.getAppState().isLoading) return ''
      return serialization.serialize()
    },
    updateScene(scene: RawScene, capture = false): void {
      serialization.invalidate()
      if (scene.files && imp) imp.addFiles(Object.values(scene.files) as Parameters<ImperativeApi['addFiles']>[0])
      // Commit synchronously: callers serialize right after and adopt that as the on-disk scene.
      flushSync(() => imp?.updateScene({
        ...(scene.elements ? { elements: restoreElements(scene.elements as Parameters<typeof restoreElements>[0], null, { repairBindings: true }) } : {}),
        appState: scene.appState,
        captureUpdate: capture ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER
      } as Parameters<ImperativeApi['updateScene']>[0]))
      measureTextSoon()
    },
    getView() {
      const state = imp?.getAppState()
      return { selectedIds: Object.keys(state?.selectedElementIds ?? {}).filter((id) => state?.selectedElementIds[id]), scrollX: state?.scrollX ?? 0, scrollY: state?.scrollY ?? 0, zoom: state?.zoom.value ?? 1, readOnly: state?.viewModeEnabled ?? false }
    },
    restoreView,
    fitToContent,
    keepContentInView,
    details() {
      const now = serialization.current()
      if (now && (!stats || now.version !== statsVersion)) { stats = drawingStats(now.scene.elements); statsVersion = now.version }
      return { stats: stats ?? drawingStats([]), tool: (imp?.getAppState() as { activeTool?: { type?: string } } | undefined)?.activeTool?.type ?? 'selection' }
    },
    busy() {
      const state = imp?.getAppState()
      return !!state && !!(state.editingTextElement || state.newElement || state.multiElement || state.selectionElement || state.isResizing || state.isRotating || state.cursorButton === 'down')
    },
    revealElements(ids) {
      if (disposed || !imp) return false
      const wanted = new Set(ids), elements = imp.getSceneElements().filter((element) => wanted.has(element.id))
      if (!elements.length) return false
      flushSync(() => imp?.updateScene({ appState: { selectedElementIds: Object.fromEntries(elements.map((element) => [element.id, true])) }, captureUpdate: CaptureUpdateAction.NEVER } as Parameters<ImperativeApi['updateScene']>[0]))
      if (!imp.getAppState().width) return true
      // A jump fills the clear area with its target, magnifying a small one up to 200 %.
      frameElements(elements, 2)
      opts.onChange()
      return true
    },
    controls() {
      const native = bridge(), state = native.state()
      const values = { ...Object.fromEntries(['viewBackgroundColor', 'currentItemStrokeColor', 'currentItemBackgroundColor', 'currentItemFillStyle', 'currentItemStrokeWidth', 'currentItemStrokeStyle', 'currentItemRoughness', 'currentItemOpacity', 'currentItemFontFamily', 'currentItemFontSize', 'currentItemTextAlign', 'currentItemRoundness', 'name', 'theme', 'gridSize', 'gridModeEnabled', 'objectsSnapModeEnabled', 'zenModeEnabled', 'exportBackground', 'exportEmbedScene', 'exportScale', 'exportWithDarkMode', 'showHyperlinkPopup', 'croppingElementId'].map(key => {
        const value = (state as unknown as Record<string, unknown>)[key]
        return [key, typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null]
      })), statsOpen: state.stats.open }
      const result = { activeTool: state.activeTool.type, toolLocked: state.activeTool.locked, penMode: state.penMode, openMenu: state.openMenu, dialog: state.openDialog ? { name: state.openDialog.name, tab: 'tab' in state.openDialog ? state.openDialog.tab : null } : null, sidebar: state.openSidebar ? { name: state.openSidebar.name, tab: state.openSidebar.tab ?? null } : null, history: native.history(), actions: native.actions(), values, receipt: native.receipt(), forms: native.forms() }
      const source = JSON.stringify([serialization.serialize(), state.selectedElementIds, state.scrollX, state.scrollY, state.zoom, state.viewModeEnabled, result])
      if (source !== controlSource) { controlSource = source; controlRevision++ }
      return { ...result, revision: `excalidraw-native:${imp!.id}:${controlRevision}` }
    },
    async nativeAction(name, value, beforePerform, beforeApply, beforeEffect) {
      const native = bridge()
      let effect!: Promise<void>
      flushSync(() => { effect = native.execute(name, value, beforePerform, beforeApply, beforeEffect) })
      try { await effect; flushSync(() => {}) }
      finally { serialization.invalidate(); opts.onChange() }
    },
    async tool(type, beforeEffect = async () => {}) { try { await bridge().tool(type, beforeEffect); flushSync(() => {}) } finally { serialization.invalidate(); opts.onChange() } },
    pen(enabled) { flushSync(() => bridge().pen(enabled)); opts.onChange() },
    toolLock() { flushSync(() => bridge().lock()); opts.onChange() },
    library: () => bridge().library(),
    async updateLibrary(items, merge) { bridge(); await imp!.updateLibrary({ libraryItems: items, merge } as Parameters<ImperativeApi['updateLibrary']>[0]); opts.onChange() },
    sidebar(open) { flushSync(() => bridge().sidebar(open)); opts.onChange() },
    async nativeControl(form, action, value, beforeEffect) { await bridge().control(form, action, value, beforeEffect); flushSync(() => {}); serialization.invalidate(); opts.onChange() },
    async nativeEdit(action, value, beforeEffect) { try { await bridge().edit(action, value, beforeEffect); flushSync(() => {}) } finally { serialization.invalidate(); opts.onChange() } },
    setLanguage(language): void {
      const next = languageCodes[language] ?? 'en'
      if (disposed || next === langCode) return
      langCode = next
      render()
    },
    setTheme(dark): void {
      const theme = dark ? 'dark' : 'light'
      if (disposed || !imp || (imp.getAppState() as { theme?: string }).theme === theme) return
      flushSync(() => imp?.updateScene({ appState: { theme } as never, captureUpdate: CaptureUpdateAction.NEVER }))
    },
    refreshTextDisplay(): void {
      // Fresh element objects drop the painted-text cache; the same versions leave the saved drawing alone.
      if (disposed || !imp) return
      const elements = imp.getSceneElementsIncludingDeleted().map((element) => element.type === 'text' || element.link ? { ...element } : element)
      flushSync(() => imp?.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER } as Parameters<ImperativeApi['updateScene']>[0]))
    },
    openExportDialog(): void { if (!disposed && imp) flushSync(() => imp?.updateScene({ appState: { openDialog: { name: 'imageExport' } } as never, captureUpdate: CaptureUpdateAction.NEVER })) },
    toast,
    async insertImage(file, element, maxSize = 640) {
      if (disposed || !imp) throw new Error('The drawing is not open.')
      const size = await imageSize(host.ownerDocument, file.dataURL)
      const scale = Math.min(1, maxSize / Math.max(size.width, size.height, 1))
      const fileId = `realm-${randomId()}`
      imp.addFiles([{ id: fileId, mimeType: file.mimeType, dataURL: file.dataURL, created: Date.now() }] as unknown as Parameters<ImperativeApi['addFiles']>[0])
      return addCentered({ type: 'image', fileId, status: 'saved', scale: [1, 1], width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)), ...element })
    },
    insertEmbeddable(element) {
      if (disposed || !imp) throw new Error('The drawing is not open.')
      return addCentered({ type: 'embeddable', width: 560, height: 420, ...element })
    },
    insertPictures(pictures, layout) {
      if (disposed || !imp) throw new Error('The drawing is not open.')
      if (!pictures.length) return []
      const fileIds = pictures.map(() => `insert-${randomId()}`)
      imp.addFiles(pictures.map((picture, index) => ({ id: fileIds[index], mimeType: picture.file.mimeType, dataURL: picture.file.dataURL, created: Date.now() })) as unknown as Parameters<ImperativeApi['addFiles']>[0])
      const columns = Math.max(1, Math.min(layout.columns || 1, pictures.length)), gap = Math.max(0, layout.gap), framed = layout.frames?.length === pictures.length
      const cell = { width: Math.max(...pictures.map((picture) => picture.width)), height: Math.max(...pictures.map((picture) => picture.height)) }
      // A frame leaves room around its page: the page's link icon sits in that margin, clear of the next frame's title.
      const rows = Math.ceil(pictures.length / columns), titleSpace = framed ? 24 : 0, pad = framed ? FRAME_PADDING : 0
      const span = { width: cell.width + pad * 2, height: cell.height + pad * 2 }
      const total = { width: columns * span.width + (columns - 1) * gap, height: rows * (span.height + titleSpace) + (rows - 1) * gap }
      const { x: left, y: top } = placeFree(total)
      const group = pictures.length > 1 && !framed ? [randomId()] : []
      const partials: Record<string, unknown>[] = []
      pictures.forEach((picture, index) => {
        const frameX = left + (index % columns) * (span.width + gap), frameY = top + Math.floor(index / columns) * (span.height + titleSpace + gap) + titleSpace
        const x = frameX + pad, y = frameY + pad
        const id = randomId(), frameId = framed ? randomId() : null
        partials.push({ id, type: 'image', fileId: fileIds[index], status: 'saved', scale: [1, 1], x, y, width: picture.width, height: picture.height, angle: 0, groupIds: group, frameId, locked: !!layout.lock, ...picture.element, link: picture.element.link ?? null })
        // A frame follows its children in the scene.
        if (frameId) partials.push({ id: frameId, type: 'frame', name: layout.frames![index], x: frameX, y: frameY, width: picture.width + pad * 2, height: picture.height + pad * 2, angle: 0, locked: !!layout.lock, strokeColor: '#bbb', backgroundColor: 'transparent' })
      })
      const created = restoreElements(partials as unknown as Parameters<typeof restoreElements>[0], null, { repairBindings: true })
      const ids = created.filter((element) => element.type === 'image').map((element) => element.id)
      flushSync(() => imp?.updateScene({ elements: [...imp!.getSceneElementsIncludingDeleted(), ...created], appState: { selectedElementIds: layout.lock ? {} : Object.fromEntries(ids.map((id) => [id, true])) }, captureUpdate: CaptureUpdateAction.IMMEDIATELY } as unknown as Parameters<ImperativeApi['updateScene']>[0]))
      reveal({ x: left, y: top, ...total }, created)
      serialization.invalidate()
      opts.onChange()
      return ids
    },
    replacePicture(id, picture) {
      if (disposed || !imp) throw new Error('The drawing is not open.')
      const elements = imp.getSceneElementsIncludingDeleted()
      const current = elements.find((element) => element.id === id && !element.isDeleted && element.type === 'image') as unknown as Record<string, unknown> | undefined
      if (!current) throw new Error('The picture is no longer in the drawing.')
      const fileId = `insert-${randomId()}`
      imp.addFiles([{ id: fileId, mimeType: picture.file.mimeType, dataURL: picture.file.dataURL, created: Date.now() }] as unknown as Parameters<ImperativeApi['addFiles']>[0])
      // The new picture keeps the old one's zoom: a formula drawn at 120 % stays at 120 %.
      const ratio = Number(current.width) / Math.max(1, Number((current.customData as { naturalWidth?: number } | undefined)?.naturalWidth ?? current.width))
      const width = Math.max(1, Math.round(picture.width * ratio)), height = Math.max(1, Math.round(picture.height * ratio))
      const middle = { x: Number(current.x) + Number(current.width) / 2, y: Number(current.y) + Number(current.height) / 2 }
      const [next] = restoreElements([{ ...current, fileId, status: 'saved', width, height, x: Math.round(middle.x - width / 2), y: Math.round(middle.y - height / 2), version: Number(current.version ?? 1) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now(), ...picture.element, link: picture.element.link === undefined ? current.link : picture.element.link }] as unknown as Parameters<typeof restoreElements>[0], null, { repairBindings: true })
      flushSync(() => imp?.updateScene({ elements: elements.map((element) => element.id === id ? next : element), appState: { selectedElementIds: { [id]: true } }, captureUpdate: CaptureUpdateAction.IMMEDIATELY } as unknown as Parameters<ImperativeApi['updateScene']>[0]))
      serialization.invalidate()
      opts.onChange()
    },
    editElements(edit) {
      if (disposed || !imp) throw new Error('The drawing is not open.')
      const all = imp.getSceneElementsIncludingDeleted()
      const live = all.filter((element) => !element.isDeleted) as unknown as Record<string, unknown>[]
      const result = edit(live, imp.getFiles() as unknown as Record<string, { mimeType: string; dataURL: string }>, placeFree)
      if (!result.elements.length) return []
      if (result.files?.length) imp.addFiles(result.files.map((file) => ({ ...file, created: Date.now() })) as unknown as Parameters<ImperativeApi['addFiles']>[0])
      const written = restoreElements(result.elements.map((element) => ({ ...element, version: Number(element.version ?? 1) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() })) as unknown as Parameters<typeof restoreElements>[0], null, { repairBindings: true })
      const byId = new Map(written.map((element) => [element.id, element]))
      const next = [...all.map((element) => byId.get(element.id) ?? element), ...written.filter((element) => !all.some((existing) => existing.id === element.id))]
      const select = result.select ?? written.map((element) => element.id)
      flushSync(() => imp?.updateScene({ elements: next, appState: { selectedElementIds: Object.fromEntries(select.map((id) => [id, true])) }, captureUpdate: CaptureUpdateAction.IMMEDIATELY } as unknown as Parameters<ImperativeApi['updateScene']>[0]))
      serialization.invalidate()
      opts.onChange()
      return written.map((element) => element.id)
    },
    insertShapes(shapes, size) {
      if (disposed || !imp) throw new Error('The drawing is not open.')
      if (!shapes.length) return []
      const group = shapes.length > 1 ? [randomId()] : []
      const drawn = restoreElements(shapes.map((shape) => {
        const { text, fontSize, fontFamily, points, roundness, ...rest } = shape
        return {
          ...rest, id: randomId(), x: shape.x, y: shape.y, angle: 0, groupIds: group, fillStyle: 'solid', roughness: 0, strokeStyle: 'solid',
          roundness: roundness ?? null,
          ...(points ? { points, lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null } : {}),
          ...(text !== undefined ? { text, originalText: text, fontSize, fontFamily, textAlign: 'left', verticalAlign: 'top', containerId: null, autoResize: true, lineHeight: 1.25 } : {})
        }
      }) as unknown as Parameters<typeof restoreElements>[0], null, { repairBindings: true })
      // Placed by what the shapes really cover (strokes and measured text can reach past the SVG's own size).
      const covered = occupiedBoxes(drawn), minX = Math.min(0, ...covered.map((box) => box.x)), minY = Math.min(0, ...covered.map((box) => box.y))
      const extent = { width: Math.max(size.width, ...covered.map((box) => box.x + box.width)) - minX, height: Math.max(size.height, ...covered.map((box) => box.y + box.height)) - minY }
      const spot = placeFree(extent), left = spot.x - minX, top = spot.y - minY
      const created = drawn.map((element) => ({ ...element, x: element.x + left, y: element.y + top })) as typeof drawn
      flushSync(() => imp?.updateScene({ elements: [...imp!.getSceneElementsIncludingDeleted(), ...created], appState: { selectedElementIds: Object.fromEntries(created.map((element) => [element.id, true])), ...(group.length ? { selectedGroupIds: { [group[0]]: true } } : {}) }, captureUpdate: CaptureUpdateAction.IMMEDIATELY } as unknown as Parameters<ImperativeApi['updateScene']>[0]))
      reveal({ ...spot, ...extent }, created)
      serialization.invalidate()
      opts.onChange()
      return created.map((element) => element.id)
    },
    unmount(): void {
      if (disposed) return
      disposed = true
      offRouting?.()
      offClipboard?.()
      presentation.dispose()
      tools?.dispose()
      offTextLinks()
      offTextDisplay()
      offRealmSave()
      historyObserver.disconnect()
      fontSet?.removeEventListener?.('loadingdone', measureTextSoon)
      measuredText.clear()
      serialization.dispose()
      // Defer: React forbids unmounting a root while it is rendering.
      const r = root
      setTimeout(() => r.unmount(), 0)
      imp = null
    }
  }
}

/**
 * Render a scene to a static, read-only SVG (for the ```excalidraw``` embed) — no
 * React root, so note embeds stay cheap. Returns null on an empty/invalid scene.
 */
export interface PreviewOptions {
  /** Scene padding around the exported elements (Excalidraw's default is 10). */
  padding?: number
  /** Clip the export to this frame. */
  exportingFrameId?: string | null
}

export async function renderPreviewSvg(scene: RawScene, darkMode = false, active = () => true, options: PreviewOptions = {}): Promise<SVGSVGElement | null> {
  ensureAssetPath()
  const elements = scene.elements ?? []
  if (!Array.isArray(elements) || elements.length === 0) return null
  const { exportToSvg } = await loadLib()
  if (!active()) throw new Error('Drawing preview is no longer active')
  const exportingFrame = options.exportingFrameId ? (elements as { id?: unknown }[]).find((element) => element?.id === options.exportingFrameId) ?? null : null
  const svg = await exportToSvg({
    elements,
    appState: { ...(scene.appState ?? {}), exportBackground: false, exportWithDarkMode: darkMode },
    files: scene.files ?? null,
    ...(options.padding !== undefined ? { exportPadding: options.padding } : {}),
    ...(exportingFrame ? { exportingFrame } : {})
  } as Parameters<typeof exportToSvg>[0])
  return svg
}

export async function decodeDrawingSvg(content: string): Promise<RawScene> {
  ensureAssetPath()
  const xml = new DOMParser().parseFromString(content, 'image/svg+xml')
  if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'svg') throw new Error('Invalid drawing SVG')
  const { loadFromBlob, serializeAsJSON } = await loadLib()
  const scene = await loadFromBlob(new Blob([content], { type: 'image/svg+xml' }), null, null)
  return JSON.parse(serializeAsJSON(scene.elements, scene.appState, scene.files ?? {}, 'local')) as RawScene
}

export async function encodeDrawingSvg(scene: RawScene): Promise<string> {
  ensureAssetPath()
  const { exportToSvg } = await loadLib()
  const svg = await exportToSvg({
    elements: scene.elements ?? [],
    appState: { ...scene.appState, exportEmbedScene: true, exportWithDarkMode: false },
    files: scene.files ?? {}
  } as Parameters<typeof exportToSvg>[0])
  const content = svg.outerHTML
  await decodeDrawingSvg(content)
  return content
}

export async function renderExportImage(scene: RawScene, options: ExportOptions, display?: TextDisplay): Promise<Blob> {
  ensureAssetPath()
  const lib = await loadLib() as unknown as ExportLib
  const off = display ? installTextDisplay(window, () => display) : () => {}
  try { return await renderExport(lib, scene, options) } finally { off() }
}

/** A LaTeX formula as an SVG picture (KaTeX, offline); throws with KaTeX's message for a formula it cannot read. */
export async function renderLatexImage(tex: string, preamble: string): Promise<{ svg: string; width: number; height: number }> {
  const { renderLatexSvg } = await import('./inserts/latex')
  return renderLatexSvg(tex, preamble, assetBase, document)
}

/** A Markdown note as an SVG picture; `image` reads an embedded realm image as a data URL. */
export async function renderNoteImage(content: string, style: NoteStyle, image: (path: string) => Promise<string | null>): Promise<{ svg: string; width: number; height: number; clipped: boolean }> {
  const { renderNoteSvg } = await import('./inserts/noteImage')
  return renderNoteSvg(content, style, document, image)
}

/** Page count of a PDF (PDF.js, offline). */
export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const { pdfPageCount } = await import('./inserts/pdfPages')
  return pdfPageCount(bytes, assetBase, document)
}

/** PDF pages as PNG pictures (PDF.js, offline). */
export async function renderPdfPageImages(bytes: Uint8Array, pages: number[], scale: number): Promise<{ page: number; dataURL: string; width: number; height: number }[]> {
  const { renderPdfPages } = await import('./inserts/pdfPages')
  return renderPdfPages(bytes, pages, scale, assetBase, document)
}

/** An SVG file's shapes as drawing elements. */
export async function importSvgShapes(content: string): Promise<{ elements: ImportedElement[]; width: number; height: number; skipped: number }> {
  const { importSvg } = await import('./inserts/svgImport')
  return importSvg(content, document)
}

Object.assign(window, { valleyExcalidrawIsland: { configureAssets, mountEditor, renderPreviewSvg, renderExportImage, decodeDrawingSvg, encodeDrawingSvg, ensureExcalidrawStyles, disposeExcalidrawStyles, renderLatexImage, renderNoteImage, countPdfPages, renderPdfPageImages, importSvgShapes } })
