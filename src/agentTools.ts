/**
 * Drawings as structured text for the CLI and the Assistant: `inspect` lists a drawing's shapes, labels, links,
 * connections and frames; `insert-elements` adds labelled shapes, text, frames and connecting arrows laid out next to
 * what is there; `edit-elements` relabels, moves, recolours, relinks or removes elements by id. The Assistant reaches
 * the same commands through its tool provider.
 */
import { createAgentToolProvider, type AgentToolExecutionContext, type AgentToolProvider, type PluginCommand, type ValleyPluginApi } from '@valley/plugin-sdk'
import { readDrawing, refused, updateDrawing, type RawScene } from './commands'
import { isDrawingPath } from './formats'
import { listRealmEntries } from './realmIndex'
import { uiText } from './localization'

type Element = Record<string, unknown> & { id: string; type: string; x: number; y: number; width: number; height: number }
export type ShapeType = 'rectangle' | 'ellipse' | 'diamond' | 'text' | 'arrow' | 'line' | 'frame'
export interface ShapeSpec {
  type: ShapeType
  ref?: string
  x?: number
  y?: number
  width?: number
  height?: number
  text?: string
  link?: string
  strokeColor?: string
  backgroundColor?: string
  fontSize?: number
  from?: string
  to?: string
  children?: string[]
}
export interface ElementChange {
  id: string
  text?: string
  x?: number
  y?: number
  width?: number
  height?: number
  link?: string | null
  strokeColor?: string
  backgroundColor?: string
  delete?: boolean
}

const SHAPES: readonly ShapeType[] = ['rectangle', 'ellipse', 'diamond', 'text', 'arrow', 'line', 'frame']
const CONNECTORS = new Set(['arrow', 'line'])
const MAX_ITEMS = 200
const MAX_LINES = 600
const GAP = 60
const LINE_HEIGHT = 1.25
const FONT = 5

const live = (elements: readonly unknown[]): Element[] => elements.filter((value): value is Element => !!value && typeof value === 'object' && typeof (value as Element).id === 'string' && (value as Element).isDeleted !== true)
const round = (value: unknown): number => Math.round(Number(value) || 0)
const quote = (text: string): string => JSON.stringify(text.length > 200 ? `${text.slice(0, 199)}…` : text)
const boundText = (element: Element, byId: Map<string, Element>): Element | undefined => {
  const bound = Array.isArray(element.boundElements) ? element.boundElements as { id?: unknown; type?: unknown }[] : []
  for (const entry of bound) {
    const text = entry?.type === 'text' && typeof entry.id === 'string' ? byId.get(entry.id) : undefined
    if (text?.type === 'text') return text
  }
  return undefined
}
const labelOf = (element: Element, byId: Map<string, Element>): string => {
  if (element.type === 'frame' || element.type === 'magicframe') return typeof element.name === 'string' ? element.name : ''
  const text = element.type === 'text' ? element : boundText(element, byId)
  const value = text ? (typeof text.originalText === 'string' ? text.originalText : text.text) : ''
  return typeof value === 'string' ? value : ''
}

