/**
 * Realm links on drawing elements: `[[Note]]`, `[[Note#Heading]]`, `[[Note#^block]]`, `[[Drawing#^elementId]]`,
 * `[[#^elementId]]` (this drawing), `[[Note|shown text]]` and bare realm paths. A target that does not exist yet
 * becomes a new note, as an unresolved link in a note does.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import type { JumpAnchor } from '@valley/plugin-sdk/types'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import { uiText } from './localization'

export interface RealmLink { target: string; fragment: string | null }

/** The realm link in an element's link text, or null for an external address (http, mailto, …) or nothing. */
export function parseRealmLink(href: string): RealmLink | null {
  const trimmed = href.trim()
  if (!trimmed) return null
  const wikilink = /^!?\[\[([^\]]+)\]\]$/.exec(trimmed)
  if (!wikilink && /^[a-z][\w+.-]*:/i.test(trimmed)) return null
  const body = (wikilink ? wikilink[1].split('|')[0] : trimmed).trim()
  const hash = body.indexOf('#')
  const target = (hash < 0 ? body : body.slice(0, hash)).trim()
  const fragment = hash < 0 ? null : body.slice(hash + 1).trim() || null
  return target || fragment ? { target, fragment } : null
}

/** How a link fragment travels to the file view: the same anchor a note link sends (`#^id` as heading `^id`). */
export const fragmentAnchor = (fragment: string | null): JumpAnchor | undefined => fragment ? { type: 'markdown-heading', heading: fragment } : undefined

export type LinkDestination = { path: string; anchor?: JumpAnchor } | { missing: string }

export function realmLinkDestination(api: Pick<ValleyPluginApi, 'workspace'>, link: RealmLink, fromPath: string): LinkDestination {
  if (!link.target) return { path: fromPath, anchor: fragmentAnchor(link.fragment) }
  const path = api.workspace.resolveWikilink(link.target)
  const normalized = path ? normalizeRelPathOpt(path) : null
  return normalized ? { path: normalized, anchor: fragmentAnchor(link.fragment) } : { missing: link.target }
}

const folderOf = (path: string): string => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

/** Create the note an unresolved link names: beside the drawing unless the link gives a folder; `.md` unless it gives an extension. */
export async function createLinkedNote(api: Pick<ValleyPluginApi, 'realm'>, target: string, fromPath: string): Promise<string> {
  const clean = target.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  const base = clean.split('/').pop() ?? clean
  const named = /\.[^./]+$/.test(base) ? clean : `${clean}.md`
  const folder = clean.includes('/') ? '' : folderOf(fromPath)
  const path = normalizeRelPathOpt(folder ? `${folder}/${named}` : named)
  if (!path || /[<>:"|?*\u0000-\u001f]/.test(base)) throw new Error(uiText('excalidraw.link.invalidName', { name: target }))
  const written = await api.realm.writeFileGuarded(path, '', null)
  // Created meanwhile (by a sync or another window): open what is there.
  if (!written.ok && written.reason !== 'conflict') throw new Error(uiText('excalidraw.link.createFailed', { path }))
  return path
}
