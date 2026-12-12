// The three drawing tools Valley adds on top of the stock editor: sticky notes (N), bucket fill (B) and turning a
// freehand stroke into the shape it resembles (Shift+X). Pure geometry, so the island only wires keys and clicks to it.

import { displayLine, type TextDisplay } from './textDisplay'

export type ToolElement = {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  angle?: number
  strokeWidth?: number
  isDeleted?: boolean
  points?: readonly (readonly [number, number])[]
  backgroundColor?: string
}

type Point = readonly [number, number]

const CLOSED_SHAPES = new Set(['rectangle', 'diamond', 'ellipse', 'image', 'frame', 'magicframe', 'embeddable', 'iframe', 'text'])

/** The point in the element's own unrotated frame (rotation is about the element's centre). */
function local(element: ToolElement, x: number, y: number): Point {
  const angle = element.angle ?? 0
  if (!angle) return [x, y]
  const cx = element.x + element.width / 2, cy = element.y + element.height / 2
  const cos = Math.cos(-angle), sin = Math.sin(-angle)
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]
}

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Whether a scene point hits the element: inside a closed shape, or within `tolerance` of a line or stroke. */
export function hitsElement(element: ToolElement, x: number, y: number, tolerance = 6): boolean {
  if (element.isDeleted) return false
  const [px, py] = local(element, x, y)
  const hw = Math.abs(element.width) / 2, hh = Math.abs(element.height) / 2
  const cx = element.x + element.width / 2, cy = element.y + element.height / 2
  const u = hw ? Math.abs(px - cx) / (hw + tolerance) : Infinity, v = hh ? Math.abs(py - cy) / (hh + tolerance) : Infinity
  if (element.type === 'ellipse') return u * u + v * v <= 1
  if (element.type === 'diamond') return u + v <= 1
  if (CLOSED_SHAPES.has(element.type)) return Math.abs(px - cx) <= hw + tolerance && Math.abs(py - cy) <= hh + tolerance
  const points = element.points ?? []
  const reach = tolerance + (element.strokeWidth ?? 1) / 2
  for (let index = 1; index < points.length; index++) {
    const a: Point = [element.x + points[index - 1][0], element.y + points[index - 1][1]]
    const b: Point = [element.x + points[index][0], element.y + points[index][1]]
    if (distanceToSegment([px, py], a, b) <= reach) return true
  }
  return points.length === 1 && Math.hypot(px - element.x - points[0][0], py - element.y - points[0][1]) <= reach
}

/** The topmost element under the scene point, or null. Elements are in z-order (last is on top). */
export function elementAtPoint<T extends ToolElement>(elements: readonly T[], x: number, y: number, tolerance = 6): T | null {
  for (let index = elements.length - 1; index >= 0; index--) if (hitsElement(elements[index], x, y, tolerance)) return elements[index]
  return null
}

export type RecognizedShape =
  | { type: 'rectangle' | 'ellipse' | 'diamond'; x: number; y: number; width: number; height: number }
  | { type: 'line'; x: number; y: number; points: [number, number][] }

/** Ramer–Douglas–Peucker: the corners of a stroke, within `epsilon`. */
function simplify(points: readonly Point[], epsilon: number): Point[] {
  if (points.length < 3) return [...points]
  let farthest = 0, index = 0
  for (let at = 1; at < points.length - 1; at++) {
    const distance = distanceToSegment(points[at], points[0], points[points.length - 1])
    if (distance > farthest) { farthest = distance; index = at }
  }
  if (farthest <= epsilon) return [points[0], points[points.length - 1]]
  return [...simplify(points.slice(0, index + 1), epsilon).slice(0, -1), ...simplify(points.slice(index), epsilon)]
}

/**
 * The shape a freehand stroke (absolute scene points) resembles: a closed stroke becomes the rectangle, ellipse or
 * diamond its points lie closest to; an open one a straight line, or a polyline through its corners. Null for a stroke
 * too small or too irregular to read.
 */
