import { FILE_TREE_CONTEXT_ITEM_V1, type FileTreeContextItem, type PluginCommand, type ValleyPluginApi } from '@valley/plugin-sdk'
import { refused, readDrawing } from './commands'
import { DRAWING_EXTENSIONS, isDrawingPath, writeScene } from './formats'
import { uiText } from './localization'
import { SCENE_SOURCE } from './sceneSerialization'

// Convert a drawing between the Markdown format (`.excalidraw.md`) and the plain Excalidraw file (`.excalidraw`).
// The converted file is written next to the old one, links in notes are pointed at it, and the old file goes to the
// realm's trash; undo puts all three back.

export type DrawingFormat = 'markdown' | 'excalidraw'

const baseOf = (path: string): string => {
  const lower = path.toLowerCase()
  const extension = DRAWING_EXTENSIONS.find((ending) => lower.endsWith(ending)) ?? ''
  return path.slice(0, path.length - extension.length)
}
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** The format a drawing is in: Markdown for `.excalidraw.md`, the plain file for everything else. */
export function drawingFormat(path: string): DrawingFormat {
  return path.toLowerCase().endsWith('.excalidraw.md') ? 'markdown' : 'excalidraw'
}

/** Where the drawing goes in format `to`, or null when it is in that format already. */
export function convertedPath(path: string, to: DrawingFormat): string | null {
  if (!isDrawingPath(path) || (to === 'markdown') === (drawingFormat(path) === 'markdown')) return null
  return `${baseOf(path)}${to === 'markdown' ? '.excalidraw.md' : '.excalidraw'}`
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Point the note's links to `from` at `to`: wikilinks and embeds by realm path or by file name (a Markdown drawing
 * also by its name without `.md`), keeping their heading, block or alias part, and Markdown links by path.
 */
export function repointLinks(text: string, from: string, to: string): { text: string; count: number } {
  const forms = new Map<string, string>([[from.toLowerCase(), to], [nameOf(from).toLowerCase(), nameOf(to)]])
  if (drawingFormat(from) === 'markdown') {
    forms.set(from.slice(0, -3).toLowerCase(), to)
    forms.set(nameOf(from).slice(0, -3).toLowerCase(), nameOf(to))
  }
  let count = 0
  const swap = (target: string): string | null => {
    const replacement = forms.get(target.trim().toLowerCase())
    return replacement === undefined || replacement === target.trim() ? null : replacement
  }
  let next = text.replace(/(!?\[\[)([^\]|#\n]+)((?:[#|][^\]\n]*)?\]\])/g, (match, open: string, target: string, rest: string) => {
    const replacement = swap(target)
    if (replacement === null) return match
    count++
    return `${open}${replacement}${rest}`
  })
  const paths = [from, from.replace(/ /g, '%20')]
  next = next.replace(new RegExp(`(\\]\\()(${paths.map(escapeRegExp).join('|')})([#)])`, 'g'), (_match, open: string, target: string, close: string) => {
    count++
    return `${open}${target.includes('%20') ? to.replace(/ /g, '%20') : to}${close}`
  })
  return { text: next, count }
}

type Converted = { path: string; from: string; links: number; notes: string[] }

export async function convertDrawing(api: ValleyPluginApi, path: string, to: DrawingFormat) {
  const target = convertedPath(path, to)
  if (!target) throw refused(isDrawingPath(path) ? uiText('excalidraw.convert.same') : uiText('excalidraw.convert.notDrawing'), 'INVALID_INPUT')
  if (await api.realm.fileInfo(target)) throw refused(uiText('excalidraw.convert.exists', { path: target }), 'CONFLICT')
  const { scene } = await readDrawing(api, path)
  const content = await writeScene(target, JSON.stringify({ ...scene, source: SCENE_SOURCE }, null, 2), document, api, null)
  const created = await api.realm.writeFileGuarded(target, content, null)
  if (!created.ok) throw refused(uiText('excalidraw.convert.exists', { path: target }), 'CONFLICT')

  const repaired: { note: string; before: string; after: string; token: string | null }[] = []
  const links = await api.documents.links(path).catch(() => ({ backlinks: [] as { target: { kind: string; path?: string } }[] }))
  const notes = [...new Set(links.backlinks.flatMap((link) => link.target.kind === 'file' && link.target.path ? [link.target.path] : []))]
    .filter((note) => note !== path && !isDrawingPath(note))
  let count = 0
  for (const note of notes) {
    const read = await api.realm.readTextDocument(note)
    if (!read) continue
    const next = repointLinks(read.content, path, target)
    if (!next.count) continue
    const written = await api.realm.writeTextDocumentGuarded(note, next.text, read.revisionToken)
    if (!written.ok) continue
    count += next.count
    repaired.push({ note, before: read.content, after: next.text, token: written.revisionToken })
  }

  const old = await api.realm.readFileBaseline(path)
  const trashed = old?.baseline ? await api.realm.trashFileGuarded(path, old.baseline) : null
  if (!trashed?.ok) {
    await api.realm.trashFileGuarded(target, created.baseline).catch(() => null)
    for (const entry of repaired) {
      const read = await api.realm.readTextDocument(entry.note)
      if (read?.content === entry.after) await api.realm.writeTextDocumentGuarded(entry.note, entry.before, read.revisionToken)
    }
    throw refused(uiText('excalidraw.convert.busy'), 'CONFLICT')
  }
  if (api.getState().activePath === path) api.workspace.openFile(target)

  const value: Converted = { path: target, from: path, links: count, notes: repaired.map((entry) => entry.note) }
  const revert = {
    label: uiText('excalidraw.convert.undoLabel'),
    run: async () => {
      const current = await api.realm.readFileBaseline(target)
      if (current?.content !== content) throw refused(uiText('excalidraw.convert.changed'), 'REVISION_CONFLICT')
      // A realm trash entry is restored as it is; a file sent to the system trash has no handle, so it is written back.
      const restored = trashed.token
        ? await api.realm.restoreTrashed(trashed.token)
        : old ? await api.realm.writeFileGuarded(path, old.content, null) : { ok: false }
      if (!restored.ok) throw refused(uiText('excalidraw.convert.noRestore'), 'CONFLICT')
      if (current.baseline) await api.realm.trashFileGuarded(target, current.baseline)
      for (const entry of repaired) {
        const read = await api.realm.readTextDocument(entry.note)
        if (read?.content === entry.after) await api.realm.writeTextDocumentGuarded(entry.note, entry.before, read.revisionToken)
      }
      if (api.getState().activePath === target) api.workspace.openFile(path)
    }
  }
  return { value, revert }
}

const parseConvert = (raw: unknown): { path?: string; to?: DrawingFormat } => {
  const input = (raw ?? {}) as Record<string, unknown>
  if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => key !== 'path' && key !== 'to')) throw new Error('Expected { path?, to? }')
  if (input.path !== undefined && (typeof input.path !== 'string' || !input.path)) throw new Error('path must be a realm path')
  if (input.to !== undefined && input.to !== 'markdown' && input.to !== 'excalidraw') throw new Error('to must be "markdown" or "excalidraw"')
  return input as { path?: string; to?: DrawingFormat }
}

