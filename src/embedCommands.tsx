/**
 * Commands that create drawings in a chosen place and put drawings into notes:
 * new drawing in a new tab or to the right, new drawing embedded in the current note, embed an existing or the most
 * recently edited drawing, copy a drawing's embed link; plus the New Tab row and the Files context item.
 */
import type { PluginCommand, ValleyPluginApi } from '@valley/plugin-sdk'
type CommandContext = Parameters<PluginCommand['run']>[1]
import { FILE_TREE_CONTEXT_ITEM_V1, NEW_TAB_ENTRY_V1, guardedCreatedFileRevert } from '@valley/plugin-sdk'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import type { FC } from 'react'
import { React } from './runtime'
import { createDrawingFile, defaultFolder, refused } from './commands'
import { isDrawingPath } from './formats'
import { drawingSettings } from './settings'
import { listRealmEntries } from './realmIndex'
import { noteDrawingEdited, recentlyEditedDrawings } from './recentDrawings'
import { uiText } from './localization'
import { linkTarget } from './links'

export { linkTarget }

export type Placement = 'current' | 'tab' | 'right'

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

export const embedLink = (api: Pick<ValleyPluginApi, 'workspace'>, path: string): string => `![[${linkTarget(api, path)}]]`

export function openDrawing(api: ValleyPluginApi, path: string, placement: Placement): void {
  if (placement === 'right') api.workspace.openFile(path, undefined, { split: 'right' })
  else api.workspace.openFile(path, undefined, placement === 'tab' ? { newTab: true } : undefined)
}

/** The Markdown note the active tab shows, or a refusal: embeds go into notes only. */
function activeNote(api: ValleyPluginApi): string {
  const active = api.getState().activePath
  if (!active || !/\.md$/i.test(active) || isDrawingPath(active)) throw refused(uiText('excalidraw.embed.noNote'), 'NO_MARKDOWN_EDITOR')
  return active
}

async function insertEmbed(api: ValleyPluginApi, path: string): Promise<string> {
  const text = embedLink(api, path)
  // An embed gets lines of its own, so successive embeds never run together (a host before SDK 8.19 ignores the option).
  const insert = api.workspace.insertMarkdown.bind(api.workspace) as (text: string, options?: { block?: boolean }) => ReturnType<ValleyPluginApi['workspace']['insertMarkdown']>
  const result = await insert(text, { block: true })
  if (!result.inserted) throw refused(result.reason === 'read-only' ? uiText('excalidraw.embed.readOnly') : result.reason === 'no-markdown-editor' ? uiText('excalidraw.embed.noNote') : result.message, result.reason === 'refused' ? 'REFUSED' : 'NO_MARKDOWN_EDITOR')
  return text
}

/** Drawings in the realm, most recently changed first. */
export async function realmDrawings(api: Pick<ValleyPluginApi, 'index'>): Promise<string[]> {
  const entries = await listRealmEntries(api, '', isDrawingPath, 5000, true)
  return entries.sort((left, right) => right.mtimeMs - left.mtimeMs || left.relPath.localeCompare(right.relPath)).map((entry) => entry.relPath)
}

/** The drawing last created or saved in this session that still exists, else the most recently changed one in the realm.
 *  A drawing made a moment ago may not be indexed yet, so a recent path the index lacks counts once the realm has it. */
export async function lastEditedDrawing(api: ValleyPluginApi): Promise<string | null> {
  const all = await realmDrawings(api)
  const known = new Set(all)
  for (const path of [...recentlyEditedDrawings()].reverse()) {
    if (known.has(path) || await api.realm.stat(path).catch(() => null)) return path
  }
  return all[0] ?? null
}

export interface PickerItem { key: string; name: string; detail?: string }

