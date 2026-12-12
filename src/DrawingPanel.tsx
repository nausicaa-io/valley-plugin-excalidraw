import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { React } from './runtime'
import { readDrawing } from './commands'
import { drawingOutline, type DrawingOutline, type OutlineItem } from './drawingOutline'
import { drawingStats, type DrawingStats } from './drawingStats'
import { createLinkedNote, parseRealmLink, realmLinkDestination } from './links'
import { uiText } from './localization'
import { drawingSession, restoreDrawingView, subscribeDrawing } from './session'
import type { RawScene } from './island'

/** Refresh the panel at most this often while a drawing changes under the pointer. */
const PANEL_REFRESH_MS = 250
const BACKLINK_REFRESH_MS = 600

export interface DrawingBacklink { path: string; title: string }
interface PanelState { outline: DrawingOutline; stats: DrawingStats; background: string; selected: number; open: boolean }

function stateOf(scene: RawScene, selected: number, open: boolean): PanelState {
  const elements = scene.elements ?? []
  return { outline: drawingOutline(elements, scene.files ?? {}), stats: drawingStats(elements), background: String(scene.appState?.viewBackgroundColor ?? ''), selected, open }
}

/** Distinct notes and drawings linking to `path`, without the drawing itself. */
export async function drawingBacklinks(pluginApi: Pick<ValleyPluginApi, 'documents'>, path: string): Promise<DrawingBacklink[]> {
  const links = await pluginApi.documents.links(path)
  const seen = new Map<string, DrawingBacklink>()
  for (const link of links.backlinks) if (link.target.kind === 'file' && link.target.path !== path && !seen.has(link.target.path)) seen.set(link.target.path, { path: link.target.path, title: link.title || link.target.path })
  return [...seen.values()].sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path))
}

/** Open a drawing element's link: a realm link in Valley (creating a missing note like a click on the canvas), else through the link handlers. */
export function openElementLink(pluginApi: ValleyPluginApi, href: string, fromPath: string): void {
  const link = parseRealmLink(href)
  if (!link) { void pluginApi.links.open(href); return }
  const destination = realmLinkDestination(pluginApi, link, fromPath)
  if ('missing' in destination) void createLinkedNote(pluginApi, destination.missing, fromPath).then((path) => pluginApi.workspace.openFile(path))
  else pluginApi.workspace.openFile(destination.path, destination.anchor)
}

/** Select and show elements in the open drawing, or open the drawing with them selected. */
export function revealInDrawing(pluginApi: ValleyPluginApi, path: string, ids: string[], options?: { newTab: true }): void {
  const session = options ? undefined : drawingSession(path)
  try { if (session?.reveal?.(ids)) return } catch { /* The view closed meanwhile: open it again below. */ }
  if (ids.length) restoreDrawingView(path, { selectedIds: ids })
  if (options) pluginApi.workspace.openFile(path, undefined, options)
  else pluginApi.workspace.openFile(path)
}