/** One drawing as text: each element once (labels folded into their shape), grouped by frame, arrows with their ends. */
export function describeDrawing(path: string, elements: readonly unknown[]): { text: string; elements: DescribedElement[] } {
  const all = live(elements)
  const byId = new Map(all.map((element) => [element.id, element]))
  const listed = all.filter((element) => !(element.type === 'text' && typeof element.containerId === 'string' && byId.has(element.containerId)))
  const described = listed.map((element): DescribedElement => {
    const start = (element.startBinding as { elementId?: unknown } | null | undefined)?.elementId
    const end = (element.endBinding as { elementId?: unknown } | null | undefined)?.elementId
    const frame = typeof element.frameId === 'string' && byId.has(element.frameId) ? element.frameId : null
    return {
      id: element.id, type: element.type, text: labelOf(element, byId), x: round(element.x), y: round(element.y), width: round(element.width), height: round(element.height),
      link: typeof element.link === 'string' && element.link ? element.link : null, frame,
      from: typeof start === 'string' && byId.has(start) ? start : null, to: typeof end === 'string' && byId.has(end) ? end : null,
      group: Array.isArray(element.groupIds) && typeof element.groupIds.at(-1) === 'string' ? element.groupIds.at(-1) as string : null
    }
  })
  const lines = [`Drawing ${path}: ${described.length} element${described.length === 1 ? '' : 's'}.`]
  if (!described.length) lines.push('The drawing is empty.')
  const name = (id: string | null): string => {
    if (!id) return 'nothing'
    const target = described.find((element) => element.id === id)
    return target?.text ? `[${id}] ${quote(target.text.split('\n')[0])}` : `[${id}]`
  }
  const line = (element: DescribedElement, indent: string): string => {
    const parts = [`${indent}- ${element.type} [${element.id}]`]
    if (element.text && element.type !== 'frame') parts.push(quote(element.text))
    if (CONNECTORS.has(element.type)) parts.push(`from ${name(element.from)} to ${name(element.to)}`)
    else parts.push(`at ${element.x},${element.y} size ${element.width}x${element.height}`)
    if (element.link) parts.push(`link ${element.link}`)
    if (element.group) parts.push(`group ${element.group}`)
    return parts.join(' ')
  }
  const frames = described.filter((element) => element.type === 'frame' || element.type === 'magicframe')
  for (const element of described) if (!element.frame && !frames.includes(element)) lines.push(line(element, ''))
  for (const frame of frames) {
    lines.push(`Frame [${frame.id}] ${quote(frame.text || 'Frame')} at ${frame.x},${frame.y} size ${frame.width}x${frame.height}${frame.link ? ` link ${frame.link}` : ''}`)
    for (const element of described) if (element.frame === frame.id) lines.push(line(element, '  '))
  }
  if (lines.length > MAX_LINES) lines.splice(MAX_LINES, lines.length - MAX_LINES, `… ${lines.length - MAX_LINES} more lines not shown.`)
  return { text: lines.join('\n'), elements: described }
}
export interface DescribedElement { id: string; type: string; text: string; x: number; y: number; width: number; height: number; link: string | null; frame: string | null; from: string | null; to: string | null; group: string | null }

let counter = 0
const randomId = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(-20)
const seed = (): number => Math.floor(Math.random() * 2 ** 31)
const textSize = (text: string, fontSize: number) => {
  const lines = text.split('\n')
  return { width: Math.ceil(Math.max(1, ...lines.map((value) => value.length)) * fontSize * 0.6), height: Math.ceil(lines.length * fontSize * LINE_HEIGHT) }
}
const base = (type: string, x: number, y: number, width: number, height: number, spec: Partial<ShapeSpec>): Element => ({
  id: randomId(), type, x, y, width, height, angle: 0,
  strokeColor: spec.strokeColor ?? '#1e1e1e', backgroundColor: spec.backgroundColor ?? 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100,
  groupIds: [], frameId: null, index: null,
  roundness: type === 'rectangle' ? { type: 3 } : type === 'diamond' || CONNECTORS.has(type) ? { type: 2 } : null,
  seed: seed(), version: 1, versionNonce: seed(), isDeleted: false, boundElements: [], updated: Date.now(),
  link: spec.link ?? null, locked: false
})
const textElement = (text: string, x: number, y: number, fontSize: number, container: Element | null, strokeColor?: string): Element => {
  const size = textSize(text, fontSize)
  return {
    ...base('text', x, y, size.width, size.height, { strokeColor }), roundness: null,
    text, originalText: text, fontSize, fontFamily: FONT, textAlign: container ? 'center' : 'left', verticalAlign: container ? 'middle' : 'top',
    containerId: container?.id ?? null, autoResize: true, lineHeight: LINE_HEIGHT
  }
}
const center = (element: Element) => ({ x: element.x + element.width / 2, y: element.y + element.height / 2 })
/** The point where the line from the shape's centre towards `toward` leaves its box (a little outside, so the arrow does not touch it). */
const edgePoint = (element: Element, toward: { x: number; y: number }, gap = 8) => {
  const middle = center(element), dx = toward.x - middle.x, dy = toward.y - middle.y
  if (!dx && !dy) return middle
  const scale = Math.min(dx ? (element.width / 2 + gap) / Math.abs(dx) : Infinity, dy ? (element.height / 2 + gap) / Math.abs(dy) : Infinity)
  return { x: middle.x + dx * scale, y: middle.y + dy * scale }
}
const bind = (element: Element, id: string, type: 'arrow' | 'text'): Element => {
  const bound = Array.isArray(element.boundElements) ? element.boundElements as { id: string; type: string }[] : []
  return bound.some((entry) => entry.id === id) ? element : { ...element, boundElements: [...bound, { id, type }] }
}
const touch = (element: Element): Element => ({ ...element, version: Number(element.version ?? 1) + 1, versionNonce: seed(), updated: Date.now() })

