import type { ValleyPluginApi } from '@valley/plugin-sdk'

export type DrawingFormat = '.excalidraw' | '.excalidraw.md'

export interface DrawingSettings {
  /** Format of new drawings. */
  newDrawingFormat: DrawingFormat
  /** Realm folder for new drawings; empty = next to the active file. */
  drawingFolder: string
  /** Realm path of a drawing whose scene seeds every new drawing; empty = a blank drawing. */
  drawingTemplate: string
  /** Store Markdown drawings' scene as compressed JSON (smaller) instead of readable JSON. */
  compressMarkdown: boolean
}

export const DEFAULT_DRAWING_SETTINGS: DrawingSettings = {
  newDrawingFormat: '.excalidraw.md',
  drawingFolder: '',
  drawingTemplate: '',
  compressMarkdown: true
}

const trimmedPath = (value: unknown): string => typeof value === 'string' ? value.trim().replace(/^\/+|\/+$/g, '') : ''

/** This plugin's settings with defaults filled in and invalid values ignored. */
export function drawingSettings(api: Pick<ValleyPluginApi, 'settings'> | undefined): DrawingSettings {
  let raw: Record<string, unknown> = {}
  try { raw = api?.settings?.get() ?? {} } catch { raw = {} }
  return {
    newDrawingFormat: raw.newDrawingFormat === '.excalidraw.md' || raw.newDrawingFormat === '.excalidraw' ? raw.newDrawingFormat : DEFAULT_DRAWING_SETTINGS.newDrawingFormat,
    drawingFolder: trimmedPath(raw.drawingFolder),
    drawingTemplate: trimmedPath(raw.drawingTemplate),
    compressMarkdown: typeof raw.compressMarkdown === 'boolean' ? raw.compressMarkdown : DEFAULT_DRAWING_SETTINGS.compressMarkdown
  }
}