const ItemPicker: FC<{ items: PickerItem[]; onPick(key: string): void; placeholder: string; empty: string }> = ({ items, onPick, placeholder, empty }) => {
  const [query, setQuery] = React.useState('')
  const [active, setActive] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => { inputRef.current?.focus() }, [])
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = items.filter((item) => words.every((word) => `${item.name} ${item.detail ?? ''}`.toLowerCase().includes(word))).slice(0, 50)
  const current = Math.min(active, Math.max(0, matches.length - 1))
  return (
    <div className="excalidraw-picker">
      <input
        ref={inputRef}
        className="excalidraw-picker-input"
        value={query}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => { setQuery(event.target.value); setActive(0) }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive(Math.min(current + 1, matches.length - 1)) }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(Math.max(current - 1, 0)) }
          else if (event.key === 'Enter' && matches[current]) { event.preventDefault(); onPick(matches[current].key) }
        }}
      />
      <div className="excalidraw-picker-list" role="listbox">
        {matches.length ? matches.map((item, index) => (
          <div key={item.key} role="option" aria-selected={index === current} className={`excalidraw-picker-item${index === current ? ' is-active' : ''}`} onMouseEnter={() => setActive(index)} onMouseDown={(event) => { event.preventDefault(); onPick(item.key) }}>
            <span className="excalidraw-picker-name">{item.name}</span>
            {item.detail ? <span className="excalidraw-picker-folder">{item.detail}</span> : null}
          </div>
        )) : <div className="excalidraw-picker-empty">{empty}</div>}
      </div>
    </div>
  )
}

/** Let the user choose one of `items` in a popover with a search field; the chosen key, or null when dismissed. */
export async function pickItem(api: ValleyPluginApi, items: PickerItem[], texts: { placeholder: string; empty: string; title?: string }): Promise<string | null> {
  const view = document.defaultView
  const target = { x: Math.round((view?.innerWidth ?? 800) / 2), y: Math.round((view?.innerHeight ?? 600) / 4) }
  let chosen: string | null = null
  await api.ui.openPopover((ctx) => <ItemPicker items={items} placeholder={texts.placeholder} empty={texts.empty} onPick={(key) => { chosen = key; ctx.close() }} />, target, { width: 440, ariaLabel: texts.title ?? uiText('excalidraw.picker.title'), className: 'excalidraw-picker-panel' })
  return chosen
}

/** Let the user choose a drawing (or another realm file, with `texts` for the search field); null when dismissed. */
export async function pickDrawing(api: ValleyPluginApi, drawings: string[], texts?: { placeholder: string; empty: string }): Promise<string | null> {
  return pickItem(api, drawings.map((path) => ({ key: path, name: baseName(path), detail: folderOf(path) })), { placeholder: texts?.placeholder ?? uiText('excalidraw.picker.placeholder'), empty: texts?.empty ?? uiText('excalidraw.picker.empty') })
}