/**
 * New elements for `specs`, placed after what the drawing holds: shapes without a position go in a column (or row)
 * to the right of the content; arrows join `from`/`to` (a new shape's `ref` or an existing id) edge to edge and are
 * bound to both ends; a frame wraps its `children`. Returns the whole next element list and the id each ref got.
 */
export function insertShapes(elements: readonly unknown[], specs: readonly ShapeSpec[], layout: 'column' | 'row' = 'column'): { elements: Element[]; ids: string[]; refs: Record<string, string> } {
  if (!specs.length) throw refused(uiText('excalidraw.agent.nothing'), 'INVALID_INPUT')
  const existing = live(elements)
  let next = (elements as Element[]).slice()
  const refs: Record<string, string> = {}
  const created: Element[] = []
  const content = existing.filter((element) => !CONNECTORS.has(element.type))
  const right = content.length ? Math.max(...content.map((element) => element.x + element.width)) + GAP * 2 : 0
  const top = content.length ? Math.min(...content.map((element) => element.y)) : 0
  let cursor = { x: round(right), y: round(top) }
  const resolve = (key: string | undefined, field: string): Element => {
    const id = key && (refs[key] ?? key)
    const found = id ? next.find((element) => element.id === id && element.isDeleted !== true) : undefined
    if (!found) throw refused(uiText('excalidraw.agent.unknownEnd', { field, ref: key ?? '' }), 'INVALID_INPUT')
    return found
  }
  const put = (element: Element) => { next.push(element); created.push(element) }
  const replace = (element: Element) => { next = next.map((current) => current.id === element.id ? element : current) }
  const sized = specs.filter((item) => !CONNECTORS.has(item.type) && item.type !== 'frame').map((spec) => {
    const fontSize = spec.fontSize ?? 20
    const measured = textSize(spec.text || ' ', fontSize)
    const wide = spec.type === 'diamond' ? 1.6 : spec.type === 'ellipse' ? 1.4 : 1
    const width = spec.width ?? (spec.type === 'text' ? measured.width : Math.max(160, Math.ceil((measured.width + 40) * wide)))
    const height = spec.height ?? (spec.type === 'text' ? measured.height : Math.max(80, Math.ceil((measured.height + 40) * wide)))
    return { spec, fontSize, width, height, placed: spec.x === undefined && spec.y === undefined }
  })
  // Laid-out shapes share one axis: centred in a column, middle-aligned in a row, so arrows between them run straight.
  const flowing = sized.filter((item) => item.placed)
  const lane = flowing.length ? Math.max(...flowing.map((item) => layout === 'row' ? item.height : item.width)) : 0
  for (const { spec, fontSize, width, height, placed } of sized) {
    const label = spec.text ?? ''
    const x = spec.x ?? (placed && layout === 'column' ? cursor.x + Math.round((lane - width) / 2) : cursor.x)
    const y = spec.y ?? (placed && layout === 'row' ? cursor.y + Math.round((lane - height) / 2) : cursor.y)
    if (placed) cursor = layout === 'row' ? { x: x + width + GAP, y: cursor.y } : { x: cursor.x, y: y + height + GAP }
    if (spec.type === 'text') {
      const element = { ...textElement(label, x, y, fontSize, null, spec.strokeColor), width, height, link: spec.link ?? null }
      put(element)
      if (spec.ref) refs[spec.ref] = element.id
      continue
    }
    let shape = base(spec.type, x, y, width, height, spec)
    if (label) {
      const size = textSize(label, fontSize)
      const text = textElement(label, x + (width - size.width) / 2, y + (height - size.height) / 2, fontSize, shape, spec.strokeColor)
      shape = bind(shape, text.id, 'text')
      put(shape); put(text)
    } else put(shape)
    if (spec.ref) refs[spec.ref] = shape.id
  }
  for (const spec of specs.filter((item) => CONNECTORS.has(item.type))) {
    const fromShape = resolve(spec.from, 'from'), toShape = resolve(spec.to, 'to')
    const start = edgePoint(fromShape, center(toShape)), end = edgePoint(toShape, center(fromShape))
    const arrow: Element = {
      ...base(spec.type, start.x, start.y, Math.abs(end.x - start.x), Math.abs(end.y - start.y), spec),
      points: [[0, 0], [end.x - start.x, end.y - start.y]], lastCommittedPoint: null,
      startBinding: { elementId: fromShape.id, focus: 0, gap: 8 }, endBinding: { elementId: toShape.id, focus: 0, gap: 8 },
      startArrowhead: null, endArrowhead: spec.type === 'arrow' ? 'arrow' : null, elbowed: false
    }
    replace(touch(bind(next.find((element) => element.id === fromShape.id)!, arrow.id, 'arrow')))
    replace(touch(bind(next.find((element) => element.id === toShape.id)!, arrow.id, 'arrow')))
    if (spec.text) {
      const fontSize = spec.fontSize ?? 16, size = textSize(spec.text, fontSize)
      const label = textElement(spec.text, (start.x + end.x) / 2 - size.width / 2, (start.y + end.y) / 2 - size.height / 2, fontSize, arrow, spec.strokeColor)
      put(bind(arrow, label.id, 'text')); put(label)
    } else put(arrow)
    if (spec.ref) refs[spec.ref] = arrow.id
  }
  for (const spec of specs.filter((item) => item.type === 'frame')) {
    const members = (spec.children ?? []).map((key) => resolve(key, 'children'))
    const padding = 40
    const box = members.length
      ? { left: Math.min(...members.map((element) => element.x)) - padding, top: Math.min(...members.map((element) => element.y)) - padding, right: Math.max(...members.map((element) => element.x + element.width)) + padding, bottom: Math.max(...members.map((element) => element.y + element.height)) + padding }
      : { left: spec.x ?? cursor.x, top: spec.y ?? cursor.y, right: (spec.x ?? cursor.x) + (spec.width ?? 480), bottom: (spec.y ?? cursor.y) + (spec.height ?? 320) }
    const frame: Element = { ...base('frame', round(box.left), round(box.top), round(box.right - box.left), round(box.bottom - box.top), { ...spec, strokeColor: spec.strokeColor ?? '#bbb' }), roundness: null, name: spec.text ?? null }
    const inside = new Set(members.flatMap((member) => [member.id, ...(next.filter((element) => element.containerId === member.id).map((element) => element.id))]))
    next = next.map((element) => inside.has(element.id) ? touch({ ...element, frameId: frame.id }) : element)
    for (const [index, element] of created.entries()) if (inside.has(element.id)) created[index] = next.find((current) => current.id === element.id)!
    // A frame follows its children in the scene.
    put(frame)
    if (spec.ref) refs[spec.ref] = frame.id
  }
  return { elements: next, ids: created.filter((element) => !(element.type === 'text' && element.containerId)).map((element) => element.id), refs }
}

