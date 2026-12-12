/**
 * SVG files as editable drawing elements: rectangles, ellipses, lines, polygons, paths (as lines following their
 * outline) and text, with their colours, stroke widths, transforms and opacity. The geometry comes from the browser's
 * own SVG engine (computed styles, transforms, path lengths), so CSS classes, `<use>` references and nested
 * transforms import the way they display.
 */

export interface ImportedElement {
  type: 'rectangle' | 'ellipse' | 'line' | 'text'
  x: number
  y: number
  width: number
  height: number
  points?: [number, number][]
  text?: string
  fontSize?: number
  fontFamily?: number
  strokeColor: string
  backgroundColor: string
  strokeWidth: number
  opacity: number
  roundness?: { type: number } | null
}
export interface SvgImport { elements: ImportedElement[]; width: number; height: number; skipped: number }

type Point = [number, number]
export interface Subpath { d: string; closed: boolean; vertices: Point[] | null }

const ARGUMENTS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }

/**
 * `d` split into its subpaths in absolute coordinates. A subpath made only of straight segments also lists its
 * vertices, so it imports exactly instead of sampled.
 */
export function splitPath(d: string): Subpath[] {
  const tokens = d.match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? []
  const subpaths: Subpath[] = []
  let current: { parts: string[]; closed: boolean; vertices: Point[] | null } | null = null
  let x = 0, y = 0, startX = 0, startY = 0, index = 0, command = ''
  const finish = () => { if (current && current.parts.length > 1) subpaths.push({ d: current.parts.join(' '), closed: current.closed, vertices: current.vertices }); current = null }
  const number = (): number => {
    const token = tokens[index++]
    if (token === undefined || /[a-z]/i.test(token)) throw new Error('Invalid path data')
    return Number(token)
  }
  // Arc flags may be written without separators (`a1 1 0 00 1 1`): read them one digit at a time.
  const flag = (): number => {
    const token = tokens[index]
    if (token === undefined || !/^[01]/.test(token)) throw new Error('Invalid arc flag')
    if (token.length === 1) { index++; return Number(token) }
    tokens[index] = token.slice(1)
    return Number(token[0])
  }
  while (index < tokens.length) {
    if (/^[a-z]$/i.test(tokens[index])) command = tokens[index++]
    else if (!command) throw new Error('Invalid path data')
    const lower = command.toLowerCase(), relative = command !== command.toUpperCase()
    if (lower === 'z') {
      if (current) { current.parts.push('Z'); current.closed = true; current.vertices?.push([startX, startY]) }
      x = startX; y = startY
      finish()
      command = ''
      continue
    }
    if (!(lower in ARGUMENTS)) throw new Error('Invalid path data')
    if (lower === 'm') {
      finish()
      x = (relative ? x : 0) + number(); y = (relative ? y : 0) + number()
      startX = x; startY = y
      current = { parts: [`M ${x} ${y}`], closed: false, vertices: [[x, y]] }
      command = relative ? 'l' : 'L'
      continue
    }
    if (!current) current = { parts: [`M ${x} ${y}`], closed: false, vertices: [[x, y]] }
    const open = current as { parts: string[]; closed: boolean; vertices: Point[] | null }
    if (lower === 'h' || lower === 'v' || lower === 'l') {
      if (lower === 'h') x = (relative ? x : 0) + number()
      else if (lower === 'v') y = (relative ? y : 0) + number()
      else { x = (relative ? x : 0) + number(); y = (relative ? y : 0) + number() }
      open.parts.push(`L ${x} ${y}`)
      open.vertices?.push([x, y])
      continue
    }
    const values: number[] = []
    if (lower === 'a') {
      values.push(number(), number(), number(), flag(), flag())
      x = (relative ? x : 0) + number(); y = (relative ? y : 0) + number()
      values.push(x, y)
    } else {
      const pairs = ARGUMENTS[lower] / 2
      for (let pair = 0; pair < pairs; pair++) values.push((relative ? x : 0) + number(), (relative ? y : 0) + number())
      x = values[values.length - 2]; y = values[values.length - 1]
    }
    open.parts.push(`${lower.toUpperCase()} ${values.join(' ')}`)
    open.vertices = null
  }
  finish()
  return subpaths
}

