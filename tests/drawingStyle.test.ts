import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/island', () => ({ decodeDrawingSvg: vi.fn(), encodeDrawingSvg: vi.fn(), renderExportImage: vi.fn() }))
import { createMockValleyApi } from '@valley/plugin-testkit'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { DEFAULT_PENS, parsePens, penAppState, registerStyleCommands, styleSettings, withGridDefaults } from '../src/drawingStyle'
import { initRuntime } from '../src/runtime'
import { registerDrawingSession } from '../src/session'

describe('pens', () => {
  it('reads one pen per line and skips lines that are not pens', () => {
    expect(parsePens(DEFAULT_PENS).map((pen) => pen.name)).toEqual(['Fine pen', 'Marker', 'Highlighter'])
    expect(parsePens('Red: #e03131, 2\nDash: blue, 3, Dashed, 1, 80\nbad line\nWide: #000, 99\nOdd: #000, 2, wavy\nRed: #000, 1\nNo colour: url(x), 2')).toEqual([
      { name: 'Red', color: '#e03131', width: 2, style: 'solid', roughness: 0, opacity: 100 },
      { name: 'Dash', color: 'blue', width: 3, style: 'dashed', roughness: 1, opacity: 80 }
    ])
    expect(penAppState(parsePens('H: #ffd43b, 16, solid, 0, 40')[0])).toEqual({ currentItemStrokeColor: '#ffd43b', currentItemStrokeWidth: 16, currentItemStrokeStyle: 'solid', currentItemRoughness: 0, currentItemOpacity: 40 })
  })

  it('fills grid and pen defaults and ignores invalid values', () => {
    expect(styleSettings(undefined)).toMatchObject({ gridOnOpen: false, gridStep: 5 })
    expect(styleSettings(undefined).pens).toHaveLength(3)
    const settings = (raw: Record<string, unknown>) => styleSettings({ settings: { get: () => raw } } as never)
    expect(settings({ gridOnOpen: true, gridStep: 10, pens: 'One: #111, 1' })).toEqual({ gridOnOpen: true, gridStep: 10, pens: [expect.objectContaining({ name: 'One' })] })
    expect(settings({ gridOnOpen: 'yes', gridStep: 0.5, pens: '' })).toEqual({ gridOnOpen: false, gridStep: 5, pens: [] })
  })
})

describe('grid', () => {
  it('opens a drawing with the settings\' grid only where the drawing has not chosen', () => {
    const settings = { gridOnOpen: true, gridStep: 8 }
    expect(withGridDefaults({ elements: [], appState: {} }, settings).appState).toEqual({ gridModeEnabled: true, gridStep: 8 })
    expect(withGridDefaults({ elements: [], appState: { gridModeEnabled: false } }, settings).appState).toEqual({ gridModeEnabled: false, gridStep: 8 })
    const chosen = { elements: [], appState: { gridModeEnabled: false, gridStep: 3 } }
    expect(withGridDefaults(chosen, settings)).toBe(chosen)
    const blank = { elements: [], appState: {} }
    expect(withGridDefaults(blank, { gridOnOpen: false, gridStep: 5 })).toBe(blank)
  })
})

describe('grid and pen commands', () => {
  function setup(appState: Record<string, unknown>, settings: Record<string, unknown> = {}) {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, settings, activePath: 'Board.excalidraw' })
    const api = mock.api as ValleyPluginApi
    initRuntime(api)
    const calls: [Record<string, unknown>, boolean][] = []
    const tool = vi.fn(async () => {})
    const session = { get: () => ({ revision: '', scene: { elements: [], appState }, view: { selectedIds: [] }, error: '' }), commit: vi.fn(), restore: vi.fn(), tool, setAppState: vi.fn(async (patch: Record<string, unknown>, save: boolean) => { calls.push([patch, save]); Object.assign(appState, patch) }) }
    const off = registerDrawingSession('Board.excalidraw', session as never)
    const dispose = registerStyleCommands(api)
    const run = (id: string, input: unknown) => api.commands.execute(`excalidraw:${id}`, input)
    return { calls, tool, run, done: () => { dispose(); off?.() } }
  }

  it('toggles the grid or sets it and its step, saved with the drawing', async () => {
    const { calls, run, done } = setup({ gridModeEnabled: false, gridStep: 5 })
    expect(await run('grid', {})).toEqual({ ok: true, value: { drawing: 'Board.excalidraw', on: true, step: 5 } })
    expect(calls[0]).toEqual([{ gridModeEnabled: true, gridStep: 5 }, true])
    expect(await run('grid', { on: false, step: 10 })).toEqual({ ok: true, value: { drawing: 'Board.excalidraw', on: false, step: 10 } })
    expect(calls[1]).toEqual([{ gridModeEnabled: false, gridStep: 10 }, true])
    expect(await run('grid', { step: 0 })).toMatchObject({ ok: false })
    done()
  })

  it('draws with a named pen: the next strokes\' style and the draw tool, without saving', async () => {
    const { calls, tool, run, done } = setup({}, { pens: 'Red: #e03131, 2\nHighlighter: #ffd43b, 16, solid, 0, 40' })
    expect(await run('pen', { name: 'highlighter' })).toEqual({ ok: true, value: { drawing: 'Board.excalidraw', pen: 'Highlighter' } })
    expect(calls[0]).toEqual([{ currentItemStrokeColor: '#ffd43b', currentItemStrokeWidth: 16, currentItemStrokeStyle: 'solid', currentItemRoughness: 0, currentItemOpacity: 40 }, false])
    expect(tool).toHaveBeenCalledWith('freedraw')
    expect(JSON.stringify(await run('pen', { name: 'Blue' }))).toMatch(/"ok":false.*Red, Highlighter/)
    done()
  })
})