/** `elements` with each change applied: a shape's text edits its label (adding one when it has none), delete takes its label and bindings along. */
export function editElements(elements: readonly unknown[], changes: readonly ElementChange[]): { elements: Element[]; changed: string[] } {
  if (!changes.length) throw refused(uiText('excalidraw.agent.nothing'), 'INVALID_INPUT')
  let next = (elements as Element[]).slice()
  const find = (id: string) => next.find((element) => element.id === id && element.isDeleted !== true)
  const replace = (element: Element) => { next = next.map((current) => current.id === element.id ? element : current) }
  const changed = new Set<string>()
  for (const change of changes) {
    const element = find(change.id)
    if (!element) throw refused(uiText('excalidraw.agent.unknownElement', { id: change.id }), 'NOT_FOUND')
    if (change.delete) {
      const gone = new Set([element.id, ...next.filter((other) => other.containerId === element.id).map((other) => other.id)])
      next = next.map((other) => {
        if (gone.has(other.id)) return touch({ ...other, isDeleted: true })
        const start = (other.startBinding as { elementId?: unknown } | null)?.elementId, end = (other.endBinding as { elementId?: unknown } | null)?.elementId
        const bound = Array.isArray(other.boundElements) ? other.boundElements as { id: string }[] : []
        if (!gone.has(start as string) && !gone.has(end as string) && !bound.some((entry) => gone.has(entry.id))) return other
        return touch({ ...other, boundElements: bound.filter((entry) => !gone.has(entry.id)), ...(gone.has(start as string) ? { startBinding: null } : {}), ...(gone.has(end as string) ? { endBinding: null } : {}) })
      })
      changed.add(element.id)
      continue
    }
    const dx = change.x === undefined ? 0 : change.x - element.x, dy = change.y === undefined ? 0 : change.y - element.y
    const updated: Element = touch({
      ...element,
      ...(change.x !== undefined ? { x: change.x } : {}), ...(change.y !== undefined ? { y: change.y } : {}),
      ...(change.width !== undefined ? { width: change.width } : {}), ...(change.height !== undefined ? { height: change.height } : {}),
      ...(change.link !== undefined ? { link: change.link || null } : {}),
      ...(change.strokeColor !== undefined ? { strokeColor: change.strokeColor } : {}), ...(change.backgroundColor !== undefined ? { backgroundColor: change.backgroundColor } : {})
    })
    if (change.text !== undefined && (element.type === 'frame' || element.type === 'magicframe')) updated.name = change.text
    else if (change.text !== undefined && element.type === 'text') Object.assign(updated, { text: change.text, originalText: change.text, ...(element.containerId ? {} : textSize(change.text, Number(element.fontSize) || 20)) })
    replace(updated)
    const label = next.find((other) => other.containerId === element.id && other.type === 'text' && other.isDeleted !== true)
    if (change.text !== undefined && !['text', 'frame', 'magicframe'].includes(element.type)) {
      if (label) replace(touch({ ...label, text: change.text, originalText: change.text, x: label.x + dx, y: label.y + dy }))
      else if (change.text) {
        const fontSize = 20, size = textSize(change.text, fontSize)
        const text = textElement(change.text, updated.x + (updated.width - size.width) / 2, updated.y + (updated.height - size.height) / 2, fontSize, updated, updated.strokeColor as string)
        replace(bind(find(updated.id)!, text.id, 'text')); next.push({ ...text, frameId: updated.frameId ?? null })
      }
    } else if (label && (dx || dy)) replace(touch({ ...label, x: label.x + dx, y: label.y + dy }))
    changed.add(element.id)
  }
  return { elements: next, changed: [...changed] }
}

