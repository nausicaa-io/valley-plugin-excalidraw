/**
 * Image exports written into the realm: PNG or SVG next to the drawing, named after it, with the export settings
 * (scale, padding, background, dark theme, embedded scene) as defaults; auto-export keeps them current on every save.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import type { RawScene } from './sceneSerialization'

export type ExportFormat = 'png' | 'svg'
export type AutoExport = 'off' | ExportFormat | 'both'

export interface ExportOptions {
  format: ExportFormat
  /** PNG pixel scale (1–4); SVGs are always at scale 1. */
  scale: number
  /** Space around the drawing, in scene pixels. */
  padding: number
  background: boolean
  dark: boolean
  /** Store the scene inside the image so it opens again as a drawing. */
  embedScene: boolean
}

export interface ExportSettings extends Omit<ExportOptions, 'format'> {
  autoExport: AutoExport
  /** Auto-export a light and a dark copy (`.light` / `.dark` before the extension) instead of one. */
  autoExportBothThemes: boolean
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = { scale: 1, padding: 10, background: true, dark: false, embedScene: false, autoExport: 'off', autoExportBothThemes: false }

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

export function exportSettings(api: Pick<ValleyPluginApi, 'settings'> | undefined): ExportSettings {
  let raw: Record<string, unknown> = {}
  try { raw = api?.settings?.get() ?? {} } catch { raw = {} }
  const flag = (key: string, fallback: boolean) => typeof raw[key] === 'boolean' ? raw[key] as boolean : fallback
  const scale = typeof raw.exportScale === 'string' ? Number(raw.exportScale) : raw.exportScale
  return {
    scale: Math.round(clampNumber(scale, 1, 4, DEFAULT_EXPORT_SETTINGS.scale)),
    padding: Math.round(clampNumber(raw.exportPadding, 0, 500, DEFAULT_EXPORT_SETTINGS.padding)),
    background: flag('exportBackground', DEFAULT_EXPORT_SETTINGS.background),
    dark: flag('exportDark', DEFAULT_EXPORT_SETTINGS.dark),
    embedScene: flag('exportEmbedScene', DEFAULT_EXPORT_SETTINGS.embedScene),
    autoExport: ['off', 'png', 'svg', 'both'].includes(raw.autoExport as string) ? raw.autoExport as AutoExport : DEFAULT_EXPORT_SETTINGS.autoExport,
    autoExportBothThemes: flag('autoExportBothThemes', DEFAULT_EXPORT_SETTINGS.autoExportBothThemes)
  }
}

const DRAWING_EXTENSIONS = ['.excalidraw.md', '.excalidraw.json', '.excalidraw.svg', '.excalidraw']

/** The drawing's path without its drawing extension: `Boards/Plan.excalidraw.md` → `Boards/Plan`. */
export function drawingBase(path: string): string {
  const lower = path.toLowerCase()
  const extension = DRAWING_EXTENSIONS.find((candidate) => lower.endsWith(candidate))
  return extension ? path.slice(0, path.length - extension.length) : path.replace(/\.[^./]+$/, '')
}

/** The drawing's name as an export shows it: its file name without folder or drawing extension. */
export const drawingName = (path: string): string => drawingBase(path).split('/').pop() || 'Drawing'

/** Where an export of `drawingPath` goes: next to it, `<name>[.light|.dark].<format>`. */
export function exportPath(drawingPath: string, format: ExportFormat, theme?: 'light' | 'dark'): string {
  return `${drawingBase(drawingPath)}${theme ? `.${theme}` : ''}.${format}`
}

export type ExportLib = { exportToBlob(options: Record<string, unknown>): Promise<Blob>; exportToSvg(options: Record<string, unknown>): Promise<SVGSVGElement> }

/** Render `scene` as a PNG or SVG file. Empty drawings render an empty image of the padding's size. */
export async function renderExport(lib: ExportLib, scene: RawScene, options: ExportOptions): Promise<Blob> {
  const appState = { ...(scene.appState ?? {}), exportBackground: options.background, exportWithDarkMode: options.dark, exportEmbedScene: options.embedScene, exportScale: options.format === 'png' ? options.scale : 1 }
  const base = { elements: scene.elements ?? [], appState, files: scene.files ?? null, exportPadding: options.padding }
  if (options.format === 'png') {
    const scale = options.scale
    return lib.exportToBlob({ ...base, mimeType: 'image/png', quality: 1, getDimensions: (width: number, height: number) => ({ width: width * scale, height: height * scale, scale }) })
  }
  const svg = await lib.exportToSvg(base)
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
}

const blobBytes = (blob: Blob): Promise<ArrayBuffer> => typeof blob.arrayBuffer === 'function' ? blob.arrayBuffer() : new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as ArrayBuffer)
  reader.onerror = () => reject(reader.error)
  reader.readAsArrayBuffer(blob)
})

export async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blobBytes(blob))
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return btoa(binary)
}

/** Write a file's bytes into the realm (created or replaced). */
export async function writeRealmBlob(api: Pick<ValleyPluginApi, 'backend'>, path: string, blob: Blob): Promise<void> {
  const normalized = normalizeRelPathOpt(path)
  if (!normalized) throw new Error(`Invalid export path: ${path}`)
  await api.backend.call('realm.writeBase64', { path: normalized, base64: await blobBase64(blob) })
}

export type RenderExport = (scene: RawScene, options: ExportOptions) => Promise<Blob>

/** Render and write one export of `drawingPath`; returns the written path. */
export async function exportDrawing(api: Pick<ValleyPluginApi, 'backend'>, render: RenderExport, scene: RawScene, drawingPath: string, options: ExportOptions, theme?: 'light' | 'dark'): Promise<string> {
  const path = exportPath(drawingPath, options.format, theme)
  await writeRealmBlob(api, path, await render(scene, options))
  return path
}

/** The exports auto-export writes for a save of `drawingPath`, in the order written. */
export function autoExportPlan(settings: ExportSettings): { format: ExportFormat; theme?: 'light' | 'dark' }[] {
  if (settings.autoExport === 'off') return []
  const formats: ExportFormat[] = settings.autoExport === 'both' ? ['svg', 'png'] : [settings.autoExport]
  return formats.flatMap((format) => settings.autoExportBothThemes ? [{ format, theme: 'light' as const }, { format, theme: 'dark' as const }] : [{ format }])
}

/** Write every auto-export of a saved drawing; returns the written paths. */
export async function autoExportDrawing(api: Pick<ValleyPluginApi, 'backend'>, render: RenderExport, scene: RawScene, drawingPath: string, settings: ExportSettings): Promise<string[]> {
  const written: string[] = []
  for (const { format, theme } of autoExportPlan(settings)) {
    written.push(await exportDrawing(api, render, scene, drawingPath, { format, scale: settings.scale, padding: settings.padding, background: settings.background, dark: theme ? theme === 'dark' : settings.dark, embedScene: settings.embedScene }, theme))
  }
  return written
}

/** A free realm path for a copy: `Name.png`, `Name 2.png`, … (never `avoid`). */
export async function freeExportPath(exists: (path: string) => Promise<boolean>, path: string, avoid?: string): Promise<string> {
  const dot = path.lastIndexOf('.'), slash = path.lastIndexOf('/')
  const stem = dot > slash ? path.slice(0, dot) : path, extension = dot > slash ? path.slice(dot) : ''
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? path : `${stem} ${n}${extension}`
    if (candidate !== avoid && !await exists(candidate)) return candidate
  }
  throw new Error(`No free name for ${path}`)
}
