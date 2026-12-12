/**
 * Cmd/Ctrl+hover (or plain hover, as the settings choose) on a linked element of a drawing shows a card beside the
 * pointer: the linked note, drawing or file drawn by Valley's own preview, and the notes and drawings that link to it
 * in turn ("second-order links"). A web address shows the address; a link to a missing note says it will be created.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { React } from './runtime'
import { drawingBacklinks, type DrawingBacklink } from './DrawingPanel'
import { parseRealmLink, realmLinkDestination } from './links'
import { uiText } from './localization'
import { realmEmbedView } from './RealmEmbed'

export interface HoveredLink { href: string; elementId: string; clientX: number; clientY: number }
export interface LinkPreviewSettings { withoutKey: boolean; secondOrder: boolean }

export function linkPreviewSettings(pluginApi: Pick<ValleyPluginApi, 'settings'>): LinkPreviewSettings {
  let raw: Record<string, unknown> = {}
  try { raw = pluginApi.settings.get() ?? {} } catch { raw = {} }
  return { withoutKey: raw.linkPreviewWithoutKey === true, secondOrder: raw.secondOrderLinks !== false }
}

export type PreviewTarget = { kind: 'url'; href: string } | { kind: 'missing'; name: string } | { kind: 'file'; path: string; subpath?: string }

/** What a link shows in the card: a realm file (with its `#part`), a note to be created, or a web address. */
export function previewTarget(pluginApi: Pick<ValleyPluginApi, 'workspace'>, href: string, fromPath: string): PreviewTarget {
  const link = parseRealmLink(href)
  if (!link) return { kind: 'url', href: href.trim() }
  const destination = realmLinkDestination(pluginApi, link, fromPath)
  if ('missing' in destination) return { kind: 'missing', name: destination.missing }
  return { kind: 'file', path: destination.path, ...(link.fragment ? { subpath: `#${link.fragment}` } : {}) }
}

/** Show a hovered link after a short rest, and keep the card while the pointer moves onto it. */
export function useHoveredLink(delay = 350, linger = 300): { link: HoveredLink | null; hover(link: HoveredLink | null): void; keep(on: boolean): void; close(): void } {
  const [link, setLink] = React.useState<HoveredLink | null>(null)
  const timer = React.useRef<ReturnType<typeof setTimeout>>()
  const kept = React.useRef(false)
  React.useEffect(() => () => clearTimeout(timer.current), [])
  return React.useMemo(() => ({
    link,
    hover: (next: HoveredLink | null) => {
      clearTimeout(timer.current)
      if (next) timer.current = setTimeout(() => setLink(next), delay)
      else timer.current = setTimeout(() => { if (!kept.current) setLink(null) }, linger)
    },
    keep: (on: boolean) => { kept.current = on; if (!on) { clearTimeout(timer.current); timer.current = setTimeout(() => setLink(null), linger) } },
    close: () => { clearTimeout(timer.current); kept.current = false; setLink(null) }
  }), [link, delay, linger])
}

const name = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const WIDTH = 380, HEIGHT = 300

export const LinkPreviewCard: React.FC<{ pluginApi: ValleyPluginApi; fromPath: string; link: HoveredLink; secondOrder: boolean; onKeep(on: boolean): void; onClose(): void }> = ({ pluginApi, fromPath, link, secondOrder, onKeep, onClose }) => {
  const target = React.useMemo(() => previewTarget(pluginApi, link.href, fromPath), [pluginApi, link.href, fromPath])
  const [backlinks, setBacklinks] = React.useState<DrawingBacklink[] | null>(null)
  const filePath = target.kind === 'file' ? target.path : null
  React.useEffect(() => {
    setBacklinks(null)
    if (!filePath || !secondOrder) return
    let live = true
    void drawingBacklinks(pluginApi, filePath).then((found) => { if (live) setBacklinks(found.filter((entry) => entry.path !== fromPath)) }).catch(() => { if (live) setBacklinks([]) })
    return () => { live = false }
  }, [pluginApi, filePath, fromPath, secondOrder])
  // Escape, a press anywhere else, the drawing losing focus or the pointer leaving the drawing's frame close the card.
  React.useEffect(() => {
    const view = document.defaultView
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    const onDown = (event: PointerEvent) => { if (!(event.target as { closest?(selector: string): unknown } | null)?.closest?.('.excalidraw-link-preview')) onClose() }
    const onLeave = () => onKeep(false)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onDown, true)
    document.documentElement.addEventListener('mouseleave', onLeave)
    view?.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onDown, true)
      document.documentElement.removeEventListener('mouseleave', onLeave)
      view?.removeEventListener('blur', onClose)
    }
  }, [onClose, onKeep])
  const view = document.defaultView
  const width = Math.min(WIDTH, (view?.innerWidth ?? 1024) - 16)
  const left = Math.max(8, Math.min(link.clientX + 16, (view?.innerWidth ?? 1024) - width - 8))
  const below = link.clientY + 20 + HEIGHT + 120 <= (view?.innerHeight ?? 768)
  const style: React.CSSProperties = below ? { width, left, top: link.clientY + 20 } : { width, left, bottom: Math.max(8, (view?.innerHeight ?? 768) - link.clientY + 12) }
  const open = (path: string, event: React.MouseEvent) => { onClose(); pluginApi.workspace.openFile(path, undefined, { newTab: pluginApi.ui.hasModKey(event.nativeEvent) }) }
  return (
    <div className="excalidraw-link-preview" role="dialog" aria-label={uiText('excalidraw.linkPreview.label')} style={style} onPointerEnter={() => onKeep(true)} onPointerLeave={() => onKeep(false)}>
      {target.kind === 'url' && <div className="excalidraw-link-preview-head"><span className="excalidraw-link-preview-title">{target.href}</span><span className="excalidraw-link-preview-note">{uiText('excalidraw.linkPreview.web')}</span></div>}
      {target.kind === 'missing' && <div className="excalidraw-link-preview-head"><span className="excalidraw-link-preview-title">{target.name}</span><span className="excalidraw-link-preview-note">{uiText('excalidraw.linkPreview.missing')}</span></div>}
      {target.kind === 'file' && <>
        <button type="button" className="excalidraw-link-preview-head excalidraw-link-preview-open" title={target.path} onClick={(event) => open(target.path, event)}>
          <span className="excalidraw-link-preview-title">{name(target.path)}{target.subpath ?? ''}</span>
          <span className="excalidraw-link-preview-note">{target.path}</span>
        </button>
        <div className="excalidraw-link-preview-body" data-plugin-widget-layout="fill">{realmEmbedView(pluginApi, target.path, fromPath, target.subpath)}</div>
        {secondOrder && <div className="excalidraw-link-preview-links">
          <div className="excalidraw-link-preview-links-head">{backlinks === null ? uiText('excalidraw.linkPreview.loading') : uiText('excalidraw.linkPreview.linkedFrom', { count: backlinks.length })}</div>
          {backlinks?.slice(0, 12).map((entry) => <button type="button" key={entry.path} title={entry.path} onClick={(event) => open(entry.path, event)}>{entry.title}</button>)}
          {backlinks && backlinks.length > 12 && <div className="excalidraw-link-preview-note">{uiText('excalidraw.linkPreview.more', { count: backlinks.length - 12 })}</div>}
        </div>}
      </>}
    </div>
  )
}