const pathOrActive = (api: ValleyPluginApi, path: string | undefined): string => {
  const target = path ?? api.getState().activePath ?? ''
  if (!target || !isDrawingPath(target)) throw refused(uiText(path ? 'excalidraw.agent.notDrawing' : 'excalidraw.agent.noDrawing'), path ? 'INVALID_INPUT' : 'NOT_FOUND')
  return target
}
const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const string = (description: string, max = 2000) => ({ type: 'string', maxLength: max, description })
const number = (description: string) => ({ type: 'number', minimum: -1e7, maximum: 1e7, description })
const size = (description: string) => ({ type: 'number', minimum: 0, maximum: 1e6, description })
const pathField = string('Realm-relative drawing path (.excalidraw, .excalidraw.md or .excalidraw.svg). Defaults to the drawing in the active tab.', 1024)
const revisionField = { type: 'string', description: 'The revision `inspect` returned; the edit is refused when the drawing changed since. Leave out to edit the current state.' }
export const shapeSchema = object({
  type: { enum: SHAPES, description: 'rectangle, ellipse, diamond, text, arrow, line or frame.' },
  ref: string('A name for this new element that arrows (from/to) and frames (children) in the same call can use.', 100),
  x: number('Left edge. Leave x and y out to place it after the previous shape.'), y: number('Top edge.'),
  width: size('Width; fitted to the text when left out.'), height: size('Height; fitted to the text when left out.'),
  text: string('Label of a shape or arrow, the text of a text element, or the name of a frame.'),
  link: string('Link opened from the element: a URL or [[note]].', 2000),
  strokeColor: string('Stroke colour, for example #1971c2.', 40), backgroundColor: string('Fill colour, for example #a5d8ff.', 40),
  fontSize: { type: 'number', minimum: 4, maximum: 400, description: 'Font size of the text or label.' },
  from: string('Arrow or line start: the ref of a new element or the id of an existing one.', 100),
  to: string('Arrow or line end: the ref of a new element or the id of an existing one.', 100),
  children: { type: 'array', maxItems: MAX_ITEMS, items: { type: 'string', maxLength: 100 }, description: 'Frame members: refs of new elements or ids of existing ones.' }
}, ['type'])
export const changeSchema = object({
  id: string('Element id from inspect.', 100), text: string('New label, text or frame name; an empty label removes the words.'),
  x: number('New left edge.'), y: number('New top edge.'), width: size('New width.'), height: size('New height.'),
  link: { type: ['string', 'null'], maxLength: 2000, description: 'New link; null or "" removes it.' },
  strokeColor: string('New stroke colour.', 40), backgroundColor: string('New fill colour.', 40),
  delete: { type: 'boolean', description: 'Remove the element (and its label).' }
}, ['id'])
const describedSchema = object({ id: { type: 'string' }, type: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, link: { type: ['string', 'null'] }, frame: { type: ['string', 'null'] }, from: { type: ['string', 'null'] }, to: { type: ['string', 'null'] }, group: { type: ['string', 'null'] } }, ['id', 'type', 'text', 'x', 'y', 'width', 'height', 'link', 'frame', 'from', 'to', 'group'])
const inspectOutput = object({ path: { type: 'string' }, revision: { type: 'string' }, text: { type: 'string' }, elements: { type: 'array', items: describedSchema } }, ['path', 'revision', 'text', 'elements'])
const editOutput = object({ path: { type: 'string' }, revision: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } }, refs: { type: 'object', additionalProperties: { type: 'string' } } }, ['path', 'revision', 'ids'])

