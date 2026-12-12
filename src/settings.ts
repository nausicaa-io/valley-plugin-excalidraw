import type { ValleyPluginApi } from '@valley/plugin-sdk'

export type DrawingFormat = '.excalidraw' | '.excalidraw.md'
/** How drawings are shown: in the app's theme, or always light or dark. Saved drawings are the same either way. */
export type DrawingTheme = 'app' | 'light' | 'dark'

export interface DrawingSettings {
  /** Format of new drawings. */
  newDrawingFormat: DrawingFormat
  /** Realm folder for new drawings; empty = next to the active file. */
  drawingFolder: string
  /** Realm path of a drawing whose scene seeds every new drawing; empty = a blank drawing. */
  drawingTemplate: string
  /** Store Markdown drawings' scene as compressed JSON (smaller) instead of readable JSON. */
  compressMarkdown: boolean
  /** Start of a new drawing's name. */
  namePrefix: string
  /** Date and time after the prefix (`YYYY-MM-DD HH.mm.ss` tokens); empty = none. */
  nameDate: string
  /** Theme of the editor, embeds and previews. */
  theme: DrawingTheme
}

export const DEFAULT_DRAWING_SETTINGS: DrawingSettings = {
  newDrawingFormat: '.excalidraw.md',
  drawingFolder: '',
  drawingTemplate: '',
  compressMarkdown: true,
  namePrefix: 'Drawing ',
  nameDate: 'YYYY-MM-DD HH.mm.ss',
  theme: 'app'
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
    compressMarkdown: typeof raw.compressMarkdown === 'boolean' ? raw.compressMarkdown : DEFAULT_DRAWING_SETTINGS.compressMarkdown,
    namePrefix: typeof raw.namePrefix === 'string' ? raw.namePrefix : DEFAULT_DRAWING_SETTINGS.namePrefix,
    nameDate: typeof raw.nameDate === 'string' ? raw.nameDate.trim() : DEFAULT_DRAWING_SETTINGS.nameDate,
    theme: raw.theme === 'app' || raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : DEFAULT_DRAWING_SETTINGS.theme
  }
}

const pad = (value: number, size = 2): string => String(value).padStart(size, '0')

/** `date` in a moment-style format: YYYY, YY, MM, M, DD, D, HH, H, hh, h, mm, ss, A, a; `[text]` stays as written. */
export function formatDate(format: string, date: Date): string {
  const hours12 = date.getHours() % 12 || 12
  const tokens: Record<string, string> = {
    YYYY: String(date.getFullYear()), YY: pad(date.getFullYear() % 100), MM: pad(date.getMonth() + 1), M: String(date.getMonth() + 1),
    DD: pad(date.getDate()), D: String(date.getDate()), HH: pad(date.getHours()), H: String(date.getHours()), hh: pad(hours12), h: String(hours12),
    mm: pad(date.getMinutes()), ss: pad(date.getSeconds()), A: date.getHours() < 12 ? 'AM' : 'PM', a: date.getHours() < 12 ? 'am' : 'pm'
  }
  return format.replace(/\[([^\]]*)\]|YYYY|YY|MM|M|DD|D|HH|H|hh|h|mm|ss|A|a/g, (token, literal?: string) => literal ?? tokens[token])
}

/** A new drawing's name without extension: prefix and date, made safe as a file name; `Drawing` when both are empty. */
export function newDrawingName(settings: Pick<DrawingSettings, 'namePrefix' | 'nameDate'>, date = new Date()): string {
  const name = `${settings.namePrefix}${settings.nameDate ? formatDate(settings.nameDate, date) : ''}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[\s.]+|[\s.]+$/g, '')
  return name || 'Drawing'
}