function Group({ title, count, children }: { title: string; count?: number; children: React.ReactNode }): React.ReactElement {
  return <section className="props-backlink-group"><h3><span>{title}</span>{count !== undefined && <span>{count}</span>}</h3>{children}</section>
}
function Row({ label, detail, onClick, testId }: { label: string; detail?: string; onClick?: () => void; testId?: string }): React.ReactElement {
  return <button type="button" className={`props-backlink-row${onClick ? '' : ' props-backlink-row-static'}`} data-testid={testId} onClick={onClick} disabled={!onClick}>
    <span className="props-backlink-head" title={label}><span className="props-backlink-path">{label}</span></span>
    {detail && <span title={detail} style={{ overflow: 'hidden', color: 'var(--text-secondary)', fontSize: 'var(--smaller-font-size)', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{detail}</span>}
  </button>
}

/** The Excalidraw tab beside Info: outline, links, backlinks, images, figures and export for the drawing in view. */
export function DrawingPanel({ path, pluginApi }: { path: string; pluginApi: ValleyPluginApi }): React.ReactElement {
  const [state, setState] = React.useState<PanelState | null>(null)
  const [error, setError] = React.useState('')
  const [backlinks, setBacklinks] = React.useState<DrawingBacklink[] | null>(null)
  React.useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined, lastRevision = '', reading = false
    const refresh = () => {
      timer = undefined
      if (disposed) return
      const session = drawingSession(path)
      let current: ReturnType<NonNullable<typeof session>['get']> | undefined
      try { current = session?.get() } catch { current = undefined }
      if (current) {
        const selected = current.view.selectedIds.length
        if (current.revision === lastRevision) { setState((previous) => !previous || previous.selected === selected ? previous : { ...previous, selected }); return }
        lastRevision = current.revision
        setState(stateOf(current.scene, selected, true)); setError('')
        return
      }
      if (reading) return
      reading = true; lastRevision = ''
      void readDrawing(pluginApi, path).then((drawing) => { if (!disposed) { setState(stateOf(drawing.scene, drawing.view?.selectedIds.length ?? 0, false)); setError('') } })
        .catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)) })
        .finally(() => { reading = false })
    }
    const schedule = () => { if (!timer && !disposed) timer = setTimeout(refresh, PANEL_REFRESH_MS) }
    refresh()
    const off = subscribeDrawing(schedule)
    const offFile = pluginApi.realm.onChanged((info) => { if ((info as { path?: string }).path === path && !drawingSession(path)) schedule() })
    return () => { disposed = true; clearTimeout(timer); off(); offFile() }
  }, [path, pluginApi])
  React.useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined
    const load = () => { void drawingBacklinks(pluginApi, path).then((links) => { if (!disposed) setBacklinks(links) }).catch(() => { if (!disposed) setBacklinks([]) }) }
    load()
    const off = pluginApi.realm.onChanged(() => { clearTimeout(timer); timer = setTimeout(load, BACKLINK_REFRESH_MS) })
    return () => { disposed = true; clearTimeout(timer); off() }
  }, [path, pluginApi])
  if (error && !state) return <div className="right-panel-body props-info"><p role="alert" className="props-info-hint">{error}</p></div>
  if (!state) return <div className="right-panel-body props-info" aria-busy="true" />
  const reveal = (item: OutlineItem) => () => revealInDrawing(pluginApi, path, [item.id])
  const { outline, stats } = state
  const facts: [string, string, string][] = [
    ['elements', uiText('excalidraw.property.elements'), stats.elements.toLocaleString(pluginApi.ui.language())],
    ['selected', uiText('excalidraw.property.selected'), String(state.selected)],
    ['words', uiText('excalidraw.details.item.words'), stats.words.toLocaleString(pluginApi.ui.language())],
    ['frames', uiText('excalidraw.details.item.frames'), String(stats.frames)],
    ['images', uiText('excalidraw.details.item.images'), String(stats.images)],
    ['background', uiText('excalidraw.property.background'), state.background]
  ]
  const untitled = (index: number) => uiText('excalidraw.panel.frame', { number: index + 1 })
  const empty = !outline.frames.length && !outline.loose.length
  return <div className="right-panel-body props-info props-backlinks excalidraw-panel" data-testid="excalidraw-panel">
    <Group title={uiText('excalidraw.panel.outline')} count={outline.frames.length + outline.loose.length}>
      {empty && <p className="props-info-hint">{uiText('excalidraw.panel.outline.empty')}</p>}
      {outline.frames.map((frame, index) => <div key={frame.id} className="excalidraw-panel-frame">
        <Row label={frame.named ? frame.label : untitled(index)} detail={uiText(frame.items.length === 1 ? 'excalidraw.panel.texts_one' : 'excalidraw.panel.texts', { count: frame.items.length })} onClick={reveal(frame)} testId={`excalidraw-outline-${frame.id}`} />
        {frame.items.map((item) => <div key={item.id} className="excalidraw-panel-nested" style={{ paddingLeft: 16 }}><Row label={item.label} onClick={reveal(item)} testId={`excalidraw-outline-${item.id}`} /></div>)}
      </div>)}
      {outline.loose.map((item) => <Row key={item.id} label={item.label} onClick={reveal(item)} testId={`excalidraw-outline-${item.id}`} />)}
    </Group>
    <Group title={uiText('excalidraw.panel.links')} count={outline.links.length}>
      {!outline.links.length && <p className="props-info-hint">{uiText('excalidraw.panel.links.empty')}</p>}
      {outline.links.map((item) => <div key={item.id} className="excalidraw-panel-link">
        <Row label={item.label} detail={item.label === item.link ? undefined : item.link} onClick={() => openElementLink(pluginApi, item.link, path)} testId={`excalidraw-link-${item.id}`} />
        <div className="props-info-actions"><button type="button" onClick={reveal(item)}>{uiText('excalidraw.panel.show')}</button></div>
      </div>)}
    </Group>
    <Group title={uiText('excalidraw.details.item.backlinks')} count={backlinks?.length}>
      {backlinks && !backlinks.length && <p className="props-info-hint">{uiText('excalidraw.panel.backlinks.empty')}</p>}
      {backlinks?.map((link) => <Row key={link.path} label={link.title} detail={link.path} onClick={() => pluginApi.workspace.openFile(link.path)} testId={`excalidraw-backlink-${link.path}`} />)}
    </Group>
    {outline.images.length > 0 && <Group title={uiText('excalidraw.details.item.images')} count={outline.images.length}>
      {outline.images.map((image, index) => <div key={image.id}>
        <Row label={image.label || uiText('excalidraw.panel.image', { number: index + 1 })} detail={image.realmFile ?? image.mimeType} onClick={reveal(image)} testId={`excalidraw-image-${image.id}`} />
        {image.realmFile && <div className="props-info-actions"><button type="button" onClick={() => pluginApi.workspace.openFile(image.realmFile!)}>{uiText('excalidraw.panel.openFile')}</button></div>}
      </div>)}
    </Group>}
    <Group title={uiText('excalidraw.panel.figures')}>
      <dl className="props-info-table">{facts.map(([id, label, value]) => <div className="props-info-row" key={id}><dt className="props-info-key">{label}</dt><dd className="props-info-value">{value}</dd></div>)}</dl>
    </Group>
    <div className="props-info-actions">
      {state.open && <button type="button" data-testid="excalidraw-panel-export" onClick={() => drawingSession(path)?.exportDialog?.()}>{uiText('excalidraw.panel.export')}</button>}
      {!state.open && <button type="button" onClick={() => pluginApi.workspace.openFile(path)}>{uiText('excalidraw.panel.open')}</button>}
    </div>
  </div>
}