const validate = (raw: unknown, allowed: string[]): Record<string, unknown> => {
  const input = (raw ?? {}) as Record<string, unknown>
  if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !allowed.includes(key))) throw refused(`Expected { ${allowed.join(', ')} }.`, 'INVALID_INPUT')
  if (input.path !== undefined && typeof input.path !== 'string') throw refused('Invalid path.', 'INVALID_INPUT')
  if (input.expectedRevision !== undefined && typeof input.expectedRevision !== 'string') throw refused('Invalid expectedRevision.', 'INVALID_INPUT')
  return input
}
const list = <T>(value: unknown, field: string, check: (item: Record<string, unknown>) => boolean): T[] => {
  if (!Array.isArray(value) || value.length > MAX_ITEMS || value.some((item) => !item || typeof item !== 'object' || Array.isArray(item) || !check(item as Record<string, unknown>))) throw refused(`Invalid ${field}.`, 'INVALID_INPUT')
  return value as T[]
}
const finite = (value: unknown) => value === undefined || (typeof value === 'number' && Number.isFinite(value))
const optionalString = (value: unknown) => value === undefined || typeof value === 'string'
const shapeValid = (item: Record<string, unknown>) => SHAPES.includes(item.type as ShapeType) && ['x', 'y', 'width', 'height', 'fontSize'].every((key) => finite(item[key])) && ['ref', 'text', 'link', 'strokeColor', 'backgroundColor', 'from', 'to'].every((key) => optionalString(item[key])) && (item.children === undefined || (Array.isArray(item.children) && item.children.every((child) => typeof child === 'string'))) && Object.keys(item).every((key) => key in (shapeSchema.properties as object)) && (!CONNECTORS.has(item.type as string) || (typeof item.from === 'string' && typeof item.to === 'string'))
const changeValid = (item: Record<string, unknown>) => typeof item.id === 'string' && ['x', 'y', 'width', 'height'].every((key) => finite(item[key])) && ['text', 'strokeColor', 'backgroundColor'].every((key) => optionalString(item[key])) && (item.link === undefined || item.link === null || typeof item.link === 'string') && (item.delete === undefined || typeof item.delete === 'boolean') && Object.keys(item).every((key) => key in (changeSchema.properties as object))

async function edit(api: ValleyPluginApi, path: string, expected: string | undefined, apply: (scene: RawScene) => { elements: Element[]; ids: string[]; refs?: Record<string, string> }) {
  const current = await readDrawing(api, path)
  const next = apply(current.scene)
  const result = await updateDrawing(api, path, { elements: next.elements as RawScene['elements'] }, expected ?? current.revision)
  return { value: { path, revision: result.value.revision, ids: next.ids, ...(next.refs ? { refs: next.refs } : {}) }, revert: result.revert }
}

