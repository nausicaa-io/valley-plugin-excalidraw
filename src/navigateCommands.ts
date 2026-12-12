/**
 * Moving around the open drawing: search its text and jump to a match, go to a frame, present its frames as slides,
 * and full screen. From the palette with a picker, or from the CLI with the query, frame or slide as input.
 */
import type { PluginCommand, ValleyPluginApi } from '@valley/plugin-sdk'
import { refused } from './commands'
import { isDrawingPath } from './formats'
import { drawingSession, type DrawingSession } from './session'
import { drawingTextRecords, hitElementId } from './drawingSearch'
import { frameTitle, presentationFrames } from './presentation'
import { pickItem } from './embedCommands'
import { uiText } from './localization'

/** The drawing the active tab shows, with its open editor; a refusal otherwise. */
function openDrawing(api: ValleyPluginApi): { path: string; session: DrawingSession } {
  const path = api.getState().activePath
  const session = path && isDrawingPath(path) ? drawingSession(path) : undefined
  if (!path || !session) throw refused(uiText('excalidraw.navigate.noDrawing'), 'NOT_FOUND')
  return { path, session }
}

const firstLine = (text: string): string => { const line = text.split('\n').find((part) => part.trim()) ?? text; return line.trim().slice(0, 160) }

/** Text, frame and link matches of `query` in the scene (every word, any case), in scene order. */
export function findInDrawing(path: string, elements: readonly unknown[], query: string): { elementId: string; text: string; kind: string; frame: string | null }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const seen = new Set<string>()
  return drawingTextRecords(path, elements).filter((record) => {
    const text = record.text.toLowerCase()
    if (!words.every((word) => text.includes(word))) return false
    const id = hitElementId(record)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  }).map((record) => ({ elementId: hitElementId(record), text: record.text, kind: record.kind, frame: record.frame }))
}

const reveal = (session: DrawingSession, ids: string[]): void => {
  if (!session.reveal?.(ids)) throw refused(uiText('excalidraw.navigate.gone'), 'NOT_FOUND')
}

const strict = (properties: Record<string, unknown>) => ({ type: 'object', properties, additionalProperties: false })
const parseOnly = <T>(keys: Record<string, (value: unknown) => boolean>) => (raw: unknown): T => {
  const input = (raw ?? {}) as Record<string, unknown>
  if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !(key in keys))) throw refused(`Expected { ${Object.keys(keys).join(', ')} }.`, 'INVALID_INPUT')
  for (const [key, valid] of Object.entries(keys)) if (input[key] !== undefined && !valid(input[key])) throw refused(`Invalid ${key}.`, 'INVALID_INPUT')
  return input as unknown as T
}
const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 1000
const slideState = { type: 'object', properties: { path: { type: 'string' }, slide: { type: 'integer' }, count: { type: 'integer' }, frame: { type: 'string' } }, required: ['path', 'slide', 'count'], additionalProperties: false }

