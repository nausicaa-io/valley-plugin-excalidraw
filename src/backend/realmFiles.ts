import type { PluginBackendApi } from '@valley/plugin-sdk'

/** Images a drawing references or exports are capped like pasted images: Excalidraw itself refuses larger files. */
export const REALM_FILE_LIMIT = 32 * 1024 * 1024
/** A multiple of 3, so each chunk's base64 is whole groups and the chunks join without re-encoding. */
const CHUNK = 3 * 256 * 1024

export const IMAGE_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif', '.ico': 'image/x-icon'
}

/** Documents whose pages a drawing can show as pictures. */
export const DOCUMENT_MIME_TYPES: Record<string, string> = { '.pdf': 'application/pdf' }

export function imageMimeType(path: string, types: Record<string, string> = IMAGE_MIME_TYPES): string | null {
  const dot = path.lastIndexOf('.')
  return dot < 0 ? null : types[path.slice(dot).toLowerCase()] ?? null
}

function realmPath(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || raw.startsWith('/') || raw.split('/').some((part) => !part || part === '.' || part === '..') || /^\.valley(?:\/|$)/i.test(raw)) throw new Error('Expected a realm-relative file path.')
  return raw
}

/** Read a realm image (or, with `types`, a document) as a data URL for the drawing's file store. */
export async function readRealmDataUrl(api: Pick<PluginBackendApi, 'storage'>, rawPath: unknown, types: Record<string, string> = IMAGE_MIME_TYPES): Promise<{ mimeType: string; dataURL: string; size: number }> {
  const path = realmPath(rawPath)
  const mimeType = imageMimeType(path, types)
  if (!mimeType) throw new Error(types === IMAGE_MIME_TYPES ? 'Only image files can be placed in a drawing.' : 'Only PDF files can be placed as pages.')
  const grant = await api.storage.open({ area: 'realm', path, kind: 'file', mode: 'read' })
  try {
    const location = { handle: grant.handle, path: '' }
    const chunks: string[] = []
    let offset = 0
    for (;;) {
      const chunk = await api.storage.readBytes(location, { offset, maxBytes: CHUNK })
      let { base64, nextOffset } = chunk
      // A chunk that ended mid 3-byte group drops its padded last group and reads those bytes again, so joining never re-encodes.
      if (!chunk.done && base64.endsWith('=') && base64.length > 4) { nextOffset -= base64.endsWith('==') ? 1 : 2; base64 = base64.slice(0, -4) }
      chunks.push(base64)
      offset = nextOffset
      if (offset > REALM_FILE_LIMIT) throw new Error(`The ${types === IMAGE_MIME_TYPES ? 'image' : 'file'} is larger than 32 MB.`)
      if (chunk.done) break
    }
    return { mimeType, dataURL: `data:${mimeType};base64,${chunks.join('')}`, size: offset }
  } finally { await api.storage.close(grant.handle).catch(() => {}) }
}

/** Read one chunk of a realm document (a PDF): the frontend joins the chunks, so a large file never sits whole in the backend. */
export async function readRealmChunk(api: Pick<PluginBackendApi, 'storage'>, rawPath: unknown, rawOffset: unknown, types: Record<string, string> = DOCUMENT_MIME_TYPES): Promise<{ mimeType: string; base64: string; nextOffset: number; done: boolean }> {
  const path = realmPath(rawPath)
  const mimeType = imageMimeType(path, types)
  if (!mimeType) throw new Error(types === IMAGE_MIME_TYPES ? 'Only image files can be placed in a drawing.' : 'Only PDF files can be placed as pages.')
  const offset = rawOffset ?? 0
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) throw new Error('Expected a byte offset.')
  if (offset > REALM_FILE_LIMIT) throw new Error(`The ${types === IMAGE_MIME_TYPES ? 'image' : 'file'} is larger than 32 MB.`)
  const grant = await api.storage.open({ area: 'realm', path, kind: 'file', mode: 'read' })
  try {
    const chunk = await api.storage.readBytes({ handle: grant.handle, path: '' }, { offset, maxBytes: CHUNK })
    let { base64, nextOffset } = chunk
    if (!chunk.done && base64.endsWith('=') && base64.length > 4) { nextOffset -= base64.endsWith('==') ? 1 : 2; base64 = base64.slice(0, -4) }
    return { mimeType, base64, nextOffset, done: chunk.done }
  } finally { await api.storage.close(grant.handle).catch(() => {}) }
}

/** Write base64 bytes (an exported PNG) to a realm file, creating it when missing. */
export async function writeRealmBase64(api: Pick<PluginBackendApi, 'storage'>, rawPath: unknown, base64: unknown): Promise<{ size: number }> {
  const path = realmPath(rawPath)
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new Error('Expected base64 file content.')
  const size = Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
  if (size > REALM_FILE_LIMIT) throw new Error('The exported image is larger than 32 MB.')
  const grant = await api.storage.open({ area: 'realm', path, kind: 'file', mode: 'write' })
  try { await api.storage.writeBytes({ handle: grant.handle, path: '' }, base64) } finally { await api.storage.close(grant.handle).catch(() => {}) }
  return { size }
}

/** Create a realm folder (and its parents) for new drawings; an existing folder is left as is. */
export async function ensureRealmFolder(api: Pick<PluginBackendApi, 'storage'>, rawPath: unknown): Promise<{ path: string }> {
  const path = realmPath(rawPath)
  const grant = await api.storage.open({ area: 'realm', path, kind: 'directory', mode: 'write' })
  try { await api.storage.mkdir({ handle: grant.handle, path: '' }) } finally { await api.storage.close(grant.handle).catch(() => {}) }
  return { path }
}

export function registerRealmFiles(api: PluginBackendApi): () => void {
  const offs = [
    api.rpc.handle('realm.ensureFolder', (payload) => ensureRealmFolder(api, (payload as { path?: unknown } | null)?.path)),
    api.rpc.handle('realm.readDataUrl', (payload) => readRealmDataUrl(api, (payload as { path?: unknown } | null)?.path)),
    api.rpc.handle('realm.readDocumentChunk', (payload) => { const input = payload as { path?: unknown; offset?: unknown } | null; return readRealmChunk(api, input?.path, input?.offset) }),
    api.rpc.handle('realm.writeBase64', (payload) => { const input = payload as { path?: unknown; base64?: unknown } | null; return writeRealmBase64(api, input?.path, input?.base64) })
  ]
  return () => offs.forEach((off) => off())
}