export function registerAgentCommands(api: ValleyPluginApi): () => void {
  const register = <I, O, E extends 'read' | 'write' | 'execute'>(command: PluginCommand<I, O, E> & { outputSchema: Record<string, unknown> }) => api.commands.register(command)
  const offInspect = register<{ path?: string }, { path: string; revision: string; text: string; elements: DescribedElement[] }, 'read'>({
    id: 'inspect', label: 'Excalidraw: Describe drawing', labelKey: 'excalidraw.command.inspect', paletteSafe: false, sideEffect: 'read', idempotent: true,
    input: { schema: object({ path: pathField }), parse: (raw) => validate(raw, ['path']) as { path?: string } },
    outputSchema: inspectOutput,
    run: async ({ path }) => {
      const target = pathOrActive(api, path)
      const { scene, revision } = await readDrawing(api, target)
      return { path: target, revision, ...describeDrawing(target, scene.elements ?? []) }
    }
  })
  const offInsert = register<{ path?: string; expectedRevision?: string; elements: ShapeSpec[]; layout?: 'column' | 'row' }, { path: string; revision: string; ids: string[]; refs?: Record<string, string> }, 'write'>({
    id: 'insert-elements', label: 'Excalidraw: Add shapes to drawing', labelKey: 'excalidraw.command.insertElements', paletteSafe: false, sideEffect: 'write',
    input: {
      schema: object({ path: pathField, expectedRevision: revisionField, elements: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: shapeSchema }, layout: { enum: ['column', 'row'], description: 'How shapes without a position are placed: one under the other (default) or side by side.' } }, ['elements']),
      parse: (raw) => {
        const input = validate(raw, ['path', 'expectedRevision', 'elements', 'layout'])
        if (input.layout !== undefined && input.layout !== 'column' && input.layout !== 'row') throw refused('Invalid layout.', 'INVALID_INPUT')
        return { ...input, elements: list<ShapeSpec>(input.elements, 'elements', shapeValid) } as { path?: string; expectedRevision?: string; elements: ShapeSpec[]; layout?: 'column' | 'row' }
      }
    },
    outputSchema: editOutput,
    revision: async ({ path }) => (await readDrawing(api, pathOrActive(api, path))).revision,
    preview: ({ path, elements }) => ({ path: path ?? api.getState().activePath, add: elements.length }),
    run: ({ path, expectedRevision, elements, layout }) => edit(api, pathOrActive(api, path), expectedRevision, (scene) => insertShapes(scene.elements ?? [], elements, layout))
  })
  const offEdit = register<{ path?: string; expectedRevision?: string; changes: ElementChange[] }, { path: string; revision: string; ids: string[] }, 'write'>({
    id: 'edit-elements', label: 'Excalidraw: Edit drawing elements', labelKey: 'excalidraw.command.editElements', paletteSafe: false, sideEffect: 'write',
    input: {
      schema: object({ path: pathField, expectedRevision: revisionField, changes: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: changeSchema } }, ['changes']),
      parse: (raw) => { const input = validate(raw, ['path', 'expectedRevision', 'changes']); return { ...input, changes: list<ElementChange>(input.changes, 'changes', changeValid) } as { path?: string; expectedRevision?: string; changes: ElementChange[] } }
    },
    outputSchema: editOutput,
    revision: async ({ path }) => (await readDrawing(api, pathOrActive(api, path))).revision,
    preview: ({ path, changes }) => ({ path: path ?? api.getState().activePath, change: changes.length }),
    run: ({ path, expectedRevision, changes }) => edit(api, pathOrActive(api, path), expectedRevision, (scene) => { const result = editElements(scene.elements ?? [], changes); return { elements: result.elements, ids: result.changed } })
  })
  return () => { offInspect(); offInsert(); offEdit() }
}

async function run<T>(api: ValleyPluginApi, id: string, input: unknown, context?: AgentToolExecutionContext): Promise<T> {
  const result = await api.commands.executeOwn(id, input, { ...context, autonomous: true })
  if (!result.ok) throw new Error(result.error.message)
  return result.value as T
}
const pick = (args: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((key) => args[key] !== undefined).map((key) => [key, args[key]]))

