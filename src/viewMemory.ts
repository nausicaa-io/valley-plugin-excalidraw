/**
 * Where each drawing was last looked at (scroll and zoom), kept in the plugin's own data folder so drawing files
 * do not change when the user only pans or zooms. A drawing without a remembered view opens fitted to its content.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'

export interface RememberedView { scrollX: number; scrollY: number; zoom: number }
type Entry = RememberedView & { at: number }
type Store = { views: Map<string, Entry>; loaded: Promise<void> | null; dirty: Set<string>; timer: ReturnType<typeof setTimeout> | null; writing: Promise<void> | null }

export const VIEWS_FILE = 'views.json'
export const VIEW_LIMIT = 500
export const VIEW_SAVE_DELAY = 1500

const stores = new WeakMap<object, Store>()
const store = (api: Pick<ValleyPluginApi, 'data'>): Store => {
  let found = stores.get(api)
  if (!found) { found = { views: new Map(), loaded: null, dirty: new Set(), timer: null, writing: null }; stores.set(api, found) }
  return found
}

const finite = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
function parse(content: string | null | undefined): Map<string, Entry> {
  const views = new Map<string, Entry>()
  if (!content) return views
  try {
    const raw = JSON.parse(content) as { views?: Record<string, unknown> }
    for (const [path, value] of Object.entries(raw?.views ?? {})) {
      const view = value as Partial<Entry>
      if (finite(view.scrollX, -1e9, 1e9) && finite(view.scrollY, -1e9, 1e9) && finite(view.zoom, 0.1, 30)) views.set(path, { scrollX: view.scrollX, scrollY: view.scrollY, zoom: view.zoom, at: finite(view.at, 0, 1e15) ? view.at : 0 })
    }
  } catch { /* an unreadable file starts over */ }
  return views
}
const serialize = (views: Map<string, Entry>): string => JSON.stringify({ version: 1, views: Object.fromEntries([...views].sort((left, right) => right[1].at - left[1].at).slice(0, VIEW_LIMIT)) }, null, 1) + '\n'

function load(api: Pick<ValleyPluginApi, 'data'>): Promise<void> {
  const current = store(api)
  current.loaded ??= api.data.files.readText(VIEWS_FILE).then((content) => {
    for (const [path, view] of parse(content)) if (!current.views.has(path)) current.views.set(path, view)
  }).catch(() => {})
  return current.loaded
}

export async function rememberedView(api: Pick<ValleyPluginApi, 'data'>, path: string): Promise<RememberedView | null> {
  await load(api)
  const view = store(api).views.get(path)
  return view ? { scrollX: view.scrollX, scrollY: view.scrollY, zoom: view.zoom } : null
}

/** Write the changed views, merging with what another window may have saved meanwhile. */
export async function flushViews(api: Pick<ValleyPluginApi, 'data'>): Promise<void> {
  const current = store(api)
  if (current.timer) { clearTimeout(current.timer); current.timer = null }
  await current.writing
  if (!current.dirty.size) return
  const changed = new Map([...current.dirty].flatMap((path) => { const view = current.views.get(path); return view ? [[path, view] as const] : [] }))
  current.dirty.clear()
  current.writing = (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const file = await api.data.files.readTextBaseline(VIEWS_FILE)
      const merged = parse(file?.content)
      for (const [path, view] of changed) if ((merged.get(path)?.at ?? -1) <= view.at) merged.set(path, view)
      const result = await api.data.files.writeTextGuarded(VIEWS_FILE, serialize(merged), file?.baseline ?? null)
      if (result.ok) { for (const [path, view] of merged) if ((current.views.get(path)?.at ?? -1) < view.at) current.views.set(path, view); return }
      if (result.reason !== 'conflict') return
    }
  })().catch(() => {}).finally(() => { current.writing = null })
  await current.writing
}

export function rememberView(api: Pick<ValleyPluginApi, 'data'>, path: string, view: RememberedView): void {
  if (!finite(view.scrollX, -1e9, 1e9) || !finite(view.scrollY, -1e9, 1e9) || !finite(view.zoom, 0.1, 30)) return
  const current = store(api)
  current.views.set(path, { ...view, at: Date.now() })
  current.dirty.add(path)
  if (current.timer) clearTimeout(current.timer)
  current.timer = setTimeout(() => { current.timer = null; void flushViews(api) }, VIEW_SAVE_DELAY)
}

export function forgetViewMemory(api: object): void {
  const current = stores.get(api)
  if (current?.timer) clearTimeout(current.timer)
  stores.delete(api)
}
