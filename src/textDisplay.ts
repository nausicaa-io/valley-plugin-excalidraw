import type { ValleyPluginApi } from '@valley/plugin-sdk'

/**
 * How texts show their links and task boxes, on the canvas and in every picture of the drawing. Only what is painted
 * changes: the scene, the file on disk and the text the editor shows while typing keep the Markdown exactly as written.
 */
export interface TextDisplay { brackets: boolean; linkPrefix: string; urlPrefix: string; iconOpacity: number; parseTodo: boolean; todo: string; done: string }

export const DEFAULT_TEXT_DISPLAY: TextDisplay = { brackets: true, linkPrefix: '', urlPrefix: '', iconOpacity: 1, parseTodo: false, todo: '☐', done: '☑' }

const icon = (value: unknown, fallback: string): string => typeof value === 'string' && value.trim() ? value.trim() : fallback

export function textDisplaySettings(api: Pick<ValleyPluginApi, 'settings'> | undefined): TextDisplay {
  let raw: Record<string, unknown> = {}
  try { raw = api?.settings?.get() ?? {} } catch { raw = {} }
  const opacity = typeof raw.linkIconOpacity === 'number' && Number.isFinite(raw.linkIconOpacity) ? Math.min(100, Math.max(0, raw.linkIconOpacity)) / 100 : 1
  return {
    brackets: raw.linkBrackets !== false,
    linkPrefix: typeof raw.linkPrefix === 'string' ? raw.linkPrefix : '',
    urlPrefix: typeof raw.urlPrefix === 'string' ? raw.urlPrefix : '',
    iconOpacity: opacity,
    parseTodo: raw.parseTodo === true,
    todo: icon(raw.todoIcon, DEFAULT_TEXT_DISPLAY.todo),
    done: icon(raw.doneIcon, DEFAULT_TEXT_DISPLAY.done)
  }
}

const plainText = (display: TextDisplay) => display.brackets && !display.linkPrefix && !display.urlPrefix && !display.parseTodo

/** A displayed line and, for every displayed character (and the end), the character of the written line it shows. */
export interface DisplayedLine { text: string; source: number[] }

const LINE_PARTS = /(!?)\[\[([^\][\n]+)\]\]|\[([^\]\n]*)\]\(\s*(<[^>]+>|[^)\s]+)\s*\)|\bhttps?:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"]/g

/** One written line as the canvas shows it: task boxes as icons, wikilinks and Markdown links with prefixes, without brackets when asked. */
export function displayLine(line: string, display: TextDisplay): DisplayedLine {
  let text = ''
  const source: number[] = []
  const keep = (from: number, to: number) => { for (let at = from; at < to; at++) { text += line[at]; source.push(at) } }
  const put = (value: string, at: number) => { for (let index = 0; index < value.length; index++) { text += value[index]; source.push(at) } }
  let cursor = 0
  if (!plainText(display)) {
    const task = display.parseTodo ? /^(\s*)[-*+] \[([ xX])\] /.exec(line) : null
    if (task) { keep(0, task[1].length); put(`${task[2] === ' ' ? display.todo : display.done} `, task[1].length); cursor = task[0].length }
    const base = cursor
    for (const match of line.slice(base).matchAll(LINE_PARTS)) {
      const start = base + match.index!, end = start + match[0].length
      keep(cursor, start)
      if (match[2] !== undefined) {
        put(display.linkPrefix, start)
        const inner = match[2], open = start + match[1].length + 2, bar = inner.indexOf('|')
        const alias = bar >= 0 ? inner.slice(bar + 1) : ''
        if (display.brackets) keep(start, end)
        else if (alias.trim()) { const from = open + bar + 1 + (alias.length - alias.trimStart().length); keep(from, from + alias.trim().length) }
        else keep(open, open + (bar >= 0 ? bar : inner.length))
      } else if (match[3] !== undefined) {
        put(/^<?https?:\/\//i.test(match[4]) ? display.urlPrefix : display.linkPrefix, start)
        if (display.brackets || !match[3]) keep(start, end)
        else keep(start + 1, start + 1 + match[3].length)
      } else {
        put(display.urlPrefix, start)
        keep(start, end)
      }
      cursor = end
    }
  }
  keep(cursor, line.length)
  source.push(line.length)
  return { text, source }
}

/** Whether this display changes any text at all (the canvas icon opacity aside). */
export const changesText = (display: TextDisplay): boolean => !plainText(display)

/**
 * The scene as static pictures show it (note embeds, Canvas cards, hover previews, SVG exports): every text element's
 * lines in their display form. The written scene is not changed; a display that changes no text returns it as is.
 */
export function displayScene<T extends { elements?: unknown }>(scene: T, display: TextDisplay): T {
  if (plainText(display) || !Array.isArray(scene.elements)) return scene
  let changed = false
  const elements = scene.elements.map((element: unknown) => {
    const text = element && typeof element === 'object' ? element as { type?: unknown; text?: unknown; isDeleted?: unknown } : null
    if (!text || text.type !== 'text' || typeof text.text !== 'string' || text.isDeleted === true) return element
    const shown = text.text.split('\n').map((line) => displayLine(line, display).text).join('\n')
    if (shown === text.text) return element
    changed = true
    return { ...text, text: shown }
  })
  return changed ? { ...scene, elements } : scene
}

type DisplayWindow = Window & typeof globalThis & { __valleyTextDisplay?: { get: () => TextDisplay; users: number; restore: () => void } }

/**
 * Paint texts and link icons the way the settings ask, in one editor frame. The drawing's own text renderer marks its
 * canvas with a `dir` attribute before it writes a line, and its link icon comes from a cached canvas carrying the zoom
 * it was drawn for; nothing else in the frame is touched. Several editors in a frame share one installation.
 */
export function installTextDisplay(win: Window, get: () => TextDisplay): () => void {
  const target = win as DisplayWindow
  const existing = target.__valleyTextDisplay
  if (existing) { existing.get = get; existing.users++ }
  else {
    const proto = target.CanvasRenderingContext2D?.prototype
    if (!proto) return () => {}
    const fillText = proto.fillText, drawImage = proto.drawImage
    const state = { get, users: 1, restore: () => { proto.fillText = fillText; proto.drawImage = drawImage } }
    target.__valleyTextDisplay = state
    proto.fillText = function (this: CanvasRenderingContext2D, value: string, ...rest: [number, number, number?]) {
      const canvas = this.canvas as HTMLCanvasElement | undefined
      const shown = typeof value === 'string' && canvas?.hasAttribute?.('dir') ? displayLine(value, state.get()).text : value
      return (fillText as (text: string, ...args: [number, number, number?]) => void).call(this, shown, ...rest)
    }
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const image = args[0] as { tagName?: string } | undefined
      const opacity = image?.tagName === 'CANVAS' && Object.prototype.hasOwnProperty.call(image, 'zoom') ? state.get().iconOpacity : 1
      if (opacity >= 1) return (drawImage as (...values: unknown[]) => void).apply(this, args)
      const alpha = this.globalAlpha
      this.globalAlpha = alpha * opacity
      try { return (drawImage as (...values: unknown[]) => void).apply(this, args) } finally { this.globalAlpha = alpha }
    } as typeof proto.drawImage
  }
  let removed = false
  return () => {
    if (removed) return
    removed = true
    const state = target.__valleyTextDisplay
    if (!state) return
    if (--state.users > 0) return
    state.restore()
    delete target.__valleyTextDisplay
  }
}