export function recognizeStroke(points: readonly Point[]): RecognizedShape | null {
  if (points.length < 2) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of points) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  const width = maxX - minX, height = maxY - minY, diagonal = Math.hypot(width, height)
  if (diagonal < 8) return null
  const first = points[0], last = points[points.length - 1]
  const line = (corners: readonly Point[]): RecognizedShape => ({ type: 'line', x: corners[0][0], y: corners[0][1], points: corners.map(([x, y]) => [x - corners[0][0], y - corners[0][1]]) })
  if (Math.hypot(last[0] - first[0], last[1] - first[1]) > 0.25 * diagonal) {
    const span = Math.hypot(last[0] - first[0], last[1] - first[1])
    const deviation = Math.max(...points.map((point) => distanceToSegment(point, first, last)))
    if (deviation <= 0.1 * span) return line([first, last])
    const corners = simplify(points, 0.06 * diagonal)
    return corners.length <= 8 ? line(corners) : null
  }
  if (width < 4 || height < 4) return null
  const cx = minX + width / 2, cy = minY + height / 2, rx = width / 2, ry = height / 2
  const errors = { ellipse: 0, rectangle: 0, diamond: 0 }
  for (const [x, y] of points) {
    const u = Math.abs(x - cx) / rx, v = Math.abs(y - cy) / ry
    errors.ellipse += Math.abs(Math.hypot(u, v) - 1)
    errors.rectangle += Math.abs(Math.max(u, v) - 1)
    errors.diamond += Math.abs(u + v - 1)
  }
  const type = (Object.keys(errors) as (keyof typeof errors)[]).reduce((best, next) => errors[next] < errors[best] ? next : best)
  if (errors[type] / points.length > 0.25) return null
  return { type, x: minX, y: minY, width, height }
}

const LIGHT_PARTNERS: Record<string, string> = { '#e03131': '#ffc9c9', '#2f9e44': '#b2f2bb', '#1971c2': '#a5d8ff', '#f08c00': '#ffec99' }

/** The fill a bucket click gives: the current background colour, or while that is transparent the light partner of the stroke colour (light grey for black), so text on it stays readable. */
export function bucketColor(state: { currentItemBackgroundColor?: string; currentItemStrokeColor?: string }): string {
  const background = state.currentItemBackgroundColor
  if (background && background !== 'transparent') return background
  return LIGHT_PARTNERS[(state.currentItemStrokeColor ?? '').toLowerCase()] ?? '#e9ecef'
}

export const STICKY_NOTE = { width: 200, height: 160, backgroundColor: '#ffec99' }

/** Where a new sticky note goes: centred on the pointer when it is over the canvas, else on the visible middle. */
export function stickyNotePlace(view: { width: number; height: number; scrollX: number; scrollY: number; zoom: number }, pointer: { x: number; y: number } | null): { x: number; y: number } {
  const inside = pointer && pointer.x >= 0 && pointer.y >= 0 && pointer.x <= view.width && pointer.y <= view.height
  const screen = inside ? pointer : { x: view.width / 2, y: view.height / 2 }
  return { x: screen.x / view.zoom - view.scrollX - STICKY_NOTE.width / 2, y: screen.y / view.zoom - view.scrollY - STICKY_NOTE.height / 2 }
}

const SHAPE_TYPES = new Set(['rectangle', 'diamond', 'ellipse'])