/** `points` with the ones that lie within `tolerance` of the line through their neighbours left out (Ramer–Douglas–Peucker). */
export function simplifyPoints(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()!
    const [ax, ay] = points[first], [bx, by] = points[last]
    const length = Math.hypot(bx - ax, by - ay)
    let farthest = -1, distance = tolerance
    for (let index = first + 1; index < last; index++) {
      const [px, py] = points[index]
      const away = length ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length : Math.hypot(px - ax, py - ay)
      if (away > distance) { distance = away; farthest = index }
    }
    if (farthest >= 0) { keep[farthest] = 1; stack.push([first, farthest], [farthest, last]) }
  }
  return points.filter((_point, index) => keep[index])
}

/** A computed CSS colour as `#rrggbb`, `transparent` for none; `alpha` reports its own transparency. */
export function cssColor(value: string): { color: string; alpha: number } {
  const text = value.trim().toLowerCase()
  if (!text || text === 'none' || text === 'transparent') return { color: 'transparent', alpha: 0 }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(text)
  if (rgb) {
    const hex = rgb.slice(1, 4).map((part) => Math.max(0, Math.min(255, Math.round(Number(part)))).toString(16).padStart(2, '0')).join('')
    const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : Number(rgb[4])
    return alpha === 0 ? { color: 'transparent', alpha: 0 } : { color: `#${hex}`, alpha }
  }
  if (/^#[\da-f]{3,8}$/.test(text)) {
    const digits = text.length <= 5 ? [...text.slice(1)].map((digit) => digit + digit).join('') : text.slice(1)
    return { color: `#${digits.slice(0, 6)}`, alpha: digits.length === 8 ? parseInt(digits.slice(6), 16) / 255 : 1 }
  }
  return { color: text, alpha: 1 }
}

const SHAPES = 'rect, circle, ellipse, line, polyline, polygon, path, text'
const HIDDEN_PARENTS = 'defs, clipPath, mask, marker, pattern, symbol, linearGradient, radialGradient, filter, metadata, title, desc'
const SVG_NS = 'http://www.w3.org/2000/svg'
const PRESENTATION = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'style', 'class', 'font-size', 'font-family', 'color']

/** Replace every `<use>` with a group holding a copy of what it references, so the copy has its own geometry. */
function expandUses(svg: SVGSVGElement): void {
  for (let round = 0; round < 6; round++) {
    const uses = [...svg.querySelectorAll('use')]
    if (!uses.length) return
    for (const use of uses) {
      const href = use.getAttribute('href') ?? use.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''
      const target = href.startsWith('#') ? svg.querySelector(`[id="${CSS.escape(href.slice(1))}"]`) : null
      const group = svg.ownerDocument.createElementNS(SVG_NS, 'g')
      const offset = `translate(${Number(use.getAttribute('x') ?? 0) || 0} ${Number(use.getAttribute('y') ?? 0) || 0})`
      group.setAttribute('transform', `${use.getAttribute('transform') ?? ''} ${offset}`.trim())
      for (const name of PRESENTATION) { const value = use.getAttribute(name); if (value !== null) group.setAttribute(name, value) }
      if (target && !target.contains(use)) {
        if (target.localName === 'symbol' || target.localName === 'svg') for (const child of [...target.childNodes]) group.appendChild(child.cloneNode(true))
        else { const copy = target.cloneNode(true) as Element; copy.removeAttribute('id'); group.appendChild(copy) }
      }
      use.replaceWith(group)
    }
  }
}

let styleOf = (element: Element): CSSStyleDeclaration => getComputedStyle(element)

const opacityOf = (element: Element, root: Element): number => {
  let opacity = 1
  for (let node: Element | null = element; node && node !== root.parentElement; node = node.parentElement) { const value = styleOf(node).opacity; opacity *= value === '' ? 1 : Number(value) }
  return opacity
}

