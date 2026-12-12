import type { DatasetRecord as DataRecord, SearchResultAction, ValleyPluginApi } from '@valley/plugin-sdk'
import { isDrawingPath, readScene } from './formats'
import { listRealmEntries } from './realmIndex'
import { revealInDrawing } from './DrawingPanel'

export const DRAWING_TEXT_DATASET = 'drawing_text'
export const DRAWING_FILES_DATASET = 'drawing_files'
export const DRAWING_TEXT_CARD = 'drawing-text'
const MAX_TEXT = 20_000
const MAX_RECORDS = 5_000
const PAGE = 1_000

export interface DrawingTextRecord { path: string; elementId: string; position: number; kind: 'text' | 'frame' | 'link'; text: string; frame: string | null }

type Element = { id?: unknown; type?: unknown; isDeleted?: unknown; text?: unknown; originalText?: unknown; name?: unknown; link?: unknown; frameId?: unknown; containerId?: unknown }

/** What search finds in a drawing: each text (whole, as typed), each named frame and each element link, with the frame it sits in. */
export function drawingTextRecords(path: string, elements: readonly unknown[]): DrawingTextRecord[] {
  const live = elements.filter((value): value is Element => !!value && typeof value === 'object' && typeof (value as Element).id === 'string' && (value as Element).isDeleted !== true)
  const byId = new Map(live.map((element) => [element.id as string, element]))
  const frameName = (element: Element): string | null => {
    const container = typeof element.containerId === 'string' ? byId.get(element.containerId) : undefined
    const id = typeof element.frameId === 'string' ? element.frameId : typeof container?.frameId === 'string' ? container.frameId : null
    const frame = id ? byId.get(id) : undefined
    return typeof frame?.name === 'string' && frame.name.trim() ? frame.name.trim() : null
  }
  const records: DrawingTextRecord[] = []
  const add = (element: Element, kind: DrawingTextRecord['kind'], value: unknown, frame: string | null): void => {
    const text = typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : ''
    if (text && records.length < MAX_RECORDS) records.push({ path, elementId: `${element.id as string}${kind === 'link' ? '#link' : ''}`, position: records.length, kind, text, frame })
  }
  for (const element of live) {
    if (element.type === 'frame' || element.type === 'magicframe') add(element, 'frame', element.name, null)
    else if (element.type === 'text') add(element, 'text', typeof element.originalText === 'string' ? element.originalText : element.text, frameName(element))
    if (typeof element.link === 'string') add(element, 'link', element.link, frameName(element))
  }
  return records
}