/** What a bucket click changes on the element: the fill of a shape or closed stroke, the colour of text and open lines. */
export function bucketPatch(element: ToolElement & { strokeColor?: string; fillStyle?: string; locked?: boolean }, state: { currentItemBackgroundColor?: string; currentItemStrokeColor?: string; currentItemFillStyle?: string }): Record<string, string> | null {
  if (element.locked || element.isDeleted) return null
  const points = element.points ?? []
  const closed = points.length > 2 && Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) < 8
  if (SHAPE_TYPES.has(element.type) || (element.type === 'line' || element.type === 'freedraw') && closed) {
    const color = bucketColor(state)
    if (element.backgroundColor === color) return null
    return { backgroundColor: color, fillStyle: element.backgroundColor && element.backgroundColor !== 'transparent' ? element.fillStyle ?? 'solid' : state.currentItemFillStyle ?? 'solid' }
  }
  if (['text', 'arrow', 'line', 'freedraw'].includes(element.type)) {
    const color = state.currentItemStrokeColor || '#1e1e1e'
    return element.strokeColor === color ? null : { strokeColor: color }
  }
  return null
}

/** A freehand stroke's points in scene coordinates, rotation applied. */
export function strokePoints(element: ToolElement): Point[] {
  const angle = element.angle ?? 0, cx = element.x + element.width / 2, cy = element.y + element.height / 2
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return (element.points ?? []).map(([px, py]) => {
    const x = element.x + px, y = element.y + py
    return angle ? [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos] : [x, y]
  })
}

type SceneElement = ToolElement & { strokeColor?: string; fillStyle?: string; locked?: boolean; containerId?: string | null; roughness?: number; opacity?: number; groupIds?: readonly string[]; frameId?: string | null; strokeStyle?: string }
export interface ToolsApi {
  getSceneElements(): readonly SceneElement[]
  getSceneElementsIncludingDeleted(): readonly SceneElement[]
  getAppState(): Record<string, unknown> & { scrollX: number; scrollY: number; zoom: { value: number }; width: number; height: number; offsetLeft: number; offsetTop: number; viewModeEnabled: boolean; selectedElementIds: Record<string, boolean> }
  updateScene(scene: { elements?: readonly unknown[]; appState?: Record<string, unknown>; captureUpdate?: unknown }): void
  setToast(toast: { message: string; duration?: number } | null): void
  setActiveTool(tool: { type: 'selection' }): void
}
export interface ToolsLibrary {
  convertToExcalidrawElements(skeletons: readonly Record<string, unknown>[], options?: { regenerateIds?: boolean }): readonly SceneElement[]
  newElementWith<T>(element: T, patch: Record<string, unknown>): T
  CaptureUpdateAction: { IMMEDIATELY: unknown }
}
export type ToolText = (key: 'sticky' | 'bucket' | 'shape' | 'shapeNone' | 'shapeSelect' | 'bucketHint') => string
export interface DrawingTools {
  stickyNote(): void
  toggleBucket(on?: boolean): void
  strokeToShape(): void
  readonly bucket: boolean
  dispose(): void
}

/**
 * Wire the three tools to a mounted editor: their keys on the editor's document (N, B, Shift+X; never while typing,
 * in a dialog, with a modifier, or in view mode), the bucket's click on the canvas, and Escape or another tool to leave
 * the bucket. Every change is one undoable scene update.
 */
