import { describe, expect, it } from 'vitest'
import { formatSceneView, parseSceneView, sceneForView } from '../src/sceneView'
import { embedLayout } from '../src/DrawingEmbed'
import { resolveTarget } from '../src/fence'
import type { RawScene } from '../src/sceneSerialization'

const ids = (scene: RawScene) => (scene.elements ?? []).map((element) => (element as { id: string }).id)

const scene: RawScene = {
  elements: [
    { id: 'frame', type: 'frame', name: 'Overview', x: 0, y: 0, width: 300, height: 300 },
    { id: 'box', type: 'rectangle', frameId: 'frame', x: 10, y: 10, width: 100, height: 60, groupIds: ['inner', 'outer'], fileId: undefined },
    { id: 'label', type: 'text', containerId: 'box', text: 'Box', x: 20, y: 20, width: 40, height: 20 },
    { id: 'buddy', type: 'ellipse', x: 400, y: 400, width: 40, height: 40, groupIds: ['outer'] },
    { id: 'near', type: 'diamond', x: 90, y: 50, width: 50, height: 50 },
    { id: 'arrow', type: 'arrow', x: 500, y: 0, width: 100, height: 100, points: [[0, 0], [100, 100]] },
    { id: 'heading', type: 'text', text: '# Plan\\nDetails', originalText: '# Plan\nDetails', x: 700, y: 700, width: 80, height: 40 },
    { id: 'pic', type: 'image', fileId: 'f1', x: 1000, y: 1000, width: 10, height: 10 },
    { id: 'gone', type: 'rectangle', isDeleted: true, x: 10, y: 10, width: 10, height: 10, frameId: 'frame' }
  ],
  appState: {},
  files: { f1: { id: 'f1', mimeType: 'image/png', dataURL: 'data:image/png;base64,AA' }, f2: { id: 'f2', mimeType: 'image/png', dataURL: 'data:image/png;base64,BB' } }
}

describe('drawing link anchors', () => {
  it('parses every anchor form with optional padding', () => {
    expect(parseSceneView('')).toBeNull()
    expect(parseSceneView('#')).toBeNull()
    expect(parseSceneView('^box')).toEqual({ kind: 'element', ref: 'box', padding: null })
    expect(parseSceneView('#^group=box')).toEqual({ kind: 'group', ref: 'box', padding: null })
    expect(parseSceneView('^area=box, padding=40')).toEqual({ kind: 'area', ref: 'box', padding: 40 })
    expect(parseSceneView('^FRAME=Overview')).toEqual({ kind: 'frame', ref: 'Overview', padding: null })
    expect(parseSceneView('^clippedframe=frame,padding=99999')).toEqual({ kind: 'clippedframe', ref: 'frame', padding: 1000 })
    expect(parseSceneView('Plan')).toEqual({ kind: 'heading', ref: 'Plan', padding: null })
    expect(parseSceneView('^')).toBeNull()
  })

  it('formats an anchor back to the text that parses to it', () => {
    for (const text of ['^box', '^group=box', '^area=box,padding=40', '^frame=Overview', '^clippedframe=frame', 'Plan']) {
      expect(formatSceneView(parseSceneView(text)!)).toBe(text)
    }
  })

  it('picks one element with its bound label', () => {
    const view = sceneForView(scene, parseSceneView('^box'))
    expect(view.found).toBe(true)
    expect(ids(view.scene)).toEqual(['box', 'label'])
    expect(view.focusIds).toEqual(['box'])
    expect(view.padding).toBe(10)
    expect(view.scene.files).toEqual({})
  })

  it('picks the outermost group, the overlapping area and a frame by id or name', () => {
    expect(ids(sceneForView(scene, parseSceneView('^group=box')).scene)).toEqual(['box', 'label', 'buddy'])
    expect(ids(sceneForView(scene, parseSceneView('^area=box')).scene)).toEqual(['frame', 'box', 'label', 'near'])
    const frame = sceneForView(scene, parseSceneView('^frame=overview'))
    expect(ids(frame.scene)).toEqual(['frame', 'box', 'label'])
    expect(frame.exportingFrameId).toBeNull()
    expect(sceneForView(scene, parseSceneView('^clippedframe=frame,padding=0'))).toMatchObject({ exportingFrameId: 'frame', padding: 0, focusIds: ['frame'] })
  })

  it('finds headings and linear elements and keeps only the files the part uses', () => {
    expect(ids(sceneForView(scene, parseSceneView('plan')).scene)).toEqual(['heading'])
    expect(ids(sceneForView(scene, parseSceneView('^area=arrow')).scene)).toEqual(['arrow'])
    const picture = sceneForView(scene, parseSceneView('^pic'))
    expect(Object.keys(picture.scene.files ?? {})).toEqual(['f1'])
  })

  it('falls back to the whole drawing when the anchor names nothing', () => {
    const missing = sceneForView(scene, parseSceneView('^nothing'))
    expect(missing.found).toBe(false)
    expect(missing.scene).toBe(scene)
    expect(sceneForView(scene, parseSceneView('^gone')).found).toBe(false)
    expect(sceneForView(scene, null)).toMatchObject({ found: true, scene })
  })
})

describe('embed options', () => {
  it('reads width and alignment and ignores the rest', () => {
    expect(embedLayout(undefined)).toEqual({ align: 'center', maxWidth: undefined })
    expect(embedLayout(['400'])).toEqual({ align: 'center', maxWidth: 400 })
    expect(embedLayout(['600x300', 'right'])).toEqual({ align: 'right', maxWidth: 600 })
    expect(embedLayout(['left-wrap', 'Caption', '2'])).toEqual({ align: 'left', maxWidth: 16 })
    expect(embedLayout(['99999'])).toEqual({ align: 'center', maxWidth: 4096 })
  })

  it('splits a fence reference into the drawing and its anchor', () => {
    const api = { workspace: { resolveWikilink: (ref: string) => ref === 'Board' ? 'Boards/Board.excalidraw.md' : null } } as never
    expect(resolveTarget('[[Board#^frame=Intro|Alias]]', api)).toEqual({ target: 'Boards/Board.excalidraw.md', view: '^frame=Intro' })
    expect(resolveTarget('![[Board]]', api)).toEqual({ target: 'Boards/Board.excalidraw.md', view: '' })
    expect(resolveTarget('notes/plain.md', api)).toEqual({ target: null, view: '' })
    expect(resolveTarget('[[#^x]]', api)).toEqual({ target: null, view: '^x' })
  })
})