/** The Assistant's view of drawings: list, read as text, create, add shapes and edit elements, each through the plugin's own commands. */
export function drawingAgentTools(api: ValleyPluginApi): AgentToolProvider {
  return createAgentToolProvider([
    {
      name: 'list_drawings',
      description: 'List Excalidraw drawings in the realm, newest first. Optionally filter by a folder or by words in the path.',
      parameters: object({ folder: string('Only drawings in this folder.', 1024), query: string('Words that must occur in the path.', 200) }),
      sideEffect: 'read',
      run: async (args) => {
        const folder = typeof args.folder === 'string' ? args.folder.replace(/\/+$/, '') : ''
        const words = typeof args.query === 'string' ? args.query.toLowerCase().split(/\s+/).filter(Boolean) : []
        const entries = (await listRealmEntries(api, folder, isDrawingPath, 20_000, true))
          .filter((entry) => words.every((word) => entry.relPath.toLowerCase().includes(word)))
          .sort((left, right) => right.mtimeMs - left.mtimeMs || left.relPath.localeCompare(right.relPath))
        if (!entries.length) return 'No drawings found.'
        const shown = entries.slice(0, 200).map((entry) => `- ${entry.relPath}`)
        return [`${entries.length} drawing${entries.length === 1 ? '' : 's'}:`, ...shown, ...(entries.length > shown.length ? [`… ${entries.length - shown.length} more.`] : [])].join('\n')
      }
    },
    {
      name: 'read_drawing',
      description: 'Read an Excalidraw drawing as text: every shape with its id, label, position, size and link, arrows with the shapes they connect, grouped by frame. Defaults to the drawing in the active tab.',
      parameters: object({ path: pathField }),
      sideEffect: 'read',
      commandId: 'inspect',
      run: async (args, context) => (await run<{ text: string }>(api, 'inspect', pick(args, ['path']), context)).text
    },
    {
      name: 'create_drawing',
      description: 'Create a new empty Excalidraw drawing (in the configured drawing folder, or in the given folder) and open it. Returns its path.',
      parameters: object({ folder: string('Realm folder for the new drawing.', 1024) }),
      sideEffect: 'write',
      commandId: 'create',
      run: async (args, context) => `Created ${(await run<{ relPath: string }>(api, 'create', pick(args, ['folder']), context)).relPath}.`
    },
    {
      name: 'add_to_drawing',
      description: 'Add shapes, text, frames and connecting arrows to an Excalidraw drawing, for example to turn an outline into a flowchart: give each shape a ref, then arrows with from/to refs (or ids from read_drawing). Shapes without x/y are laid out next to the existing content. Defaults to the drawing in the active tab.',
      parameters: object({ path: pathField, elements: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: shapeSchema }, layout: { enum: ['column', 'row'], description: 'Place unpositioned shapes one under the other (column, default) or side by side (row).' } }, ['elements']),
      sideEffect: 'write',
      commandId: 'insert-elements',
      run: async (args, context) => {
        const result = await run<{ path: string; ids: string[]; refs?: Record<string, string> }>(api, 'insert-elements', pick(args, ['path', 'elements', 'layout']), context)
        const refs = Object.entries(result.refs ?? {}).map(([ref, id]) => `${ref} → ${id}`)
        return `Added ${result.ids.length} element${result.ids.length === 1 ? '' : 's'} to ${result.path}.${refs.length ? `\nIds: ${refs.join(', ')}` : ''}`
      }
    },
    {
      name: 'edit_drawing',
      description: 'Change elements of an Excalidraw drawing by id (from read_drawing): new label text, position, size, colours or link, or delete them. Defaults to the drawing in the active tab.',
      parameters: object({ path: pathField, changes: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: changeSchema } }, ['changes']),
      sideEffect: 'write',
      commandId: 'edit-elements',
      run: async (args, context) => {
        const result = await run<{ path: string; ids: string[] }>(api, 'edit-elements', pick(args, ['path', 'changes']), context)
        return `Changed ${result.ids.length} element${result.ids.length === 1 ? '' : 's'} in ${result.path}.`
      }
    }
  ])
}
