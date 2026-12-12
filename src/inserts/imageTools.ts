/**
 * Commands for pictures already in a drawing: back to their own size or proportions, a copy with its own picture data,
 * and annotating a picture in a drawing of its own that the original then shows and follows.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import { refused } from '../commands'
import { uiText } from '../localization'
import { drawingSession, type DrawingSession } from '../session'
import { isDrawingPath, realmFileImage, writeScene } from '../formats'
import { drawingSettings } from '../settings'
import { linkTarget } from '../links'
import type { ElementEditResult } from '../islandRuntime'

type Element = Record<string, unknown>
interface Size { width: number; height: number }
interface Crop { x: number; y: number; width: number; height: number; naturalWidth: number; naturalHeight: number }

const fail = (message: string, code = 'INVALID_INPUT'): never => { throw refused(message, code) }
const randomId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => byte.toString(16).padStart(2, '0')).join('')

/** The size a picture is shown at 100 %: what was placed for made pictures, the cropped part, or the picture's own pixels. */
export function naturalSize(element: Element, pixels: Size | null): Size | null {
  const custom = element.customData as { naturalWidth?: unknown; naturalHeight?: unknown } | undefined
  if (typeof custom?.naturalWidth === 'number' && typeof custom.naturalHeight === 'number' && custom.naturalWidth > 0 && custom.naturalHeight > 0) return { width: custom.naturalWidth, height: custom.naturalHeight }
  const crop = element.crop as Crop | null | undefined
  if (crop && crop.width > 0 && crop.height > 0) {
    // Crop sizes are in the picture's own pixels; scaled to what it reports when it was measured differently.
    const scale = pixels && crop.naturalWidth > 0 ? pixels.width / crop.naturalWidth : 1
    return { width: crop.width * scale, height: crop.height * scale }
  }
  return pixels && pixels.width > 0 && pixels.height > 0 ? pixels : null
}

const middleKept = (element: Element, size: Size): Element => {
  const width = Math.max(1, Math.round(size.width)), height = Math.max(1, Math.round(size.height))
  const middle = { x: Number(element.x) + Number(element.width) / 2, y: Number(element.y) + Number(element.height) / 2 }
  return { ...element, width, height, x: Math.round(middle.x - width / 2), y: Math.round(middle.y - height / 2) }
}

/** The selected pictures at 100 %, keeping their middle. */
export const resetSize = (images: readonly Element[], natural: (element: Element) => Size | null): Element[] =>
  images.flatMap((element) => { const size = natural(element); return size ? [middleKept(element, size)] : [] })

/** The selected pictures in their own proportions, keeping their width and middle. */
export const resetRatio = (images: readonly Element[], natural: (element: Element) => Size | null): Element[] =>
  images.flatMap((element) => {
    const size = natural(element)
    return size ? [middleKept(element, { width: Number(element.width), height: Number(element.width) * size.height / size.width })] : []
  })

/** Copies of the pictures with new element ids and their own copy of the picture data, placed free of the drawing. */
export function duplicateImages(images: readonly Element[], files: Readonly<Record<string, { mimeType: string; dataURL: string }>>, place: (size: Size) => { x: number; y: number }): ElementEditResult {
  const elements: Element[] = [], added: NonNullable<ElementEditResult['files']> = []
  for (const element of images) {
    const file = files[element.fileId as string]
    if (!file) continue
    const fileId = `copy-${randomId()}`
    added.push({ id: fileId, mimeType: file.mimeType, dataURL: file.dataURL })
    const spot = place({ width: Number(element.width), height: Number(element.height) })
    elements.push({ ...element, id: randomId(), fileId, x: spot.x, y: spot.y, groupIds: [], frameId: null, boundElements: null, version: 1 })
  }
  return { elements, files: added }
}

/** A new drawing holding `image` locked at the size it is shown, so what is drawn over it lines up with the original. */
export function annotationScene(image: Element, file: { mimeType: string; dataURL: string }): Record<string, unknown> {
  const fileId = String(image.fileId)
  const element = { ...image, id: randomId(), x: 0, y: 0, angle: 0, locked: true, groupIds: [], frameId: null, boundElements: null, link: null, customData: undefined }
  return {
    type: 'excalidraw', version: 2, source: 'valley',
    elements: [element],
    appState: { viewBackgroundColor: '#ffffff' },
    files: { [fileId]: { id: fileId, mimeType: file.mimeType, dataURL: file.dataURL, created: Date.now() } }
  }
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.excalidraw(\.md|\.svg)?$|\.[^.]+$/i, '')
const folderOf = (path: string): string => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

function selectedImages(api: ValleyPluginApi, id: string | undefined): { drawing: string; session: DrawingSession; images: Element[] } {
  const drawing = api.getState().activePath
  const session = drawing && isDrawingPath(drawing) ? drawingSession(drawing) : undefined
  if (!drawing || !session?.editElements) return fail(uiText('excalidraw.insert.noDrawing'), 'NOT_FOUND')
  const { scene, view } = session.get()
  const live = ((scene.elements ?? []) as Element[]).filter((element) => element && !element.isDeleted && element.type === 'image')
  const images = id !== undefined ? live.filter((element) => element.id === id) : live.filter((element) => view.selectedIds.includes(element.id as string))
  if (!images.length) fail(uiText('excalidraw.image.none'), 'NOT_FOUND')
  return { drawing, session, images }
}

async function pixelSize(dataURL: string, owner: Document): Promise<Size | null> {
  const view = owner.defaultView ?? window
  const image = new view.Image()
  image.src = dataURL
  try { await image.decode() } catch { return null }
  return image.naturalWidth > 0 && image.naturalHeight > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null
}

