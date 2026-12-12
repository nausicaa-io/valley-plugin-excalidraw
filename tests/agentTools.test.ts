import { describe, expect, it, vi } from 'vitest'
import { AGENT_TOOL_PROVIDER_V1, type ValleyPluginApi } from '@valley/plugin-sdk'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { describeDrawing, drawingAgentTools, editElements, insertShapes, registerAgentCommands } from '../src/agentTools'
import { registerExcalidrawCommands } from '../src/commands'
import { initRuntime } from '../src/runtime'
import { initLocalization } from '../src/localization'
import plugin from '../src/index'

type El = Record<string, unknown> & { id: string; type: string; x: number; y: number; width: number; height: number }
const shape = (id: string, extra: Record<string, unknown> = {}): El => ({ id, type: 'rectangle', x: 0, y: 0, width: 100, height: 50, boundElements: [], ...extra })
const scene = () => [
  shape('start', { boundElements: [{ id: 'start-label', type: 'text' }, { id: 'flow', type: 'arrow' }], link: '[[Plan]]' }),
  { id: 'start-label', type: 'text', x: 10, y: 10, width: 60, height: 25, text: 'Start', originalText: 'Start', containerId: 'start' },
  shape('end', { x: 0, y: 200, boundElements: [{ id: 'flow', type: 'arrow' }], frameId: 'stage' }),
  { id: 'flow', type: 'arrow', x: 50, y: 58, width: 0, height: 134, points: [[0, 0], [0, 134]], startBinding: { elementId: 'start' }, endBinding: { elementId: 'end' }, boundElements: [] },
  { id: 'note', type: 'text', x: 300, y: 0, width: 80, height: 25, text: 'Free\ntext', originalText: 'Free\ntext', containerId: null },
  { id: 'stage', type: 'frame', x: -20, y: 180, width: 140, height: 90, name: 'Stage two' },
  { id: 'gone', type: 'rectangle', x: 0, y: 0, width: 1, height: 1, isDeleted: true }
]
const byId = (elements: readonly El[], id: string) => elements.find((element) => element.id === id)!

describe('drawing as text', () => {
  it('lists each element once, labels folded into their shape, arrows with their ends, members under their frame', () => {
    const { text, elements } = describeDrawing('Flow.excalidraw', scene())
    expect(elements.map((element) => element.id)).toEqual(['start', 'end', 'flow', 'note', 'stage'])
    expect(text.split('\n')).toEqual([
      'Drawing Flow.excalidraw: 5 elements.',
      '- rectangle [start] "Start" at 0,0 size 100x50 link [[Plan]]',
      '- arrow [flow] from [start] "Start" to [end]',
      '- text [note] "Free\\ntext" at 300,0 size 80x25',
      'Frame [stage] "Stage two" at -20,180 size 140x90',
      '  - rectangle [end] at 0,200 size 100x50'
    ])
    expect(byId(elements as unknown as El[], 'flow')).toMatchObject({ from: 'start', to: 'end', text: '' })
    expect(describeDrawing('Empty.excalidraw', []).text).toBe('Drawing Empty.excalidraw: 0 elements.\nThe drawing is empty.')
  })
})

