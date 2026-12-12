import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { React } from './runtime'
import { readDrawing } from './commands'
import { drawingOutline, type DrawingOutline, type OutlineItem } from './drawingOutline'
import { drawingStats, type DrawingStats } from './drawingStats'
import { createLinkedNote, parseRealmLink, realmLinkDestination } from './links'
import { uiText } from './localization'
import { drawingSession, restoreDrawingView, subscribeDrawing } from './session'
import type { RawScene } from './island'
import { DRAWING_FRONTMATTER_KEY, frontmatterKeyProblem, frontmatterProperties, isMarkdownDrawingPath, setFrontmatterProperty, type FrontmatterProperty } from './markdownDrawing'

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

/**
 * Change a Markdown drawing's frontmatter. An open drawing saves the edit together with what is on its canvas, so
 * neither unsaved strokes nor the edit get lost; a closed one is changed on disk, refused if the file changed meanwhile.
 */
export async function updateDrawingFrontmatter(pluginApi: Pick<ValleyPluginApi, 'realm'>, path: string, edit: (content: string) => string): Promise<void> {
  const session = drawingSession(path)
  if (session?.frontmatter) return session.frontmatter(edit)
  const file = await pluginApi.realm.readFileBaseline(path)
  if (!file?.baseline) throw new Error(uiText('excalidraw.error.missing'))
  const result = await pluginApi.realm.writeFileGuarded(path, edit(file.content), file.baseline)
  if (!result.ok) throw new Error(uiText(result.reason === 'conflict' ? 'excalidraw.error.conflict' : 'excalidraw.error.save'))
}

// The panel draws in the plugin's frame, beyond the host stylesheet: these rules give its rows the look of the host's Properties.
const PROPERTY_CSS = `
.excalidraw-property-row { display: grid; grid-template-columns: minmax(74px, min(var(--excalidraw-key-width, 32%), 45%)) minmax(0, 1fr) 18px; align-items: start; gap: var(--space-2, 8px); padding: 5px var(--space-2, 8px) 5px calc(var(--space-3, 12px) - var(--space-1, 4px)); border-bottom: 1px solid var(--border-light); }
.excalidraw-property-row:hover { background: var(--hover-bg); }
.excalidraw-property-row input, .excalidraw-property-row textarea { min-width: 0; width: 100%; box-sizing: border-box; margin: 0; border: none; border-radius: var(--radius-sm, 4px); background: transparent; font: inherit; font-size: var(--smaller-font-size); line-height: 18px; outline: none; padding: 0 var(--space-1, 4px); }
.excalidraw-property-row input { height: 18px; color: var(--text-tertiary); font-weight: var(--font-medium, 500); }
.excalidraw-property-row textarea { min-height: 18px; max-height: 96px; color: var(--title-color, var(--text-color)); resize: none; overflow: auto; }
.excalidraw-property-row input:focus, .excalidraw-property-row textarea:focus { background: var(--hover-bg); }
.excalidraw-property-row input:disabled, .excalidraw-property-row textarea:disabled { cursor: default; color: var(--text-tertiary); }
.excalidraw-property-row input::placeholder, .excalidraw-property-row textarea::placeholder { color: var(--text-tertiary); font-style: italic; }
.excalidraw-property-remove { border: 0; background: none; color: var(--text-tertiary); cursor: pointer; padding: 0; line-height: 18px; visibility: hidden; }
.excalidraw-property-row:hover .excalidraw-property-remove, .excalidraw-property-remove:focus-visible { visibility: visible; }
.excalidraw-property-remove:hover { color: var(--text-color); }
.excalidraw-property-error { margin: var(--space-2, 8px) var(--space-1, 4px); color: var(--negative-color); font-size: var(--small-font-size); }
`

const KEY_PROBLEMS = { empty: 'excalidraw.properties.error.empty', invalid: 'excalidraw.properties.error.invalid', taken: 'excalidraw.properties.error.taken' } as const