export function installDrawingTools(host: HTMLElement, api: () => ToolsApi | null, lib: ToolsLibrary, text: ToolText, changed: () => void): DrawingTools {
  const doc = host.ownerDocument, view = doc.defaultView!
  let bucket = false, held = false, pointer: { x: number; y: number } | null = null
  const commit = (elements: readonly unknown[], selected?: string[]) => {
    const imp = api()
    imp?.updateScene({ elements, ...(selected ? { appState: { selectedElementIds: Object.fromEntries(selected.map((id) => [id, true])) } } : {}), captureUpdate: lib.CaptureUpdateAction.IMMEDIATELY })
  }
  const setBucket = (on: boolean) => {
    if (bucket === on) return
    bucket = on
    host.classList.toggle('excalidraw-bucket-active', on)
    if (on) { const imp = api(); if (imp && (imp.getAppState().activeTool as { type?: string } | undefined)?.type !== 'selection') imp.setActiveTool({ type: 'selection' }); imp?.setToast({ message: text('bucketHint'), duration: 2500 }) }
    changed()
  }
  const tools: DrawingTools = {
    get bucket() { return bucket },
    stickyNote() {
      const imp = api()
      if (!imp) return
      const state = imp.getAppState()
      if (state.viewModeEnabled) return
      setBucket(false)
      const place = stickyNotePlace({ width: state.width, height: state.height, scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom.value }, pointer)
      const [note] = lib.convertToExcalidrawElements([{ type: 'rectangle', ...place, width: STICKY_NOTE.width, height: STICKY_NOTE.height, backgroundColor: STICKY_NOTE.backgroundColor, fillStyle: 'solid', strokeColor: 'transparent', strokeWidth: 1, roughness: 0, roundness: { type: 3 } }], { regenerateIds: true })
      if (!note) return
      commit([...imp.getSceneElementsIncludingDeleted(), note], [note.id])
      // Enter on a selected container starts typing into it, as it does for any shape.
      view.setTimeout(() => { if (api() === imp) doc.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) }, 0)
    },
    toggleBucket(on = !bucket) {
      if (on && api()?.getAppState().viewModeEnabled) return
      setBucket(on)
    },
    strokeToShape() {
      const imp = api()
      if (!imp) return
      const state = imp.getAppState()
      if (state.viewModeEnabled) return
      const strokes = imp.getSceneElements().filter((element) => state.selectedElementIds[element.id] && element.type === 'freedraw' && !element.locked)
      if (!strokes.length) { imp.setToast({ message: text('shapeSelect'), duration: 3000 }); return }
      const replacements = new Map<string, SceneElement>()
      for (const stroke of strokes) {
        const shape = recognizeStroke(strokePoints(stroke))
        if (!shape) continue
        const style = { strokeColor: stroke.strokeColor, backgroundColor: stroke.backgroundColor, fillStyle: stroke.fillStyle, strokeWidth: stroke.strokeWidth, strokeStyle: stroke.strokeStyle, roughness: stroke.roughness, opacity: stroke.opacity, groupIds: stroke.groupIds, frameId: stroke.frameId }
        const [element] = lib.convertToExcalidrawElements([{ ...style, ...shape }], { regenerateIds: true })
        if (element) replacements.set(stroke.id, element)
      }
      if (!replacements.size) { imp.setToast({ message: text('shapeNone'), duration: 3000 }); return }
      const elements = imp.getSceneElementsIncludingDeleted().flatMap((element) => {
        const replacement = replacements.get(element.id)
        return replacement ? [lib.newElementWith(element, { isDeleted: true }), replacement] : [element]
      })
      commit(elements, [...replacements.values()].map((element) => element.id))
    },
    dispose() {
      doc.removeEventListener('keydown', onKey, true)
      host.removeEventListener('pointerdown', onPointerDown, true)
      host.removeEventListener('pointermove', onPointerMove, true)
      host.removeEventListener('pointerleave', onPointerLeave)
      view.removeEventListener('pointerup', onPointerUp, true)
      view.removeEventListener('pointercancel', onPointerUp, true)
      host.classList.remove('excalidraw-bucket-active')
    }
  }
  const typing = (target: EventTarget | null) => target instanceof view.HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  function onKey(event: KeyboardEvent) {
    const imp = api()
    if (!imp || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
    const active = doc.activeElement
    if (active && active !== doc.body && !host.contains(active)) return
    const state = imp.getAppState()
    if (event.key === 'Escape' && bucket) { setBucket(false); event.preventDefault(); event.stopImmediatePropagation(); return }
    if (state.viewModeEnabled || state.openDialog || state.editingTextElement || state.multiElement || held || host.querySelector('.Dialog, .Modal')) return
    const key = event.key.toLowerCase()
    const run = key === 'n' && !event.shiftKey ? tools.stickyNote : key === 'b' && !event.shiftKey ? () => tools.toggleBucket() : key === 'x' && event.shiftKey ? tools.strokeToShape : null
    if (!run) return
    event.preventDefault()
    event.stopImmediatePropagation()
    run()
  }
  function onPointerMove(event: PointerEvent) {
    const rect = host.getBoundingClientRect(), state = api()?.getAppState()
    pointer = state ? { x: event.clientX - state.offsetLeft, y: event.clientY - state.offsetTop } : { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  function onPointerLeave() { pointer = null }
  function onPointerUp() { held = false }
  function onPointerDown(event: PointerEvent) {
    onPointerMove(event)
    held = true
    const imp = api()
    if (!bucket || !imp || event.button !== 0 || !(event.target instanceof view.HTMLCanvasElement)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const state = imp.getAppState(), zoom = state.zoom.value
    const x = (event.clientX - state.offsetLeft) / zoom - state.scrollX, y = (event.clientY - state.offsetTop) / zoom - state.scrollY
    const elements = imp.getSceneElements()
    let target = elementAtPoint(elements, x, y, 6 / zoom)
    if (target?.type === 'text' && target.containerId) target = elements.find((element) => element.id === target!.containerId) ?? target
    const patch = target && bucketPatch(target, state as { currentItemBackgroundColor?: string; currentItemStrokeColor?: string; currentItemFillStyle?: string })
    if (!target || !patch) return
    commit(imp.getSceneElementsIncludingDeleted().map((element) => element.id === target!.id ? lib.newElementWith(element, patch) : element))
  }
  doc.addEventListener('keydown', onKey, true)
  host.addEventListener('pointerdown', onPointerDown, true)
  host.addEventListener('pointermove', onPointerMove, true)
  host.addEventListener('pointerleave', onPointerLeave)
  view.addEventListener('pointerup', onPointerUp, true)
  view.addEventListener('pointercancel', onPointerUp, true)
  return tools
}

export interface TextLink { href: string; start: number; end: number }

/**
 * The links written inside a text element: `[[wikilinks]]` (and `![[embeds]]`), `[label](target)` and bare http(s)
 * addresses, each with its character span in the text. A wikilink keeps its brackets (it is opened like an element
 * link); a Markdown target is decoded (`%20`) and loses an enclosing `<…>`. Line breaks the editor wrapped into a link
 * read as spaces.
 */
export function textLinks(text: string): TextLink[] {
  const links: TextLink[] = []
  const taken = (start: number, end: number) => links.some((link) => start < link.end && end > link.start)
  for (const match of text.matchAll(/!?\[\[([^\]\[]+)\]\]/g)) links.push({ href: `[[${match[1].replace(/\s*\n\s*/g, ' ').trim()}]]`, start: match.index, end: match.index + match[0].length })
  for (const match of text.matchAll(/\[([^\]\n]*)\]\(\s*(<[^>]+>|[^)\s]+)\s*\)/g)) {
    if (taken(match.index, match.index + match[0].length)) continue
    let target = match[2].replace(/^<|>$/g, '')
    try { target = decodeURI(target) } catch { /* keep as written */ }
    links.push({ href: target, start: match.index, end: match.index + match[0].length })
  }
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>()\[\]]+[^\s<>()\[\].,;:!?'"]/g)) if (!taken(match.index, match.index + match[0].length)) links.push({ href: match[0], start: match.index, end: match.index + match[0].length })
  return links.sort((a, b) => a.start - b.start)
}

type TextElement = ToolElement & { text?: string; originalText?: string; textAlign?: string; fontSize?: number; lineHeight?: number }

/** The link under a scene point on a text element: the only link, or the one at the clicked character, else the nearest on the clicked line. */
export function textLinkAt(element: TextElement, x: number, y: number, measure?: (text: string) => number, display?: TextDisplay): string | null {
  const text = element.text ?? element.originalText ?? ''
  const links = textLinks(text)
  if (!links.length) return null
  const valid = new Set(textLinks(element.originalText ?? text).map((link) => link.href))
  const usable = links.filter((link) => valid.has(link.href))
  if (usable.length === 1) return usable[0].href
  if (!usable.length) return null
  const lines = text.split('\n'), lineHeight = element.height / lines.length
  const [px, py] = local(element, x, y)
  const row = Math.max(0, Math.min(lines.length - 1, Math.floor((py - element.y) / lineHeight)))
  const width = measure ?? ((value: string) => value.length)
  const widest = Math.max(1, ...lines.map((line) => width(line)))
  // The canvas may show the line differently (no brackets, prefixes, task icons): measure what is shown, then map back.
  const shown = display ? displayLine(lines[row], display) : null
  const scale = element.width / widest, line = shown?.text ?? lines[row], lineWidth = width(line) * scale
  const left = element.textAlign === 'center' ? (element.width - lineWidth) / 2 : element.textAlign === 'right' ? element.width - lineWidth : 0
  const offset = px - element.x - left
  let column = 0
  while (column < line.length && width(line.slice(0, column + 1)) * scale <= offset) column++
  const lineStart = lines.slice(0, row).reduce((sum, value) => sum + value.length + 1, 0), index = lineStart + (shown ? shown.source[column] : column)
  const under = usable.find((link) => index >= link.start && index < link.end)
  if (under) return under.href
  const onLine = usable.filter((link) => link.end > lineStart && link.start <= lineStart + lines[row].length)
  if (!onLine.length) return null
  return onLine.reduce((best, link) => Math.min(Math.abs(index - link.start), Math.abs(index - link.end)) < Math.min(Math.abs(index - best.start), Math.abs(index - best.end)) ? link : best).href
}

/**
 * Open links written in text elements: Cmd/Ctrl+click in the editor (Shift adds a new tab), a plain click in view mode
 * (Cmd/Ctrl adds a new tab). Holding the modifier over a linked text shows a pointer and the link as the tooltip.
 */
/** Where a link preview follows the pointer: the link under it (in a text or on an element) and the pointer position, or null. */
export interface LinkPreviewHook { withoutKey(): boolean; show(link: { href: string; elementId: string; clientX: number; clientY: number } | null): void }
export function installTextLinks(host: HTMLElement, api: () => ToolsApi | null, open: (href: string, elementId: string, newTab: boolean) => void, preview?: LinkPreviewHook, display?: () => TextDisplay): () => void {
  const doc = host.ownerDocument, view = doc.defaultView!
  const context = doc.createElement('canvas').getContext?.('2d') ?? null
  const fontFamilies: Record<number, string> = { 1: 'Virgil', 2: 'Helvetica', 3: 'Cascadia', 5: 'Excalifont', 6: 'Nunito', 7: 'Lilita One', 8: 'Comic Shanns', 9: 'Liberation Sans' }
  const linkAt = (clientX: number, clientY: number): { href: string; id: string } | null => {
    const imp = api()
    if (!imp) return null
    const state = imp.getAppState(), zoom = state.zoom.value
    const x = (clientX - state.offsetLeft) / zoom - state.scrollX, y = (clientY - state.offsetTop) / zoom - state.scrollY
    const element = elementAtPoint(imp.getSceneElements(), x, y, 2 / zoom) as (TextElement & { fontFamily?: number }) | null
    if (!element || element.type !== 'text') return null
    const measure = context ? (value: string) => { context.font = `${element.fontSize ?? 20}px ${fontFamilies[element.fontFamily ?? 5] ?? 'sans-serif'}`; return context.measureText(value).width } : undefined
    const href = textLinkAt(element, x, y, measure, display?.())
    return href ? { href, id: element.id } : null
  }
  let hovered = false
  // Valley's surface takes plain `title` tooltips over, so the link shows in a tip of the drawing's own beside the pointer.
  let tip: HTMLElement | null = null
  const hover = (on: boolean, title = '', clientX = 0, clientY = 0) => {
    hovered = on
    host.classList.toggle('excalidraw-text-link-hover', on)
    if (!on || !title) { tip?.remove(); tip = null; return }
    if (!tip) { tip = doc.createElement('div'); tip.className = 'excalidraw-text-link-tip'; tip.setAttribute('role', 'tooltip'); host.append(tip) }
    tip.textContent = title
    const box = host.getBoundingClientRect()
    tip.style.left = `${Math.min(clientX - box.left + 14, Math.max(0, box.width - tip.offsetWidth - 8))}px`
    tip.style.top = `${clientY - box.top + 18}px`
  }
  // The link a preview shows: a text link under the pointer, else the link of the element (or of a label's shape) there.
  let previewed: string | null = null
  const previewAt = (event: PointerEvent) => {
    if (!preview) return
    const imp = api()
    let found: { href: string; id: string } | null = null
    if (imp && !event.buttons && (preview.withoutKey() || event.metaKey || event.ctrlKey)) {
      found = linkAt(event.clientX, event.clientY)
      if (!found) {
        const state = imp.getAppState(), zoom = state.zoom.value, elements = imp.getSceneElements()
        const x = (event.clientX - state.offsetLeft) / zoom - state.scrollX, y = (event.clientY - state.offsetTop) / zoom - state.scrollY
        const hit = elementAtPoint(elements.filter((element) => element.type !== 'frame' && element.type !== 'magicframe'), x, y, 2 / zoom) as (ToolElement & { link?: string | null; containerId?: string | null }) | null
        const owner = hit && !hit.link && hit.containerId ? elements.find((element) => element.id === hit.containerId) as (ToolElement & { link?: string | null }) | undefined : hit
        if (owner?.link) found = { href: owner.link, id: owner.id }
      }
    }
    const key = found ? `${found.id}\n${found.href}` : null
    if (key === previewed) return
    previewed = key
    preview.show(found ? { href: found.href, elementId: found.id, clientX: event.clientX, clientY: event.clientY } : null)
  }
  const onMove = (event: PointerEvent) => {
    previewAt(event)
    const viewMode = api()?.getAppState().viewModeEnabled
    if (event.buttons || !(viewMode || event.metaKey || event.ctrlKey)) { if (hovered) hover(false); return }
    const link = linkAt(event.clientX, event.clientY)
    if (link || hovered) hover(!!link, link?.href ?? '', event.clientX, event.clientY)
  }
  const onDown = (event: PointerEvent) => {
    const imp = api()
    if (!imp || event.button !== 0 || !(event.target instanceof view.HTMLCanvasElement)) return
    const viewMode = imp.getAppState().viewModeEnabled, modifier = event.metaKey || event.ctrlKey
    if (!viewMode && !modifier) return
    const link = linkAt(event.clientX, event.clientY)
    if (!link) return
    event.preventDefault()
    event.stopImmediatePropagation()
    hover(false)
    open(link.href, link.id, viewMode ? modifier : event.shiftKey)
  }
  const onKeyUp = (event: KeyboardEvent) => { if (hovered && (event.key === 'Meta' || event.key === 'Control')) hover(false) }
  const onLeave = () => { if (previewed !== null) { previewed = null; preview?.show(null) } }
  host.addEventListener('pointerleave', onLeave)
  host.addEventListener('pointermove', onMove, true)
  host.addEventListener('pointerdown', onDown, true)
  doc.addEventListener('keyup', onKeyUp, true)
  return () => {
    host.removeEventListener('pointermove', onMove, true)
    host.removeEventListener('pointerdown', onDown, true)
    doc.removeEventListener('keyup', onKeyUp, true)
    host.removeEventListener('pointerleave', onLeave)
    hover(false)
  }
}