const pathInput = (optional: boolean) => ({
  schema: { type: 'object', properties: { path: { type: 'string', minLength: 1 } }, ...(optional ? {} : { required: ['path'] }), additionalProperties: false },
  parse: (raw: unknown) => {
    const path = (raw as { path?: unknown } | undefined)?.path
    if (path === undefined && optional) return { path: undefined }
    if (typeof path !== 'string' || !isDrawingPath(path) || normalizeRelPathOpt(path) !== path) throw refused('Expected a realm-relative drawing path.', 'INVALID_INPUT')
    return { path }
  }
})
const embedOutput = { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' } }, required: ['path', 'text'], additionalProperties: false }

async function createAndOpen(api: ValleyPluginApi, placement: Placement) {
  const { relPath, baseline, content } = await createDrawingFile(api, defaultFolder(api))
  noteDrawingEdited(relPath)
  openDrawing(api, relPath, placement)
  return { value: { relPath }, revert: guardedCreatedFileRevert(api.realm, relPath, content, baseline, 'Create Excalidraw drawing') }
}

/** Create a drawing next to the active note (or in the drawing folder), embed it at the caret and open it to the right. */
export async function createAndEmbed(api: ValleyPluginApi, ctx: CommandContext) {
  const note = activeNote(api)
  const { relPath, baseline, content } = await createDrawingFile(api, drawingSettings(api).drawingFolder || folderOf(note))
  const revert = guardedCreatedFileRevert(api.realm, relPath, content, baseline, 'Create Excalidraw drawing')
  let text: string
  try { text = await insertEmbed(api, relPath) } catch (error) { await revert.run(ctx).catch(() => {}); throw error }
  noteDrawingEdited(relPath)
  openDrawing(api, relPath, 'right')
  return { value: { path: relPath, text }, revert }
}

export function registerEmbedCommands(api: ValleyPluginApi): () => void {
  const register = <I, O, E extends 'read' | 'write' | 'execute'>(command: PluginCommand<I, O, E> & { outputSchema: Record<string, unknown> }) => api.commands.register(command)
  const noteRevision = () => ({ note: api.getState().activePath })
  const created = { type: 'object', properties: { relPath: { type: 'string' } }, required: ['relPath'], additionalProperties: false }
  const offs = [
    register<void, { relPath: string }, 'write'>({ id: 'create-new-tab', label: 'Excalidraw: New drawing in a new tab', labelKey: 'excalidraw.command.createTab', sideEffect: 'write', outputSchema: created, revision: () => ({ folder: defaultFolder(api) }), preview: () => ({ action: 'create-drawing', folder: defaultFolder(api), open: 'tab' }), run: () => createAndOpen(api, 'tab') }),
    register<void, { relPath: string }, 'write'>({ id: 'create-right', label: 'Excalidraw: New drawing to the right', labelKey: 'excalidraw.command.createRight', sideEffect: 'write', outputSchema: created, revision: () => ({ folder: defaultFolder(api) }), preview: () => ({ action: 'create-drawing', folder: defaultFolder(api), open: 'right' }), run: () => createAndOpen(api, 'right') }),
    register<void, { path: string; text: string }, 'write'>({ id: 'create-embed', label: 'Excalidraw: New drawing embedded in the current note', labelKey: 'excalidraw.command.createEmbed', menu: { group: 'create', order: 11, label: 'New Drawing in Note', labelKey: 'menu.newDrawingEmbed' }, sideEffect: 'write', outputSchema: embedOutput, revision: noteRevision, preview: () => ({ action: 'create-and-embed-drawing', note: api.getState().activePath }), run: (_input, ctx) => createAndEmbed(api, ctx) }),
    register<{ path?: string }, { path: string; text: string }, 'write'>({
      id: 'embed', label: 'Excalidraw: Embed a drawing in the current note', labelKey: 'excalidraw.command.embed', sideEffect: 'write', outputSchema: embedOutput, input: pathInput(true), revision: noteRevision,
      preview: ({ path }) => ({ action: 'embed-drawing', note: api.getState().activePath, drawing: path ?? null }),
      run: async ({ path }) => {
        activeNote(api)
        const drawings = path ? null : await realmDrawings(api)
        if (drawings && !drawings.length) throw refused(uiText('excalidraw.picker.empty'), 'NOT_FOUND')
        const chosen = path ?? await pickDrawing(api, drawings!)
        if (!chosen) throw refused(uiText('excalidraw.picker.cancelled'), 'CANCELLED')
        return { value: { path: chosen, text: await insertEmbed(api, chosen) }, revert: null }
      }
    }),
    register<void, { path: string; text: string }, 'write'>({
      id: 'embed-last', label: 'Excalidraw: Embed the most recently edited drawing', labelKey: 'excalidraw.command.embedLast', sideEffect: 'write', outputSchema: embedOutput, revision: noteRevision,
      preview: () => ({ action: 'embed-last-drawing', note: api.getState().activePath }),
      run: async () => {
        activeNote(api)
        const path = await lastEditedDrawing(api)
        if (!path) throw refused(uiText('excalidraw.picker.empty'), 'NOT_FOUND')
        return { value: { path, text: await insertEmbed(api, path) }, revert: null }
      }
    }),
    register<{ path?: string }, { path: string; text: string }, 'execute'>({
      id: 'copy-embed-link', label: 'Excalidraw: Copy embed link of this drawing', labelKey: 'excalidraw.command.copyEmbed', sideEffect: 'execute', outputSchema: embedOutput, input: pathInput(true),
      run: async ({ path }) => {
        const target = path ?? api.getState().activePath
        if (!target || !isDrawingPath(target)) throw refused(uiText('excalidraw.embed.noDrawing'), 'NOT_FOUND')
        const text = embedLink(api, target)
        await api.ui.writeClipboardText(text)
        return { path: target, text }
      }
    }),
    // Both run the owner's commands through the bus, so undo, Guards and the audit apply as from the palette.
    api.interop.extensions.provide(NEW_TAB_ENTRY_V1, {
      id: 'excalidraw:create', label: 'New drawing', labelKey: 'excalidraw.newTab.create', icon: 'shapes', hotkeyCommand: 'create', defaultVisible: true,
      run: async (options) => { await api.commands.executeOwn(options?.newTab ? 'create-new-tab' : 'create') }
    }),
    api.interop.extensions.provide(FILE_TREE_CONTEXT_ITEM_V1, {
      id: 'excalidraw:new-drawing', label: 'New drawing', labelKey: 'excalidraw.newTab.create', icon: 'shapes', directories: true,
      run: async (path) => {
        const file = path ? await api.realm.fileInfo(path) : null
        await api.commands.executeOwn('create', { folder: file ? folderOf(path) : path })
      }
    })
  ]
  return () => { for (const off of offs.reverse()) off() }
}