describe('adding shapes', () => {
  it('lays out labelled shapes in a column right of the content and joins them with bound arrows', () => {
    const { elements, ids, refs } = insertShapes(scene(), [
      { type: 'rectangle', ref: 'a', text: 'Idea' },
      { type: 'diamond', ref: 'b', text: 'Is it good?' },
      { type: 'arrow', ref: 'ab', from: 'a', to: 'b', text: 'check' },
      { type: 'arrow', from: 'b', to: 'start' }
    ]) as unknown as { elements: El[]; ids: string[]; refs: Record<string, string> }
    expect(Object.keys(refs)).toEqual(['a', 'b', 'ab'])
    expect(ids).toHaveLength(4)
    const a = byId(elements, refs.a), b = byId(elements, refs.b), ab = byId(elements, refs.ab)
    expect(Math.min(a.x, b.x)).toBe(380 + 120)
    expect(a.y).toBe(0)
    expect(b.x + b.width / 2).toBe(a.x + a.width / 2)
    expect(b.y).toBe(a.y + a.height + 60)
    const label = elements.find((element) => element.containerId === a.id)!
    expect(label).toMatchObject({ type: 'text', text: 'Idea', originalText: 'Idea', textAlign: 'center', verticalAlign: 'middle' })
    expect(a.boundElements).toEqual(expect.arrayContaining([{ id: label.id, type: 'text' }, { id: ab.id, type: 'arrow' }]))
    expect(ab).toMatchObject({ startBinding: { elementId: a.id }, endBinding: { elementId: b.id }, endArrowhead: 'arrow' })
    const [[, ], [dx, dy]] = ab.points as number[][]
    expect(dx).toBeCloseTo(b.x + b.width / 2 - (a.x + a.width / 2), 5)
    expect(ab.y + dy).toBeLessThan(b.y)
    expect(elements.find((element) => element.containerId === ab.id)).toMatchObject({ text: 'check' })
    const start = byId(elements, 'start')
    expect(start.version).toBe(2)
    expect((start.boundElements as { type: string }[]).filter((entry) => entry.type === 'arrow')).toHaveLength(2)
    expect(describeDrawing('Flow.excalidraw', elements).text).toContain(`from [${refs.b}] "Is it good?" to [start] "Start"`)
  })

  it('places a row, keeps explicit positions, wraps children in a frame that follows them and refuses unknown ends', () => {
    const { elements, refs } = insertShapes([], [
      { type: 'ellipse', ref: 'one' }, { type: 'text', ref: 't', text: 'Note', x: 500, y: 500 }, { type: 'rectangle', ref: 'two' },
      { type: 'frame', ref: 'f', text: 'Group', children: ['one', 'two'] }
    ], 'row') as unknown as { elements: El[]; refs: Record<string, string> }
    const one = byId(elements, refs.one), two = byId(elements, refs.two), frame = byId(elements, refs.f)
    expect([one.x, one.y, two.x]).toEqual([0, 0, 160 + 60])
    expect(Math.abs(two.y + two.height / 2 - (one.y + one.height / 2))).toBeLessThanOrEqual(0.5)
    expect(byId(elements, refs.t)).toMatchObject({ x: 500, y: 500, containerId: null, text: 'Note' })
    expect(frame).toMatchObject({ type: 'frame', name: 'Group', x: -40, y: -40, width: two.x + two.width + 80, height: Math.max(one.height, two.height) + 80 })
    expect([one.frameId, two.frameId]).toEqual([frame.id, frame.id])
    expect(elements.at(-1)!.id).toBe(frame.id)
    expect(() => insertShapes([], [{ type: 'arrow', from: 'x', to: 'y' }])).toThrow(expect.objectContaining({ code: 'INVALID_INPUT', message: "from names x, which is neither a new element's ref nor an element of the drawing." }))
    expect(() => insertShapes([], [])).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }))
  })
})

describe('editing elements', () => {
  it('relabels, moves a shape with its label, adds a missing label and deletes with its label and bindings', () => {
    const { elements, changed } = editElements(scene(), [
      { id: 'start', text: 'Begin', x: 40 },
      { id: 'note', text: 'One line', backgroundColor: '#ffec99' },
      { id: 'stage', text: 'Stage 2', link: '' },
      { id: 'end', text: 'Finish' }
    ]) as unknown as { elements: El[]; changed: string[] }
    expect(changed).toEqual(['start', 'note', 'stage', 'end'])
    expect(byId(elements, 'start')).toMatchObject({ x: 40, version: 2 })
    expect(byId(elements, 'start-label')).toMatchObject({ text: 'Begin', originalText: 'Begin', x: 50 })
    expect(byId(elements, 'note')).toMatchObject({ text: 'One line', backgroundColor: '#ffec99', height: 25 })
    expect(byId(elements, 'stage')).toMatchObject({ name: 'Stage 2', link: null })
    const added = elements.find((element) => element.containerId === 'end')!
    expect(added).toMatchObject({ text: 'Finish', frameId: 'stage' })
    expect(byId(elements, 'end').boundElements).toContainEqual({ id: added.id, type: 'text' })

    const removed = editElements(scene(), [{ id: 'start', delete: true }]).elements as unknown as El[]
    expect([byId(removed, 'start').isDeleted, byId(removed, 'start-label').isDeleted]).toEqual([true, true])
    expect(byId(removed, 'flow').startBinding).toBeNull()
    expect(byId(removed, 'flow').endBinding).toEqual({ elementId: 'end' })
    expect(describeDrawing('Flow.excalidraw', removed).text).not.toContain('Start')
    expect(() => editElements(scene(), [{ id: 'gone', x: 1 }])).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }))
  })
})

const realm = (files: Record<string, string>) => {
  const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, activePath: 'Flow.excalidraw', files })
  initRuntime(mock.api)
  initLocalization(mock.api)
  const entries = Object.keys(files).map((relPath, index) => ({ relPath, mtimeMs: index }))
  const observe = vi.fn(async (scope: { pathPrefix?: string }) => ({
    read: async () => ({ status: 'ready', entries: entries.filter((entry) => !scope.pathPrefix || entry.relPath.startsWith(scope.pathPrefix)), next: null }),
    dispose: async () => {}
  }))
  Object.assign(mock.api, { index: { observe } })
  return mock
}
const file = (elements: unknown[]) => JSON.stringify({ type: 'excalidraw', version: 2, source: 'test', elements, appState: { viewBackgroundColor: '#ffffff' }, files: {} })

