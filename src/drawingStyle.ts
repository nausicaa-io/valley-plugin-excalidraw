/**
 * Grid and pens: the grid a drawing opens with and its step, set per drawing by a command, and named pens that set the
 * stroke colour, width, style, roughness and opacity of what is drawn next.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { refused } from './commands'
import { uiText } from './localization'
import { drawingSession } from './session'
import { isDrawingPath } from './formats'
import { pickItem } from './embedCommands'
import type { RawScene } from './island'

export type StrokeStyle = 'solid' | 'dashed' | 'dotted'
export interface Pen { name: string; color: string; width: number; style: StrokeStyle; roughness: number; opacity: number }
export interface StyleSettings { gridOnOpen: boolean; gridStep: number; pens: Pen[] }

export const DEFAULT_PENS = 'Fine pen: #1e1e1e, 1, solid, 0, 100\nMarker: #1971c2, 4, solid, 1, 100\nHighlighter: #ffd43b, 16, solid, 0, 40'
export const DEFAULT_GRID_STEP = 5
const STYLES: readonly StrokeStyle[] = ['solid', 'dashed', 'dotted']
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|transparent)$/i

const inRange = (value: string | undefined, min: number, max: number): number | null => {
  const number = Number(value)
  return value?.trim() && Number.isFinite(number) && number >= min && number <= max ? number : null
}

/** Pens from one line each, `Name: colour, width, style, roughness, opacity`; a line that does not read as a pen is skipped. */
export function parsePens(text: string): Pen[] {
  const pens: Pen[] = []
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon < 1) continue
    const name = line.slice(0, colon).trim()
    const [color, width, style = 'solid', roughness = '0', opacity = '100'] = line.slice(colon + 1).split(',').map((part) => part.trim())
    const pen = { name, color, width: inRange(width, 0.5, 40), style: style.toLowerCase(), roughness: inRange(roughness, 0, 2), opacity: inRange(opacity, 0, 100) }
    if (!name || !color || !COLOR.test(color) || pen.width === null || !STYLES.includes(pen.style as StrokeStyle) || pen.roughness === null || pen.opacity === null || pens.some((other) => other.name === name)) continue
    pens.push({ name, color, width: pen.width, style: pen.style as StrokeStyle, roughness: pen.roughness, opacity: pen.opacity })
  }
  return pens
}

/** The grid and pen settings with defaults filled in and invalid values ignored. */
export function styleSettings(api: Pick<ValleyPluginApi, 'settings'> | undefined): StyleSettings {
  let raw: Record<string, unknown> = {}
  try { raw = api?.settings?.get() ?? {} } catch { raw = {} }
  const step = typeof raw.gridStep === 'number' && Number.isInteger(raw.gridStep) && raw.gridStep >= 1 && raw.gridStep <= 100 ? raw.gridStep : DEFAULT_GRID_STEP
  return { gridOnOpen: raw.gridOnOpen === true, gridStep: step, pens: parsePens(typeof raw.pens === 'string' ? raw.pens : DEFAULT_PENS) }
}

/** A drawing that does not say whether it shows the grid, or its step, opens with the settings' grid. */
export function withGridDefaults<T extends RawScene>(scene: T, settings: Pick<StyleSettings, 'gridOnOpen' | 'gridStep'>): T {
  const appState = (scene.appState ?? {}) as Record<string, unknown>
  // Excalidraw's own defaults are the settings' defaults: nothing to add then.
  if ((typeof appState.gridModeEnabled === 'boolean' && typeof appState.gridStep === 'number') || (!settings.gridOnOpen && settings.gridStep === DEFAULT_GRID_STEP)) return scene
  return { ...scene, appState: { ...appState, gridModeEnabled: typeof appState.gridModeEnabled === 'boolean' ? appState.gridModeEnabled : settings.gridOnOpen, gridStep: typeof appState.gridStep === 'number' ? appState.gridStep : settings.gridStep } }
}

/** What the drawing's next strokes look like with this pen. */
export const penAppState = (pen: Pen): Record<string, unknown> => ({
  currentItemStrokeColor: pen.color, currentItemStrokeWidth: pen.width, currentItemStrokeStyle: pen.style, currentItemRoughness: pen.roughness, currentItemOpacity: pen.opacity
})

const fail = (message: string, code = 'INVALID_INPUT'): never => { throw refused(message, code) }

function activeSession(api: ValleyPluginApi) {
  const drawing = api.getState().activePath
  const session = drawing && isDrawingPath(drawing) ? drawingSession(drawing) : undefined
  if (!drawing || !session?.setAppState) return fail(uiText('excalidraw.insert.noDrawing'), 'NOT_FOUND')
  return { drawing, session }
}

