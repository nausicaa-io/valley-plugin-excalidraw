/**
 * Put realm files into the open drawing: an image or another drawing as a picture that follows its file, or any file
 * (a note, a PDF, …) as an embedded preview. From the palette with a file picker, or from the CLI with `path`.
 */
import type { PluginCommand, ValleyPluginApi } from '@valley/plugin-sdk'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import { refused } from './commands'
import { pickDrawing } from './embedCommands'
import { isDrawingPath } from './formats'
import { uiText } from './localization'
import { listRealmEntries } from './realmIndex'
import { drawingSession } from './session'
import { registerPictureCommands } from './inserts/commands'
import { registerImageCommands } from './inserts/imageTools'
import { registerStyleCommands } from './drawingStyle'

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i

/** Whether a realm file can go into a drawing as a picture: an image or another drawing. */
export const isPicturePath = (path: string): boolean => isDrawingPath(path) || IMAGE_FILE.test(path)

const inputSchema = { type: 'object', properties: { path: { type: 'string', minLength: 1, description: 'Realm path of the file; a picker opens when left out.' } }, additionalProperties: false }
const outputSchema = { type: 'object', properties: { path: { type: 'string' }, into: { type: 'string' } }, required: ['path', 'into'], additionalProperties: false }

function parseInput(raw: unknown): { path?: string } {
  if (raw === undefined || raw === null) return {}
  const path = (raw as { path?: unknown }).path
  if (typeof raw !== 'object' || Object.keys(raw).some((key) => key !== 'path')) throw refused('Expected { path }.', 'INVALID_INPUT')
  if (path !== undefined && (typeof path !== 'string' || normalizeRelPathOpt(path) !== path)) throw refused('Expected a realm-relative path.', 'INVALID_INPUT')
  return path === undefined ? {} : { path }
}

function openDrawing(api: ValleyPluginApi): string {
  const drawing = api.getState().activePath
  if (!drawing || !isDrawingPath(drawing) || !drawingSession(drawing)?.insertRealmFile) throw refused(uiText('excalidraw.insert.noDrawing'), 'NOT_FOUND')
  return drawing
}

async function insert(api: ValleyPluginApi, as: 'image' | 'embed', path: string | undefined) {
  const drawing = openDrawing(api)
  const accept = (candidate: string) => candidate !== drawing && (as === 'embed' || isPicturePath(candidate))
  if (path !== undefined) {
    if (!accept(path)) throw refused(uiText(as === 'image' ? 'excalidraw.insert.notPicture' : 'excalidraw.insert.self', { path }), 'INVALID_INPUT')
    if (!await api.realm.stat(path)) throw refused(uiText('excalidraw.insert.unreadable', { path }), 'NOT_FOUND')
  }
  let chosen = path
  if (chosen === undefined) {
    const files = (await listRealmEntries(api, '', accept, 5000, true)).sort((left, right) => right.mtimeMs - left.mtimeMs || left.relPath.localeCompare(right.relPath)).map((entry) => entry.relPath)
    const picked = await pickDrawing(api, files, { placeholder: uiText(as === 'image' ? 'excalidraw.insert.pickPicture' : 'excalidraw.insert.pickFile'), empty: uiText('excalidraw.insert.empty') })
    if (!picked) throw refused(uiText('excalidraw.picker.cancelled'), 'CANCELLED')
    chosen = picked
  }
  const session = drawingSession(drawing)
  if (!session?.insertRealmFile) throw refused(uiText('excalidraw.insert.noDrawing'), 'NOT_FOUND')
  await session.insertRealmFile(chosen, as)
  return { path: chosen, into: drawing }
}

export function registerInsertCommands(api: ValleyPluginApi): () => void {
  const register = (id: string, label: string, labelKey: string, as: 'image' | 'embed') => api.commands.register<{ path?: string }, { path: string; into: string }, 'write'>({
    id, label, labelKey, sideEffect: 'write', outputSchema,
    input: { schema: inputSchema, parse: parseInput },
    revision: () => ({ drawing: api.getState().activePath }),
    preview: ({ path }) => ({ action: as === 'image' ? 'insert-picture' : 'insert-embedded-file', drawing: api.getState().activePath, path: path ?? null }),
    // The drawing's own undo takes the insertion back.
    run: async ({ path }) => ({ value: await insert(api, as, path), revert: null })
  })
  const offs = [
    register('insert-picture', 'Excalidraw: Insert image or drawing from the realm', 'excalidraw.command.insert.picture', 'image'),
    register('insert-file', 'Excalidraw: Insert any file from the realm', 'excalidraw.command.insert.file', 'embed'),
    registerPictureCommands(api),
    registerImageCommands(api),
    registerStyleCommands(api)
  ]
  return () => { for (const off of offs.reverse()) off() }
}
