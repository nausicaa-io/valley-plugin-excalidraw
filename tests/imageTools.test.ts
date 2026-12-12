import { describe, expect, it } from 'vitest'
import { annotationScene, duplicateImages, naturalSize, resetRatio, resetSize } from '../src/inserts/imageTools'

const image = (extra: Record<string, unknown> = {}) => ({ id: 'img', type: 'image', fileId: 'f1', x: 100, y: 100, width: 300, height: 100, groupIds: ['g'], frameId: 'frame', ...extra })

describe('image tools', () => {
  it('measures a picture by what was placed, the cropped part, or its own pixels', () => {
    expect(naturalSize(image({ customData: { naturalWidth: 120, naturalHeight: 40 } }), { width: 999, height: 999 })).toEqual({ width: 120, height: 40 })
    expect(naturalSize(image({ crop: { x: 10, y: 10, width: 50, height: 20, naturalWidth: 400, naturalHeight: 200 } }), { width: 800, height: 400 })).toEqual({ width: 100, height: 40 })
    expect(naturalSize(image(), { width: 200, height: 150 })).toEqual({ width: 200, height: 150 })
    expect(naturalSize(image(), null)).toBeNull()
  })

  it('resets size and proportions around the picture\'s middle', () => {
    const natural = () => ({ width: 200, height: 200 })
    expect(resetSize([image()], natural)[0]).toMatchObject({ width: 200, height: 200, x: 150, y: 50 })
    expect(resetRatio([image()], natural)[0]).toMatchObject({ width: 300, height: 300, x: 100, y: 0 })
    expect(resetSize([image()], () => null)).toEqual([])
  })

  it('duplicates pictures with their own picture data, free of the original', () => {
    const files = { f1: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' } }
    const result = duplicateImages([image(), image({ id: 'gone', fileId: 'missing' })], files, () => ({ x: 500, y: 100 }))
    expect(result.elements).toHaveLength(1)
    const [copy] = result.elements
    expect(copy.id).not.toBe('img')
    expect(copy.fileId).not.toBe('f1')
    expect(copy).toMatchObject({ x: 500, y: 100, width: 300, height: 100, groupIds: [], frameId: null })
    expect(result.files).toEqual([{ id: copy.fileId, mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' }])
  })

  it('wraps a picture in a new drawing, locked at the size it is shown', () => {
    const scene = annotationScene(image({ link: '[[x]]', customData: { realmFile: 'a.png' }, crop: { x: 0, y: 0, width: 10, height: 10, naturalWidth: 20, naturalHeight: 20 } }), { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' }) as { elements: Record<string, unknown>[]; files: Record<string, { dataURL: string }> }
    expect(scene.elements).toHaveLength(1)
    expect(scene.elements[0]).toMatchObject({ x: 0, y: 0, width: 300, height: 100, locked: true, fileId: 'f1', link: null, groupIds: [], frameId: null })
    expect(scene.elements[0].crop).toEqual({ x: 0, y: 0, width: 10, height: 10, naturalWidth: 20, naturalHeight: 20 })
    expect(scene.files.f1.dataURL).toBe('data:image/png;base64,AAAA')
  })
})