const strictObject = (raw: unknown, keys: string[]): Record<string, unknown> => {
  const value = (raw ?? {}) as Record<string, unknown>
  if (typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) fail(`Only ${keys.join(' and ')} ${keys.length > 1 ? 'are' : 'is'} accepted.`)
  return value
}

export function registerStyleCommands(api: ValleyPluginApi): () => void {
  const offs = [
    api.commands.register<{ on?: boolean; step?: number }, { drawing: string; on: boolean; step: number }, 'write'>({
      id: 'grid', label: 'Excalidraw: Show or hide the grid', labelKey: 'excalidraw.command.grid', sideEffect: 'write',
      outputSchema: { type: 'object', properties: { drawing: { type: 'string' }, on: { type: 'boolean' }, step: { type: 'integer' } }, required: ['drawing', 'on', 'step'], additionalProperties: false },
      input: {
        schema: { type: 'object', properties: { on: { type: 'boolean', description: 'Show the grid; toggled when left out.' }, step: { type: 'integer', minimum: 1, maximum: 100, description: 'A bold line every this many grid cells.' } }, additionalProperties: false },
        parse: (raw) => {
          const value = strictObject(raw, ['on', 'step'])
          if (value.on !== undefined && typeof value.on !== 'boolean') fail('on must be true or false.')
          if (value.step !== undefined && !(typeof value.step === 'number' && Number.isInteger(value.step) && value.step >= 1 && value.step <= 100)) fail('step must be a whole number from 1 to 100.')
          return { on: value.on as boolean | undefined, step: value.step as number | undefined }
        }
      },
      revision: () => ({ drawing: api.getState().activePath }),
      preview: (input) => ({ action: 'grid', drawing: api.getState().activePath, ...input }),
      run: async ({ on, step }) => {
        const { drawing, session } = activeSession(api)
        const current = (session.get().scene.appState ?? {}) as { gridModeEnabled?: unknown; gridStep?: unknown }
        const before = { gridModeEnabled: current.gridModeEnabled === true, gridStep: typeof current.gridStep === 'number' ? current.gridStep : styleSettings(api).gridStep }
        const next = { gridModeEnabled: on ?? !before.gridModeEnabled, gridStep: step ?? before.gridStep }
        await session.setAppState!(next, true)
        const apply = (state: typeof next) => async () => { await drawingSession(drawing)?.setAppState?.(state, true) }
        return { value: { drawing, on: next.gridModeEnabled, step: next.gridStep }, revert: { label: 'Grid', run: apply(before), reapply: apply(next) } }
      }
    }),
    api.commands.register<{ name?: string }, { drawing: string; pen: string }, 'write'>({
      id: 'pen', label: 'Excalidraw: Draw with a pen', labelKey: 'excalidraw.command.pen', sideEffect: 'write',
      outputSchema: { type: 'object', properties: { drawing: { type: 'string' }, pen: { type: 'string' } }, required: ['drawing', 'pen'], additionalProperties: false },
      input: {
        schema: { type: 'object', properties: { name: { type: 'string', minLength: 1, description: 'A pen from the Pens setting; picked from a list when left out.' } }, additionalProperties: false },
        parse: (raw) => {
          const value = strictObject(raw, ['name'])
          if (value.name !== undefined && (typeof value.name !== 'string' || !value.name.trim())) fail('name must be a pen name.')
          return { name: (value.name as string | undefined)?.trim() }
        }
      },
      revision: () => ({ drawing: api.getState().activePath }),
      preview: (input) => ({ action: 'pen', drawing: api.getState().activePath, ...input }),
      // Only the style of the next strokes changes; nothing in the drawing.
      run: async ({ name }) => {
        const { drawing, session } = activeSession(api)
        const pens = styleSettings(api).pens
        if (!pens.length) fail(uiText('excalidraw.pen.none'), 'NOT_FOUND')
        const chosen = name ?? await pickItem(api, pens.map((pen) => ({ key: pen.name, name: pen.name, detail: `${pen.color} · ${pen.width} · ${pen.opacity} %` })), { placeholder: uiText('excalidraw.pen.placeholder'), empty: uiText('excalidraw.pen.none') })
        if (!chosen) fail(uiText('excalidraw.pen.cancelled'), 'CANCELLED')
        const pen = pens.find((candidate) => candidate.name.toLowerCase() === chosen!.toLowerCase())
        if (!pen) fail(uiText('excalidraw.pen.unknown', { name: chosen!, pens: pens.map((candidate) => candidate.name).join(', ') }), 'NOT_FOUND')
        await session.setAppState!(penAppState(pen!), false)
        await session.tool?.('freedraw')
        return { value: { drawing, pen: pen!.name }, revert: null }
      }
    })
  ]
  return () => { for (const off of offs.reverse()) off() }
}