/** The element a search hit names: a link record carries `#link` after the element id. */
export function hitElementId(record: { elementId?: unknown }): string {
  return typeof record.elementId === 'string' ? record.elementId.replace(/#link$/, '') : ''
}

export function createDrawingSearchAction(pluginApi: ValleyPluginApi): SearchResultAction {
  return {
    cardKind: DRAWING_TEXT_CARD,
    async open(record, context) {
      const path = typeof record.path === 'string' ? record.path : context.path
      if (!path || !isDrawingPath(path) || !(await pluginApi.realm.fileInfo(path))) return false
      const id = hitElementId(record)
      revealInDrawing(pluginApi, path, id ? [id] : [], context.newTab ? { newTab: true } : undefined)
      return true
    }
  }
}

/**
 * Keeps the drawing text dataset in step with the realm: on start it reads each drawing whose modification time changed since
 * it was last read (and forgets drawings that are gone), then re-reads the drawings a realm change names. Work runs one step
 * at a time, so a burst of saves costs one read per drawing.
 */
// The drawings the search index holds, for Settings → Metadata; null until the first full read.
let indexedPaths: Set<string> | null = null
export function indexedDrawingCount(): number | null { return indexedPaths?.size ?? null }

export function startDrawingSearch(pluginApi: ValleyPluginApi, options: { startDelay?: number; changeDelay?: number } = {}): () => void {
  const files = pluginApi.data.dataset(DRAWING_FILES_DATASET), texts = pluginApi.data.dataset(DRAWING_TEXT_DATASET)
  let disposed = false, chain: Promise<void> = Promise.resolve(), full = false
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const queue = (task: () => Promise<void>): void => { chain = chain.then(() => disposed ? undefined : task()).catch((error: unknown) => console.warn('Excalidraw: the drawing search index skipped a step', error)) }
  const readAll = async (dataset: typeof files, where?: Record<string, string>): Promise<DataRecord[]> => {
    const rows: DataRecord[] = []
    let cursor: string | undefined
    do { const page = await dataset.query({ limit: PAGE, cursor, ...(where ? { where } : {}) }); rows.push(...page.rows as DataRecord[]); cursor = page.cursor } while (cursor && !disposed)
    return rows
  }
  const forget = async (path: string): Promise<void> => {
    const keys = (await readAll(texts, { path })).map((row) => ({ path, elementId: row.elementId as string }))
    await pluginApi.data.transaction([
      ...(keys.length ? [{ dataset: DRAWING_TEXT_DATASET, operation: 'delete-many' as const, keys }] : []),
      { dataset: DRAWING_FILES_DATASET, operation: 'delete-many', keys: [{ path }] }])
    indexedPaths?.delete(path)
  }
  const index = async (path: string, mtimeMs: number): Promise<void> => {
    const file = await pluginApi.realm.readFileBaseline(path)
    if (disposed) return
    if (!file?.baseline) return forget(path)
    let records: DrawingTextRecord[]
    try { records = drawingTextRecords(path, (await readScene(path, file.content, document, pluginApi)).elements ?? []) } catch { records = [] }
    if (disposed) return
    const previous = (await readAll(texts, { path })).map((row) => ({ path, elementId: row.elementId as string }))
    await pluginApi.data.transaction([
      ...(previous.length ? [{ dataset: DRAWING_TEXT_DATASET, operation: 'delete-many' as const, keys: previous }] : []),
      { dataset: DRAWING_FILES_DATASET, operation: 'upsert', values: { path, mtimeMs } },
      ...(records.length ? [{ dataset: DRAWING_TEXT_DATASET, operation: 'insert' as const, values: records as unknown as DataRecord[] }] : [])])
    indexedPaths?.add(path)
  }
  const syncAll = async (): Promise<void> => {
    const [entries, known] = await Promise.all([listRealmEntries(pluginApi, '', isDrawingPath, 20_000, true), readAll(files)])
    const seen = new Map(known.map((row) => [row.path as string, Number(row.mtimeMs)]))
    indexedPaths = new Set(seen.keys())
    for (const entry of entries) {
      if (disposed) return
      if (seen.get(entry.relPath) !== entry.mtimeMs) await index(entry.relPath, entry.mtimeMs)
      seen.delete(entry.relPath)
    }
    for (const path of seen.keys()) { if (disposed) return; await forget(path) }
  }
  const syncPaths = async (paths: string[]): Promise<void> => {
    for (const path of paths) {
      if (disposed) return
      const info = await pluginApi.realm.fileInfo(path)
      if (info) await index(path, info.mtimeMs)
      else await forget(path)
    }
  }
  const flush = (): void => {
    timer = undefined
    if (full) { full = false; pending.clear(); queue(syncAll); return }
    const paths = [...pending]; pending.clear()
    if (paths.length) queue(() => syncPaths(paths))
  }
  const off = pluginApi.realm.onChanged((info) => {
    if (disposed) return
    if (info.full) full = true
    for (const change of info.changes ?? []) {
      if (isDrawingPath(change.relPath)) pending.add(change.relPath)
      else if (change.kind === 'unlinkDir' || change.kind === 'addDir') full = true
    }
    if ((full || pending.size) && !timer) timer = setTimeout(flush, options.changeDelay ?? 1_000)
  })
  full = true
  timer = setTimeout(flush, options.startDelay ?? 4_000)
  return () => { disposed = true; indexedPaths = null; clearTimeout(timer); off() }
}