const output = { type: 'object', properties: { into: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } }, path: { type: 'string' } }, required: ['into', 'ids'], additionalProperties: false }
const idProperty = { id: { type: 'string', minLength: 1, description: 'The picture element; the selected pictures when left out.' } }

export function registerImageCommands(api: ValleyPluginApi): () => void {
  const register = (id: string, label: string, labelKey: string, run: (input: { id?: string }) => Promise<Record<string, unknown>>) => api.commands.register<{ id?: string }, Record<string, unknown>, 'write'>({
    id, label, labelKey, sideEffect: 'write', outputSchema: output,
    input: {
      schema: { type: 'object', properties: idProperty, additionalProperties: false },
      parse: (raw) => {
        const value = (raw ?? {}) as Record<string, unknown>
        if (typeof raw !== 'object' || Array.isArray(raw) || Object.keys(value).some((key) => key !== 'id')) fail('Only id is accepted.')
        if (value.id !== undefined && (typeof value.id !== 'string' || !value.id)) fail('id must be a non-empty string.')
        return { id: value.id as string | undefined }
      }
    },
    revision: () => ({ drawing: api.getState().activePath }),
    preview: (input) => ({ action: id, drawing: api.getState().activePath, ...input }),
    // The drawing's own undo takes the change back.
    run: async (input) => ({ value: await run(input), revert: null })
  })

  const sized = (reset: typeof resetSize) => async ({ id }: { id?: string }) => {
    const { drawing, session, images } = selectedImages(api, id)
    const owner = session.owner?.() ?? document
    const files = session.get().scene.files as Record<string, { dataURL?: string }> | undefined ?? {}
    const pixels = new Map<string, Size | null>()
    for (const image of images) { const url = files[image.fileId as string]?.dataURL; pixels.set(image.id as string, url ? await pixelSize(url, owner) : null) }
    const ids = await session.editElements!((live) => {
      const current = live.filter((element) => images.some((image) => image.id === element.id))
      return { elements: reset(current, (element) => naturalSize(element, pixels.get(element.id as string) ?? null)) }
    })
    if (!ids.length) fail(uiText('excalidraw.image.unmeasured'))
    return { into: drawing, ids }
  }

  const offs = [
    register('image-reset-size', 'Excalidraw: Reset image to 100 % size', 'excalidraw.command.image.resetSize', sized(resetSize)),
    register('image-reset-ratio', 'Excalidraw: Reset image aspect ratio', 'excalidraw.command.image.resetRatio', sized(resetRatio)),
    register('image-duplicate', 'Excalidraw: Duplicate image with its own copy', 'excalidraw.command.image.duplicate', async ({ id }) => {
      const { drawing, session, images } = selectedImages(api, id)
      const ids = await session.editElements!((live, files, place) => duplicateImages(live.filter((element) => images.some((image) => image.id === element.id)), files, place))
      return { into: drawing, ids }
    }),
    register('image-annotate', 'Excalidraw: Annotate image in a new drawing', 'excalidraw.command.image.annotate', async ({ id }) => {
      const { drawing, session, images } = selectedImages(api, id)
      if (images.length !== 1) fail(uiText('excalidraw.image.one'))
      const image = images[0]
      const file = (session.get().scene.files as Record<string, { mimeType: string; dataURL: string }> | undefined)?.[image.fileId as string]
      if (!file) fail(uiText('excalidraw.image.unmeasured'))
      const owner = session.owner?.() ?? document
      const followed = (image.customData as { realmFile?: unknown } | undefined)?.realmFile
      const name = `${typeof followed === 'string' && followed ? baseName(followed) : `${baseName(drawing)} image`} annotated`
      const folder = folderOf(drawing), extension = drawingSettings(api).newDrawingFormat
      const json = JSON.stringify(annotationScene(image, file!), null, 2)
      let path = ''
      for (let n = 1; n < 1000 && !path; n++) {
        const candidate = normalizeRelPathOpt(`${folder ? `${folder}/` : ''}${name}${n > 1 ? ` ${n}` : ''}${extension}`)
        if (!candidate) fail(uiText('excalidraw.image.unmeasured'))
        const written = await api.realm.writeFileGuarded(candidate!, await writeScene(candidate!, json, owner, api, null), null)
        if (written.ok) path = candidate!
        else if (written.reason !== 'conflict') fail(uiText('excalidraw.link.createFailed', { path: candidate! }))
      }
      if (!path) fail(uiText('excalidraw.link.createFailed', { path: name }))
      // The original now shows the new drawing (picture, then what is drawn on it) and follows its edits.
      const picture = await realmFileImage(api, path, owner)
      if (!picture) fail(uiText('excalidraw.insert.unreadable', { path }))
      const padding = 10, fileId = `annotate-${randomId()}`
      const ids = await session.editElements!((live) => {
        const current = live.find((element) => element.id === image.id)
        if (!current) return { elements: [] }
        return {
          files: [{ id: fileId, mimeType: picture!.mimeType, dataURL: picture!.dataURL }],
          elements: [{ ...current, fileId, crop: null, status: 'saved', x: Number(current.x) - padding, y: Number(current.y) - padding, width: Number(current.width) + padding * 2, height: Number(current.height) + padding * 2, link: `[[${linkTarget(api, path)}]]`, customData: { realmFile: path } }]
        }
      })
      await api.workspace.openFile(path, undefined, { newTab: true })
      return { into: drawing, ids, path }
    })
  ]
  return () => { for (const off of offs.reverse()) off() }
}
