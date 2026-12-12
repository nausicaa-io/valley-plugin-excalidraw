/**
 * Forms and pickers opened from the palette appear over the drawing they act on: at the pointer when it is over the
 * drawing, else centred near the drawing's top edge, never in a corner of the window.
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { drawingSession } from './session'
import { isDrawingPath } from './formats'

type PopoverTarget = Parameters<ValleyPluginApi['ui']['openPopover']>[1]

/** A 1×1 marker in the drawing's document for a popover `width` wide; the caller removes it. */
export function popoverAnchor(host: HTMLElement, pointer: { x: number; y: number } | null, width: number): HTMLElement {
  const doc = host.ownerDocument, box = host.getBoundingClientRect()
  const inside = !!pointer && pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom
  const left = Math.max(box.left, Math.min(box.right - width, box.left + (box.width - width) / 2))
  const x = inside ? pointer!.x : left, y = inside ? pointer!.y : box.top + Math.min(96, box.height / 4)
  const marker = doc.createElement('div')
  marker.className = 'excalidraw-popover-anchor'
  marker.setAttribute('aria-hidden', 'true')
  Object.assign(marker.style, { position: 'fixed', left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: '1px', height: '1px', pointerEvents: 'none' })
  doc.body.appendChild(marker)
  return marker
}

/** Open a popover `width` wide over the active drawing, or near the top of the window when no drawing is open. */
export async function openAtDrawing<T>(api: ValleyPluginApi, width: number, open: (target: PopoverTarget) => Promise<T>): Promise<T> {
  const path = api.getState().activePath
  let marker: HTMLElement | null = null
  try { marker = path && isDrawingPath(path) ? drawingSession(path)?.popoverAnchor?.(width) ?? null : null } catch { marker = null }
  const view = document.defaultView
  const fallback = { x: Math.max(0, Math.round(((view?.innerWidth ?? 800) - width) / 2)), y: Math.round((view?.innerHeight ?? 600) / 5) }
  try { return await open(marker ? { anchor: marker, align: 'start', gap: 0 } : fallback) } finally { marker?.remove() }
}