function PropertyRow({ property, onSave, onRemove, autoFocus }: { property: FrontmatterProperty; onSave: (next: FrontmatterProperty) => Promise<boolean>; onRemove?: () => void; autoFocus?: boolean }): React.ReactElement {
  const [key, setKey] = React.useState(property.key)
  const [value, setValue] = React.useState(property.value)
  const cancelled = React.useRef(false)
  React.useEffect(() => { setKey(property.key); setValue(property.value) }, [property.key, property.value])
  const fixed = property.key === DRAWING_FRONTMATTER_KEY
  // Moving between a row's name and value is one edit: it is saved when the focus leaves the row.
  // The panel draws into the host's document, whose nodes are not this frame's `Node`s: compare by containment only.
  const leave = (event: React.FocusEvent<HTMLElement>): void => { const next = event.relatedTarget as Node | null; if (!(next && event.currentTarget.parentElement?.contains(next))) commit() }
  const commit = (): void => {
    if (cancelled.current) { cancelled.current = false; setKey(property.key); setValue(property.value); return }
    if (key.trim() === property.key && value.trim() === property.value.trim()) return
    void onSave({ key: key.trim(), value }).then((ok) => { if (!ok) { setKey(property.key); setValue(property.value) } })
  }
  const keys = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur() }
    if (event.key === 'Escape') { cancelled.current = true; event.currentTarget.blur() }
  }
  return <div className="excalidraw-property-row" data-testid={`excalidraw-property-${property.key || 'new'}`}>
    <input className="property-key-input" aria-label={uiText('excalidraw.properties.name')} title={key || undefined} value={key} disabled={fixed} autoFocus={autoFocus} placeholder={uiText('excalidraw.properties.name')} onChange={(event) => setKey(event.target.value)} onBlur={leave} onKeyDown={keys} />
    <textarea className="property-value-input" aria-label={uiText('excalidraw.properties.value', { name: property.key || key })} value={value} disabled={fixed} rows={Math.max(1, value.split('\n').length)} placeholder={uiText('excalidraw.properties.valuePlaceholder')} onChange={(event) => setValue(event.target.value)} onBlur={leave} onKeyDown={keys} />
    {onRemove && !fixed && <button type="button" className="excalidraw-property-remove" aria-label={uiText('excalidraw.properties.remove', { name: property.key })} title={uiText('excalidraw.properties.remove', { name: property.key })} onClick={onRemove}>×</button>}
  </div>
}

/** The frontmatter of a Markdown drawing, editable: each property's name and value, plus adding and removing. */
function FrontmatterGroup({ path, pluginApi }: { path: string; pluginApi: ValleyPluginApi }): React.ReactElement {
  const [content, setContent] = React.useState<string | null>(null)
  const [adding, setAdding] = React.useState(false)
  const [problem, setProblem] = React.useState('')
  React.useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined
    const load = () => { void pluginApi.realm.readFileBaseline(path).then((file) => { if (!disposed) setContent(file?.content ?? '') }).catch(() => { if (!disposed) setContent('') }) }
    load()
    const off = pluginApi.realm.onChanged((info) => {
      if (info.full || info.changes.some((change) => change.relPath === path)) { clearTimeout(timer); timer = setTimeout(load, PANEL_REFRESH_MS) }
    })
    return () => { disposed = true; clearTimeout(timer); off() }
  }, [path, pluginApi])
  if (content === null) return <Group title={uiText('excalidraw.properties.title')}><p className="props-info-hint" aria-busy="true" /></Group>
  const properties = frontmatterProperties(content)
  const change = async (key: string, next: FrontmatterProperty | null): Promise<boolean> => {
    if (next) {
      const reason = frontmatterKeyProblem(content, next.key, key || undefined)
      if (reason) { setProblem(uiText(KEY_PROBLEMS[reason], { name: next.key.trim() })); return false }
    }
    setProblem('')
    try {
      await updateDrawingFrontmatter(pluginApi, path, (current) => setFrontmatterProperty(current, key, next))
      const file = await pluginApi.realm.readFileBaseline(path)
      if (file) setContent(file.content)
      return true
    } catch (reason) { setProblem(reason instanceof Error ? reason.message : String(reason)); return false }
  }
  return <Group title={uiText('excalidraw.properties.title')} count={properties.length}>
    <style>{PROPERTY_CSS}</style>
    {/* The name column fits the longest name (up to 45 % of the panel); a longer one shows whole in its tooltip. */}
    <div data-testid="excalidraw-properties" style={{ '--excalidraw-key-width': `calc(${Math.max(0, ...properties.map((property) => property.key.length))}ch + 10px)` } as React.CSSProperties}>
      {!properties.length && !adding && <p className="props-info-hint">{uiText('excalidraw.properties.empty')}</p>}
      {properties.map((property) => <PropertyRow key={property.key} property={property} onSave={(next) => change(property.key, next)} onRemove={() => void change(property.key, null)} />)}
      {adding && <PropertyRow property={{ key: '', value: '' }} autoFocus onSave={async (next) => { const ok = await change('', next); if (ok) setAdding(false); return ok }} onRemove={() => setAdding(false)} />}
    </div>
    {problem && <p className="excalidraw-property-error" role="alert">{problem}</p>}
    <div className="props-info-actions"><button type="button" data-testid="excalidraw-property-add" onClick={() => { setProblem(''); setAdding(true) }}>{uiText('excalidraw.properties.add')}</button></div>
  </Group>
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
    {isMarkdownDrawingPath(path) && <FrontmatterGroup path={path} pluginApi={pluginApi} />}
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