export function registerNavigateCommands(api: ValleyPluginApi): () => void {
  const register = <I, O, E extends 'read' | 'write' | 'execute'>(command: PluginCommand<I, O, E> & { outputSchema: Record<string, unknown> }) => api.commands.register(command)
  const presentation = (session: DrawingSession) => {
    if (!session.presentation) throw refused(uiText('excalidraw.navigate.noDrawing'), 'NOT_FOUND')
    return session.presentation
  }
  const slide = (path: string, state: { index: number; count: number; frame?: string } | null) => {
    if (!state) throw refused(uiText('excalidraw.present.noFrames'), 'NOT_FOUND')
    return { path, slide: state.index + 1, count: state.count, ...(state.frame ? { frame: state.frame } : {}) }
  }
  const offs = [
    register<{ query?: string }, { path: string; query: string; matches: number; elementIds: string[] }, 'execute'>({
      id: 'find', label: 'Excalidraw: Search in drawing…', labelKey: 'excalidraw.command.find', sideEffect: 'execute',
      input: { schema: strict({ query: { type: 'string', minLength: 1, maxLength: 1000, description: 'Text to find; every word must occur. A picker opens when left out.' } }), parse: parseOnly<{ query?: string }>({ query: text }) },
      outputSchema: { type: 'object', properties: { path: { type: 'string' }, query: { type: 'string' }, matches: { type: 'integer' }, elementIds: { type: 'array', items: { type: 'string' } } }, required: ['path', 'query', 'matches', 'elementIds'], additionalProperties: false },
      run: async ({ query }) => {
        const { path, session } = openDrawing(api)
        const elements = session.get().scene.elements ?? []
        if (query === undefined) {
          const records = drawingTextRecords(path, elements)
          const picked = await pickItem(api, records.map((record) => ({ key: `${record.position}`, name: firstLine(record.text), detail: record.kind === 'frame' ? uiText('excalidraw.navigate.kind.frame') : record.kind === 'link' ? uiText('excalidraw.navigate.kind.link') : record.frame ?? '' })), { placeholder: uiText('excalidraw.navigate.findPlaceholder'), empty: uiText('excalidraw.navigate.findEmpty'), title: uiText('excalidraw.command.find') })
          if (picked === null) throw refused(uiText('excalidraw.navigate.cancelled'), 'CANCELLED')
          const record = records[Number(picked)]
          const id = hitElementId(record)
          reveal(session, [id])
          return { path, query: record.text, matches: 1, elementIds: [id] }
        }
        const matches = findInDrawing(path, elements, query)
        if (!matches.length) throw refused(uiText('excalidraw.navigate.noMatch', { query }), 'NOT_FOUND')
        const ids = matches.map((match) => match.elementId)
        reveal(session, ids)
        return { path, query, matches: ids.length, elementIds: ids }
      }
    }),
    register<{ frame?: string }, { path: string; frame: string; name: string }, 'execute'>({
      id: 'go-to-frame', label: 'Excalidraw: Go to frame…', labelKey: 'excalidraw.command.goToFrame', sideEffect: 'execute',
      input: { schema: strict({ frame: { type: 'string', minLength: 1, maxLength: 1000, description: 'Frame id or name; a picker opens when left out.' } }), parse: parseOnly<{ frame?: string }>({ frame: text }) },
      outputSchema: { type: 'object', properties: { path: { type: 'string' }, frame: { type: 'string' }, name: { type: 'string' } }, required: ['path', 'frame', 'name'], additionalProperties: false },
      run: async ({ frame }) => {
        const { path, session } = openDrawing(api)
        const frames = presentationFrames(session.get().scene.elements ?? [])
        if (!frames.length) throw refused(uiText('excalidraw.present.noFrames'), 'NOT_FOUND')
        const titled = frames.map((element, index) => ({ element, name: frameTitle(element, index, (n) => uiText('excalidraw.navigate.frame', { n })) }))
        let chosen = frame === undefined ? undefined : titled.find((entry) => entry.element.id === frame) ?? titled.find((entry) => entry.name.toLowerCase() === frame.trim().toLowerCase())
        if (frame !== undefined && !chosen) throw refused(uiText('excalidraw.navigate.noFrame', { frame }), 'NOT_FOUND')
        if (!chosen) {
          const picked = await pickItem(api, titled.map((entry, index) => ({ key: entry.element.id, name: entry.name, detail: `${index + 1} / ${titled.length}` })), { placeholder: uiText('excalidraw.navigate.framePlaceholder'), empty: uiText('excalidraw.present.noFrames'), title: uiText('excalidraw.command.goToFrame') })
          if (picked === null) throw refused(uiText('excalidraw.navigate.cancelled'), 'CANCELLED')
          chosen = titled.find((entry) => entry.element.id === picked)!
        }
        reveal(session, [chosen.element.id])
        return { path, frame: chosen.element.id, name: chosen.name }
      }
    }),
    register<{ slide?: number }, ReturnType<typeof slide>, 'execute'>({
      id: 'present', label: 'Excalidraw: Present frames', labelKey: 'excalidraw.command.present', sideEffect: 'execute',
      input: { schema: strict({ slide: { type: 'integer', minimum: 1, description: 'Slide (frame) to show, from 1; default the first, or the next while presenting.' } }), parse: parseOnly<{ slide?: number }>({ slide: (value) => Number.isInteger(value) && Number(value) >= 1 }) },
      outputSchema: slideState,
      run: ({ slide: at }) => {
        const { path, session } = openDrawing(api)
        const show = presentation(session)
        return slide(path, show.show(at === undefined ? 0 : at - 1) ? show.state() : null)
      }
    }),
    ...(['next', 'previous'] as const).map((step) => register<void, ReturnType<typeof slide>, 'execute'>({
      id: `present-${step}`, label: `Excalidraw: ${step === 'next' ? 'Next' : 'Previous'} slide`, labelKey: `excalidraw.command.present.${step}`, sideEffect: 'execute', outputSchema: slideState,
      run: () => {
        const { path, session } = openDrawing(api)
        const show = presentation(session), now = show.state()
        if (!now) throw refused(uiText('excalidraw.navigate.notPresenting'), 'NOT_FOUND')
        show.show(now.index + (step === 'next' ? 1 : -1))
        return slide(path, show.state())
      }
    })),
    register<void, { path: string; presenting: boolean }, 'execute'>({
      id: 'present-stop', label: 'Excalidraw: Stop presenting', labelKey: 'excalidraw.command.present.stop', sideEffect: 'execute',
      outputSchema: { type: 'object', properties: { path: { type: 'string' }, presenting: { type: 'boolean' } }, required: ['path', 'presenting'], additionalProperties: false },
      run: () => {
        const { path, session } = openDrawing(api)
        presentation(session).stop()
        return { path, presenting: false }
      }
    }),
    register<void, { path: string; fullscreen: boolean }, 'execute'>({
      id: 'fullscreen', label: 'Excalidraw: Toggle full screen', labelKey: 'excalidraw.command.fullscreen', sideEffect: 'execute',
      outputSchema: { type: 'object', properties: { path: { type: 'string' }, fullscreen: { type: 'boolean' } }, required: ['path', 'fullscreen'], additionalProperties: false },
      run: async () => {
        const { path, session } = openDrawing(api)
        const show = presentation(session)
        if (!await show.toggleFullscreen()) throw refused(uiText('excalidraw.present.fullscreenRefused'), 'REFUSED')
        return { path, fullscreen: show.fullscreen() }
      }
    })
  ]
  return () => { for (const off of offs.reverse()) off() }
}
