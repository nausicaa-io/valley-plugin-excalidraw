/**
 * Export commands: PNG or SVG of a drawing written into the realm next to it (palette, CLI), and the
 * stock image export dialog of the open drawing, whose buttons also write into the realm.
 */
import type { PluginCommand, ValleyPluginApi } from '@valley/plugin-sdk'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import { readDrawing, refused } from './commands'
import { exportDrawing, exportSettings, type ExportFormat, type ExportOptions } from './exportImage'
import { isDrawingPath } from './formats'
import { renderExportImage } from './island'
import { uiText } from './localization'
import { drawingSession } from './session'

type ExportInput = { path?: string; scale?: number; padding?: number; background?: boolean; dark?: boolean; embedScene?: boolean }

const exportInputSchema = {
  type: 'object',
  properties: {
    path: { type: 'string', description: 'Realm path of the drawing; the active drawing when left out.' },
    scale: { type: 'integer', minimum: 1, maximum: 4, description: 'PNG pixel scale.' },
    padding: { type: 'integer', minimum: 0, maximum: 500, description: 'Space around the drawing, in scene pixels.' },
    background: { type: 'boolean' },
    dark: { type: 'boolean', description: 'Export in the dark theme.' },
    embedScene: { type: 'boolean', description: 'Store the scene inside the image.' }
  },
  additionalProperties: false
}

export function parseExportInput(raw: unknown): ExportInput {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw refused('Expected export options.', 'INVALID_INPUT')
  const input = raw as Record<string, unknown>
  const known = new Set(Object.keys(exportInputSchema.properties))
  const extra = Object.keys(input).find((key) => !known.has(key))
  if (extra) throw refused(`Unknown export option: ${extra}`, 'INVALID_INPUT')
  if (input.path !== undefined && (typeof input.path !== 'string' || !isDrawingPath(input.path) || normalizeRelPathOpt(input.path) !== input.path)) throw refused('Expected a realm-relative drawing path.', 'INVALID_INPUT')
  for (const [key, min, max] of [['scale', 1, 4], ['padding', 0, 500]] as const) {
    const value = input[key]
    if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)) throw refused(`Expected ${key} between ${min} and ${max}.`, 'INVALID_INPUT')
  }
  for (const key of ['background', 'dark', 'embedScene'] as const) if (input[key] !== undefined && typeof input[key] !== 'boolean') throw refused(`Expected ${key} to be true or false.`, 'INVALID_INPUT')
  return input as ExportInput
}

function targetDrawing(api: ValleyPluginApi, path: string | undefined): string {
  const target = path ?? api.getState().activePath ?? ''
  if (!target || !isDrawingPath(target)) throw refused(uiText('excalidraw.export.noDrawing'), 'NOT_FOUND')
  return target
}

/** Export `path` (or the active drawing) as `format` with the export settings, overridden by `input`. */
export async function exportImageCommand(api: ValleyPluginApi, format: ExportFormat, input: ExportInput): Promise<{ path: string }> {
  const drawing = targetDrawing(api, input.path)
  const { scene } = await readDrawing(api, drawing)
  const settings = exportSettings(api)
  const options: ExportOptions = {
    format,
    scale: input.scale ?? settings.scale,
    padding: input.padding ?? settings.padding,
    background: input.background ?? settings.background,
    dark: input.dark ?? settings.dark,
    embedScene: input.embedScene ?? settings.embedScene
  }
  return { path: await exportDrawing(api, (value, current) => renderExportImage(value, current, document, api), scene, drawing, options) }
}

export function registerExportCommands(api: ValleyPluginApi): () => void {
  const register = <I, O, E extends 'read' | 'write' | 'execute'>(command: PluginCommand<I, O, E> & { outputSchema: Record<string, unknown> }) => api.commands.register(command)
  const output = { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }
  const offs = [
    ...(['png', 'svg'] as const).map((format) => register<ExportInput, { path: string }, 'write'>({
      id: `export-${format}`,
      label: `Excalidraw: Export as ${format.toUpperCase()}`, labelKey: `excalidraw.command.export.${format}`,
      sideEffect: 'write', outputSchema: output,
      input: { schema: exportInputSchema, parse: parseExportInput },
      revision: ({ path }) => ({ path: path ?? api.getState().activePath }),
      preview: ({ path }) => ({ action: `export-${format}`, drawing: path ?? api.getState().activePath }),
      run: async (input) => ({ value: await exportImageCommand(api, format, input), revert: null })
    })),
    register<void, { path: string }, 'execute'>({
      id: 'export-dialog',
      label: 'Excalidraw: Export image…', labelKey: 'excalidraw.command.export.dialog',
      sideEffect: 'execute', outputSchema: output,
      run: async () => {
        const path = targetDrawing(api, undefined)
        const session = drawingSession(path)
        if (!session?.exportDialog) throw refused(uiText('excalidraw.export.noDrawing'), 'NOT_FOUND')
        session.exportDialog()
        return { path }
      }
    })
  ]
  return () => { for (const off of offs.reverse()) off() }
}
