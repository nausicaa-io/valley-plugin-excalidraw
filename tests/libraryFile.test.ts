import { describe, expect, it } from 'vitest'
import { DEFAULT_LIBRARY_PATH, libraryFile, parseLibrary, serializeLibrary } from '../src/libraryFile'
import { drawingSettings } from '../src/settings'

const item = (id: string) => ({ id, status: 'unpublished', created: 1, elements: [{ id: `${id}-rect`, type: 'rectangle' }] })

function fakeRealm(initial: string | null) {
  const state = { content: initial, version: 0, writes: [] as string[] }
  const listeners = new Set<(info: { full: boolean; changes: { relPath: string }[] }) => void>()
  const realm = {
    async readFileBaseline(path: string) {
      return state.content === null ? { relPath: path, content: '', missing: true, baseline: null } : { relPath: path, content: state.content, missing: false, baseline: { hash: `v${state.version}` } }
    },
    async writeFileGuarded(_path: string, content: string, expected: { hash: string } | null) {
      const current = state.content === null ? null : `v${state.version}`
      if ((expected?.hash ?? null) !== current) return { ok: false, reason: 'conflict' }
      state.content = content; state.version++; state.writes.push(content)
      return { ok: true }
    },
    onChanged(listener: (info: { full: boolean; changes: { relPath: string }[] }) => void) { listeners.add(listener); return () => listeners.delete(listener) }
  }
  const external = (content: string) => { state.content = content; state.version++; for (const listener of listeners) listener({ full: false, changes: [{ relPath: DEFAULT_LIBRARY_PATH }] }) }
  return { realm, state, external, listeners }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('drawing library file', () => {
  it('reads version 2 and version 1 library files and writes version 2', () => {
    expect(parseLibrary('')).toEqual([])
    expect(parseLibrary(serializeLibrary([item('a')]))).toEqual([item('a')])
    const v1 = parseLibrary(JSON.stringify({ type: 'excalidrawlib', version: 1, library: [[{ id: 'x', type: 'ellipse' }], []] }))
    expect(v1).toHaveLength(1)
    expect(v1[0].elements).toEqual([{ id: 'x', type: 'ellipse' }])
    expect(() => parseLibrary('{"type":"excalidraw"}')).toThrow()
    expect(() => parseLibrary('not json')).toThrow()
    expect(JSON.parse(serializeLibrary([item('a')]))).toMatchObject({ type: 'excalidrawlib', version: 2, libraryItems: [item('a')] })
  })

  it('creates the file on the first change and skips writes that change nothing', async () => {
    const { realm, state } = fakeRealm(null)
    const file = libraryFile({ realm } as never, DEFAULT_LIBRARY_PATH)
    expect(await file.load()).toEqual([])
    await file.save([])
    expect(state.writes).toHaveLength(0)
    await file.save([item('a')])
    await file.save([item('a')])
    expect(state.writes).toHaveLength(1)
    expect(parseLibrary(state.content!)).toEqual([item('a')])
  })

  it('keeps items written elsewhere when both sides changed the file', async () => {
    const { realm, state } = fakeRealm(serializeLibrary([item('a')]))
    const file = libraryFile({ realm } as never, DEFAULT_LIBRARY_PATH)
    await file.load()
    state.content = serializeLibrary([item('a'), item('b')]); state.version++
    const saved = await file.save([item('a'), item('c')])
    expect((saved as { id: string }[]).map((entry) => entry.id)).toEqual(['a', 'c', 'b'])
    expect(parseLibrary(state.content!).map((entry) => entry.id)).toEqual(['a', 'c', 'b'])
  })

  it('tells the open drawings about changes made elsewhere, not about its own', async () => {
    const { realm, external, state } = fakeRealm(null)
    const file = libraryFile({ realm } as never, DEFAULT_LIBRARY_PATH)
    await file.load()
    const seen: string[][] = []
    file.onExternal((items) => seen.push(items.map((entry) => entry.id)))
    await file.save([item('a')])
    external(state.content!)
    await flush(); await flush()
    expect(seen).toEqual([])
    external(serializeLibrary([item('a'), item('z')]))
    await flush(); await flush()
    expect(seen).toEqual([['a', 'z']])
    file.dispose()
  })

  it('never overwrites a file that is not a library', async () => {
    const { realm, state } = fakeRealm('{"notes": true}')
    const file = libraryFile({ realm } as never, DEFAULT_LIBRARY_PATH)
    await expect(file.load()).rejects.toThrow()
    await file.save([item('a')])
    expect(state.writes).toHaveLength(0)
    expect(state.content).toBe('{"notes": true}')
  })

  it('keeps the library in the realm by default; an empty setting keeps it unsaved', () => {
    expect(drawingSettings({ settings: { get: () => ({}) } } as never).libraryPath).toBe('Excalidraw/Libraries/local-library.excalidrawlib')
    expect(drawingSettings({ settings: { get: () => ({ libraryPath: ' /Shared/team.excalidrawlib ' }) } } as never).libraryPath).toBe('Shared/team.excalidrawlib')
    expect(drawingSettings({ settings: { get: () => ({ libraryPath: '' }) } } as never).libraryPath).toBe('')
  })
})

describe('drawing library folder', () => {
  it('creates the missing folder with the first item', async () => {
    const { realm, state } = fakeRealm(null)
    let folders: string[] = [], ready = false
    const write = realm.writeFileGuarded
    realm.writeFileGuarded = async (path, content, expected) => ready ? write(path, content, expected) : { ok: false, reason: 'error' }
    const backend = { call: async (_name: string, input: { path: string }) => { folders.push(input.path); ready = true } }
    const file = libraryFile({ realm, backend } as never, DEFAULT_LIBRARY_PATH)
    await file.load()
    await file.save([item('a')])
    expect(folders).toEqual(['Excalidraw/Libraries'])
    expect(state.writes).toHaveLength(1)
    folders = []
  })
})