/** The colour of a gradient or pattern fill (`url(#id)`): its first stop, so a gradient imports as its starting colour. */
function paint(value: string, svg: SVGSVGElement): { color: string; alpha: number } {
  const reference = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(value)
  if (!reference) return cssColor(value)
  const stop = svg.querySelector(`[id="${CSS.escape(reference[1])}"] stop`)
  return stop ? cssColor(styleOf(stop).stopColor || stop.getAttribute('stop-color') || '#000000') : { color: '#000000', alpha: 1 }
}

/** Parse `content` and turn what it draws into elements; `skipped` counts images, embedded HTML and broken shapes left out. */
export function importSvg(content: string, owner: Document): SvgImport {
  const parsed = new DOMParser().parseFromString(content, 'image/svg+xml')
  if (parsed.querySelector('parsererror') || parsed.documentElement.localName !== 'svg') throw new Error('Invalid SVG file')
  const svg = owner.importNode(parsed.documentElement, true) as unknown as SVGSVGElement
  const view = owner.defaultView ?? window
  styleOf = (element) => view.getComputedStyle(element)
  let skipped = 0
  for (const node of [...svg.querySelectorAll('script, foreignObject, image, iframe, video, audio')]) { if (!node.closest(HIDDEN_PARENTS)) skipped++; node.remove() }
  const viewBox = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (!svg.getAttribute('width') && viewBox?.length === 4) svg.setAttribute('width', String(viewBox[2]))
  if (!svg.getAttribute('height') && viewBox?.length === 4) svg.setAttribute('height', String(viewBox[3]))
  const holder = owner.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText = 'position:fixed;left:-100000px;top:0;opacity:0;pointer-events:none;contain:strict;width:4000px;height:4000px'
  holder.appendChild(svg)
  owner.body.appendChild(holder)
  try {
    expandUses(svg)
    const root = svg.getScreenCTM()?.inverse()
    if (!root) throw new Error('Invalid SVG file')
    const elements: ImportedElement[] = []
    for (const node of [...svg.querySelectorAll(SHAPES)] as SVGGraphicsElement[]) {
      if (node.closest(HIDDEN_PARENTS) || (node.localName !== 'text' && node.closest('text'))) continue
      const style = styleOf(node)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      try {
        const screen = node.getScreenCTM()
        if (!screen) { skipped++; continue }
        const m = root.multiply(screen)
        const at = (px: number, py: number): Point => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]
        const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1
        const fill = paint(style.fill, svg), stroke = paint(style.stroke, svg)
        const fillAlpha = fill.alpha * (Number(style.fillOpacity) || (style.fillOpacity === '0' ? 0 : 1))
        const strokeAlpha = stroke.alpha * (Number(style.strokeOpacity) || (style.strokeOpacity === '0' ? 0 : 1))
        const opacity = opacityOf(node, svg) * (fillAlpha > 0 ? fillAlpha : strokeAlpha > 0 ? strokeAlpha : 1)
        if (opacity <= 0) continue
        const strokeWidth = stroke.color === 'transparent' || strokeAlpha === 0 ? 1 : Math.max(0.5, (parseFloat(style.strokeWidth) || 1) * scale)
        const base = { strokeColor: strokeAlpha > 0 ? stroke.color : 'transparent', backgroundColor: fillAlpha > 0 ? fill.color : 'transparent', strokeWidth, opacity: Math.round(Math.min(1, opacity) * 100) }
        const axisAligned = Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6
        const box = (left: number, top: number, width: number, height: number) => {
          const [x1, y1] = at(left, top), [x2, y2] = at(left + width, top + height)
          return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
        }
        const addLine = (points: Point[], closed: boolean) => {
          const clean = simplifyPoints(points, 0.35)
          if (clean.length < 2) return
          if (closed && (clean[0][0] !== clean[clean.length - 1][0] || clean[0][1] !== clean[clean.length - 1][1])) clean.push([...clean[0]] as Point)
          const [ox, oy] = clean[0], xs = clean.map((point) => point[0]), ys = clean.map((point) => point[1])
          elements.push({ type: 'line', ...base, backgroundColor: closed ? base.backgroundColor : 'transparent', strokeColor: !closed && base.strokeColor === 'transparent' ? base.backgroundColor : base.strokeColor, x: ox, y: oy, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), points: clean.map(([px, py]) => [px - ox, py - oy] as Point) })
        }
        const length = (attribute: string, fallback = 0) => { const value = (node as unknown as Record<string, { baseVal?: { value: number } }>)[attribute]?.baseVal?.value; return typeof value === 'number' ? value : Number(node.getAttribute(attribute)) || fallback }
        if (node.localName === 'rect') {
          const x = length('x'), y = length('y'), width = length('width'), height = length('height'), rx = length('rx') || length('ry')
          if (width <= 0 || height <= 0) continue
          if (axisAligned) elements.push({ type: 'rectangle', ...base, ...box(x, y, width, height), roundness: rx > 0 ? { type: 3 } : null })
          else addLine([at(x, y), at(x + width, y), at(x + width, y + height), at(x, y + height)], true)
        } else if (node.localName === 'circle' || node.localName === 'ellipse') {
          const cx = length('cx'), cy = length('cy'), rx = node.localName === 'circle' ? length('r') : length('rx'), ry = node.localName === 'circle' ? rx : length('ry')
          if (rx <= 0 || ry <= 0) continue
          if (axisAligned) elements.push({ type: 'ellipse', ...base, ...box(cx - rx, cy - ry, rx * 2, ry * 2) })
          else addLine(Array.from({ length: 64 }, (_value, step) => at(cx + rx * Math.cos(step / 32 * Math.PI), cy + ry * Math.sin(step / 32 * Math.PI))), true)
        } else if (node.localName === 'line') {
          addLine([at(length('x1'), length('y1')), at(length('x2'), length('y2'))], false)
        } else if (node.localName === 'polyline' || node.localName === 'polygon') {
          const values = (node.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number).filter((value) => Number.isFinite(value))
          const points: Point[] = []
          for (let index = 0; index + 1 < values.length; index += 2) points.push(at(values[index], values[index + 1]))
          addLine(points, node.localName === 'polygon' || base.backgroundColor !== 'transparent')
        } else if (node.localName === 'path') {
          for (const part of splitPath(node.getAttribute('d') ?? '')) {
            const closed = part.closed || base.backgroundColor !== 'transparent'
            if (part.vertices) { addLine(part.vertices.map(([px, py]) => at(px, py)), closed); continue }
            const probe = owner.createElementNS(SVG_NS, 'path') as SVGPathElement
            probe.setAttribute('d', part.d)
            svg.appendChild(probe)
            try {
              const total = probe.getTotalLength()
              const steps = Math.max(8, Math.min(1500, Math.ceil(total * scale / 1.5)))
              const points: Point[] = []
              for (let step = 0; step <= steps; step++) { const point = probe.getPointAtLength(total * step / steps); points.push(at(point.x, point.y)) }
              addLine(points, closed)
            } finally { probe.remove() }
          }
        } else if (node.localName === 'text') {
          const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (!text) continue
          const bounds = node.getBBox(), area = box(bounds.x, bounds.y, bounds.width, bounds.height)
          const family = style.fontFamily.toLowerCase()
          elements.push({ type: 'text', ...base, strokeColor: fillAlpha > 0 ? fill.color : base.strokeColor, backgroundColor: 'transparent', ...area, text, fontSize: Math.max(4, (parseFloat(style.fontSize) || 16) * scale), fontFamily: /mono|courier|consol|menlo/.test(family) ? 3 : 2 })
        }
      } catch { skipped++ }
    }
    const xs = elements.flatMap((element) => [element.x, element.x + (element.points ? 0 : element.width)].concat(element.points?.map(([px]) => element.x + px) ?? []))
    const ys = elements.flatMap((element) => [element.y, element.y + (element.points ? 0 : element.height)].concat(element.points?.map(([, py]) => element.y + py) ?? []))
    const left = xs.length ? Math.min(...xs) : 0, top = ys.length ? Math.min(...ys) : 0
    for (const element of elements) { element.x -= left; element.y -= top }
    return { elements, width: xs.length ? Math.max(...xs) - left : 0, height: ys.length ? Math.max(...ys) - top : 0, skipped }
  } finally { holder.remove() }
}
