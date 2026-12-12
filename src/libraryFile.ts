import type { ValleyPluginApi } from '@valley/plugin-sdk'

/** Where the drawing library lives in the realm unless the settings name another file. */
export const DEFAULT_LIBRARY_PATH = 'Excalidraw/Libraries/local-library.excalidrawlib'

export interface LibraryEntry { id: string; status?: string; elements: unknown[]; created?: number; name?: string }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** The items of a `.excalidrawlib` file (version 2 `libraryItems`, or version 1 `library` lists of elements). */
export function parseLibrary(text: string): LibraryEntry[] {
  if (!text.trim()) return []
  const data: unknown = JSON.parse(text)
  if (!record(data) || data.type !== 'excalidrawlib') throw new Error('Not a drawing library file.')
  if (Array.isArray(data.libraryItems)) return data.libraryItems.filter((item): item is LibraryEntry => record(item) && typeof item.id === 'string' && Array.isArray(item.elements))
  if (Array.isArray(data.library)) {
    return data.library.filter((elements): elements is unknown[] => Array.isArray(elements) && elements.length > 0)
      .map((elements, index) => ({ id: `library-v1-${index}-${String((elements[0] as { id?: unknown }).id ?? index)}`, status: 'unpublished', elements, created: 0 }))
  }
  return []
}

export const serializeLibrary = (items: readonly unknown[]): string =>
  `${JSON.stringify({ type: 'excalidrawlib', version: 2, source: 'valley', libraryItems: items }, null, 2)}\n`

/** Items of `theirs` this side does not have, after its own; nothing written elsewhere is lost on a conflict. */
const union = (ours: readonly LibraryEntry[], theirs: readonly LibraryEntry[]): LibraryEntry[] => {
  const known = new Set(ours.map((item) => item.id))
  return [...ours, ...theirs.filter((item) => !known.has(item.id))]
}

export interface LibraryFile {
  readonly path: string
  /** The items in the file; [] when it does not exist yet. A file that is not a library rejects, and saving stays off. */
  load(): Promise<LibraryEntry[]>
  /** Write `items` (queued, skipped when nothing changed). Resolves to the items now in the file. */
  save(items: readonly unknown[]): Promise<readonly unknown[]>
  /** The file was changed by someone else (another drawing, a sync, an editor); `items` is what it holds now. */
  onExternal(listener: (items: LibraryEntry[]) => void): () => void
  dispose(): void
}

/** The drawing library kept as one realm file, shared by every drawing. */
export function libraryFile(api: Pick<ValleyPluginApi, 'realm'> & Partial<Pick<ValleyPluginApi, 'backend'>>, path: string): LibraryFile {
  let last: string | null = null, writable = false, disposed = false, folderEnsured = !path.includes('/')
  let queue: Promise<unknown> = Promise.resolve()
  const listeners = new Set<(items: LibraryEntry[]) => void>()
  const read = async () => {
    const file = await api.realm.readFileBaseline(path)
    return { text: file && !file.missing ? file.content : '', baseline: file && !file.missing ? file.baseline : null }
  }
  const write = async (items: readonly unknown[]): Promise<readonly unknown[]> => {
    if (!writable || disposed) return items
    let content = serializeLibrary(items)
    // An empty library is not worth a file; one already there is emptied, though.
    if (content === last || !items.length && !last) return items
    let current = await read(), next = items
    for (let attempt = 0; attempt < 3; attempt++) {
      // Changed since this side last saw it: keep what was added there.
      if (current.text !== (last ?? '') && current.text.trim()) {
        next = union(items as LibraryEntry[], parseLibrary(current.text))
        content = serializeLibrary(next)
        if (content === current.text) { last = content; return next }
      }
      let result = await api.realm.writeFileGuarded(path, content, current.baseline)
      // The library's folder is created with its first item.
      if (!result.ok && result.reason === 'error' && !current.baseline && !folderEnsured && api.backend) {
        folderEnsured = true
        await api.backend.call('realm.ensureFolder', { path: path.slice(0, path.lastIndexOf('/')) })
        result = await api.realm.writeFileGuarded(path, content, current.baseline)
      }
      if (result.ok) { last = content; return next }
      if (result.reason !== 'conflict') throw new Error(`The drawing library could not be saved to ${path}.`)
      current = await read()
    }
    throw new Error(`The drawing library at ${path} keeps changing; it was not saved.`)
  }
  const offChanges = api.realm.onChanged((info) => {
    if (disposed || !listeners.size || !writable) return
    if (!info.full && !info.changes.some((change) => change.relPath === path)) return
    queue = queue.then(async () => {
      const { text } = await read()
      if (disposed || text === last) return
      const items = parseLibrary(text)
      last = text
      for (const listener of listeners) listener(items)
    }).catch(() => {})
  })
  return {
    path,
    async load() {
      const { text } = await read()
      const items = parseLibrary(text)
      last = text
      writable = true
      return items
    },
    save(items) {
      const next = queue.then(() => write(items))
      queue = next.catch(() => {})
      return next
    },
    onExternal(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    dispose() { disposed = true; listeners.clear(); offChanges() }
  }
}