describe('drawing commands and assistant tools', () => {
  it('describe, add and edit through the commands, each with a revision check and undo', async () => {
    const mock = realm({ 'Flow.excalidraw': file(scene()) })
    const off = [registerExcalidrawCommands(mock.api), registerAgentCommands(mock.api)]
    try {
      const described = await mock.api.commands.execute('excalidraw:inspect', {})
      expect(described).toMatchObject({ ok: true, value: { path: 'Flow.excalidraw', elements: expect.any(Array) } })
      const before = (described as { value: { revision: string; text: string } }).value
      expect(before.text).toContain('[start] "Start"')

      expect(await mock.api.commands.execute('excalidraw:insert-elements', { expectedRevision: 'stale', elements: [{ type: 'text', text: 'x' }] })).toMatchObject({ ok: false })
      expect(await mock.api.commands.execute('excalidraw:insert-elements', { elements: [{ type: 'arrow', from: 'start' }] })).toMatchObject({ ok: false })
      expect(await mock.api.commands.execute('excalidraw:insert-elements', { path: 'Notes.md', elements: [{ type: 'text', text: 'x' }] })).toMatchObject({ ok: false })
      const added = await mock.api.commands.execute('excalidraw:insert-elements', { expectedRevision: before.revision, elements: [{ type: 'rectangle', ref: 'n', text: 'Next' }, { type: 'arrow', from: 'end', to: 'n' }] })
      expect(added).toMatchObject({ ok: true, value: { path: 'Flow.excalidraw', ids: expect.any(Array), refs: { n: expect.any(String) } } })
      const saved = JSON.parse(await mock.api.realm.readFile('Flow.excalidraw'))
      expect(saved.elements.find((element: El) => element.text === 'Next')).toBeTruthy()
      expect(mock.busUndo).toHaveLength(1)

      const edited = await mock.api.commands.execute('excalidraw:edit-elements', { changes: [{ id: 'start', text: 'Begin' }] })
      expect(edited).toMatchObject({ ok: true, value: { ids: ['start'] } })
      expect((await mock.api.commands.execute('excalidraw:inspect', { path: 'Flow.excalidraw' }) as { value: { text: string } }).value.text).toContain('"Begin"')
      await mock.busUndo.at(-1)!.undo()
      await mock.busUndo.at(-2)!.undo()
      expect(await mock.api.realm.readFile('Flow.excalidraw')).toBe(before.revision)
      expect(await mock.api.commands.execute('excalidraw:edit-elements', { changes: [{ id: 'nope', delete: true }] })).toMatchObject({ ok: false })
    } finally { off.forEach((dispose) => dispose()) }
  })

  it('gives the Assistant list, read, create, add and edit tools backed by those commands', async () => {
    const mock = realm({ 'Flow.excalidraw': file(scene()), 'Boards/Plan.excalidraw.md': '', 'Boards/Notes.md': '' })
    const off = [registerExcalidrawCommands(mock.api), registerAgentCommands(mock.api)]
    try {
      const tools = drawingAgentTools(mock.api)
      expect(tools.tools.map((tool) => [tool.name, tool.sideEffect, tool.commandId])).toEqual([
        ['list_drawings', 'read', undefined], ['read_drawing', 'read', 'inspect'], ['create_drawing', 'write', 'create'],
        ['add_to_drawing', 'write', 'insert-elements'], ['edit_drawing', 'write', 'edit-elements']
      ])
      expect(await tools.execute('list_drawings', {})).toBe('2 drawings:\n- Boards/Plan.excalidraw.md\n- Flow.excalidraw')
      expect(await tools.execute('list_drawings', { folder: 'Boards' })).toBe('1 drawing:\n- Boards/Plan.excalidraw.md')
      expect(await tools.execute('list_drawings', { query: 'missing' })).toBe('No drawings found.')
      expect(await tools.execute('read_drawing', {})).toContain('Frame [stage] "Stage two"')
      const added = await tools.execute('add_to_drawing', { elements: [{ type: 'rectangle', ref: 'idea', text: 'Idea' }, { type: 'arrow', from: 'idea', to: 'start' }] })
      expect(added).toMatch(/^Added 2 elements to Flow\.excalidraw\.\nIds: idea → \S+/)
      expect(await tools.execute('edit_drawing', { changes: [{ id: 'note', delete: true }] })).toBe('Changed 1 element in Flow.excalidraw.')
      expect(await tools.execute('read_drawing', { path: 'Flow.excalidraw' })).not.toContain('[note]')
      await expect(tools.execute('edit_drawing', { changes: [{ id: 'nope', x: 1 }] })).rejects.toThrow()
    } finally { off.forEach((dispose) => dispose()) }
  })

  it('is provided as the plugin\'s agent tool service', () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw', provides: [{ id: 'agent.toolProvider', kind: 'service', version: '1.0.0' }] } as never })
    const dispose = plugin.register(mock.api as unknown as ValleyPluginApi)
    try {
      const providers = mock.api.interop.services.providers(AGENT_TOOL_PROVIDER_V1) as unknown as { metadata?: { tools: { name: string }[] }; methods: string[] }[]
      expect(providers).toHaveLength(1)
      expect(providers[0].methods).toContain('execute')
      expect(providers[0].metadata?.tools.map((tool) => tool.name)).toEqual(['list_drawings', 'read_drawing', 'create_drawing', 'add_to_drawing', 'edit_drawing'])
    } finally { if (typeof dispose === 'function') dispose() }
  })
})