export function registerConvertCommands(api: ValleyPluginApi): () => void {
  const register = <I, O, E extends 'read' | 'write' | 'execute'>(command: PluginCommand<I, O, E> & { outputSchema: Record<string, unknown> }) => api.commands.register(command)
  const pathOf = (path?: string): string => {
    const target = path ?? api.getState().activePath
    if (!target || !isDrawingPath(target)) throw refused(uiText('excalidraw.convert.notDrawing'), 'NOT_FOUND')
    return target
  }
  const offs = [
    register<{ path?: string; to?: DrawingFormat }, Converted, 'write'>({
      id: 'convert',
      label: 'Excalidraw: Convert drawing format', labelKey: 'excalidraw.command.convert',
      sideEffect: 'write',
      outputSchema: { type: 'object', properties: { path: { type: 'string' }, from: { type: 'string' }, links: { type: 'number' }, notes: { type: 'array', items: { type: 'string' } } }, required: ['path', 'from', 'links', 'notes'], additionalProperties: false },
      input: { schema: { type: 'object', properties: { path: { type: 'string' }, to: { enum: ['markdown', 'excalidraw'] } }, additionalProperties: false }, parse: parseConvert },
      revision: ({ path }) => ({ path: path ?? api.getState().activePath }),
      preview: ({ path, to }) => ({ action: 'convert-drawing', drawing: path ?? api.getState().activePath, to: to ?? null }),
      run: async ({ path, to }) => {
        const from = pathOf(path)
        return convertDrawing(api, from, to ?? (drawingFormat(from) === 'markdown' ? 'excalidraw' : 'markdown'))
      }
    })
  ]
  const item = (value: FileTreeContextItem & { extensions: string[] }) => api.interop.extensions.provide(FILE_TREE_CONTEXT_ITEM_V1, value)
  const own = async (id: string, input: Record<string, unknown>): Promise<void> => {
    const result = await api.commands.executeOwn(id, input)
    if (!result.ok) throw new Error(result.error?.message ?? '')
  }
  const plain = DRAWING_EXTENSIONS.filter((extension) => extension !== '.excalidraw.md')
  const glyph = (paths: string[]) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`)}`
  const imageIcon = glyph(['M4 4h16v16H4z', 'M4 16l5-5 4 4 2-2 5 5', 'M15 8.5h.01'])
  const markdownIcon = glyph(['M6 3h9l4 4v14H6z', 'M14 3v5h5', 'M9 12h6', 'M9 16h6'])
  const drawingIcon = glyph(['M4 20l4-1 11-11-3-3L5 16z', 'M14 7l3 3'])
  offs.push(
    item({ id: 'excalidraw:export-png', label: 'Export as PNG', labelKey: 'excalidraw.fileMenu.exportPng', icon: imageIcon, extensions: [...DRAWING_EXTENSIONS], run: (path) => own('export-png', { path }) }),
    item({ id: 'excalidraw:export-svg', label: 'Export as SVG', labelKey: 'excalidraw.fileMenu.exportSvg', icon: imageIcon, extensions: [...DRAWING_EXTENSIONS], run: (path) => own('export-svg', { path }) }),
    item({ id: 'excalidraw:to-markdown', label: 'Convert to Markdown drawing', labelKey: 'excalidraw.fileMenu.toMarkdown', icon: markdownIcon, extensions: plain, run: (path) => own('convert', { path, to: 'markdown' }) }),
    item({ id: 'excalidraw:to-excalidraw', label: 'Convert to Excalidraw file', labelKey: 'excalidraw.fileMenu.toExcalidraw', icon: drawingIcon, extensions: ['.excalidraw.md'], run: (path) => own('convert', { path, to: 'excalidraw' }) })
  )
  return () => { for (const off of offs.reverse()) off() }
}
