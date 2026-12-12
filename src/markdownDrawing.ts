/**
 * Markdown drawing files (`.excalidraw.md`): a Markdown note whose frontmatter marks it as a drawing and whose
 * data section carries the scene. The layout follows the common Markdown drawing format so files stay portable:
 *
 *   ---
 *   excalidraw-plugin: parsed
 *   ---
 *   (optional notes written above the data, kept as is)
 *   # Excalidraw Data
 *   ## Text Elements
 *   Hello ^textElementId
 *   [[Note]] ^linkedShapeId
 *   ## Embedded Files
 *   fileId: [[image.png]]
 *   %%
 *   ## Drawing
 *   ```compressed-json      (LZ-string base64, wrapped every 256 characters) or ```json
 *   …
 *   ```
 *   %%
 *
 * Text, links and file references are readable Markdown, so the realm index sees `[[links]]` from drawings as
 * ordinary backlinks. A Text Elements entry is a text element's text, or the link of any other element. Edits made
 * to that section in a Markdown editor win over the JSON on the next load (an `## Element Links` section with
 * `id: link` lines is read too). Images listed under Embedded Files are stored as realm files, not inside the JSON.
 */
import { compressToBase64, decompressFromBase64 } from 'lz-string'
import { SCENE_SOURCE, type RawScene } from './sceneSerialization'

export const MARKDOWN_DRAWING_EXTENSION = '.excalidraw.md'
export const DRAWING_FRONTMATTER_KEY = 'excalidraw-plugin'
const COMPRESSED_LINE = 256

export interface MarkdownDrawing {
  scene: RawScene
  /** Frontmatter body without the `---` fences ('' when the file has none). */
  frontmatter: string
  /** Notes written above the data section, kept verbatim. */
  body: string
  texts: Map<string, string>
  links: Map<string, string>
  /** `fileId → reference` (`[[path]]`, `[[path|alias]]` or a URL) of images stored outside the JSON. */
  embedded: Map<string, string>
  compressed: boolean
}

export function isMarkdownDrawingPath(path: string): boolean {
  return path.toLowerCase().endsWith(MARKDOWN_DRAWING_EXTENSION)
}

function splitFrontmatter(content: string): { frontmatter: string; rest: string } {
  const normalized = content.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(normalized)
  return match ? { frontmatter: match[1], rest: normalized.slice(match[0].length) } : { frontmatter: '', rest: normalized }
}

/** Index of the first line that belongs to the drawing data (the data heading, a section or the hidden drawing). */
function dataStart(rest: string): number {
  const patterns = [/^# Excalidraw Data[ \t]*$/m, /^## Text Elements[ \t]*$/m, /^## Element Links[ \t]*$/m, /^## Embedded Files[ \t]*$/m, /^%%[ \t]*\n(?:[^\n]*\n)*?## Drawing[ \t]*$/m, /^## Drawing[ \t]*$/m]
  let start = rest.length
  for (const pattern of patterns) {
    const match = pattern.exec(rest)
    if (match && match.index < start) start = match.index
  }
  return start
}

function section(rest: string, heading: string): string | null {
  const match = new RegExp(`^## ${heading}[ \\t]*\\n`, 'm').exec(rest)
  if (!match) return null
  const after = rest.slice(match.index + match[0].length)
  // Text elements may themselves start with `#`, so only the data's own headings and the hidden block end a section.
  const end = /^(?:## (?:Text Elements|Element Links|Embedded Files|Drawing)[ \t]*$|%%[ \t]*$)/m.exec(after)
  return end ? after.slice(0, end.index) : after
}

/** How a text element reads in the Text Elements section: leading blank lines cannot survive the section layout. */
const sectionText = (text: string): string => text.replace(/^(?:[ \t]*\n)+/, '')

function parseTexts(raw: string | null): Map<string, string> {
  const texts = new Map<string, string>()
  if (!raw) return texts
  let pending: string[] = []
  for (const line of raw.split('\n')) {
    const marker = / \^([\w-]+)[ \t]*$/.exec(line)
    if (marker) {
      pending.push(line.slice(0, marker.index))
      while (pending.length && !pending[0].trim()) pending.shift()
      texts.set(marker[1], pending.join('\n'))
      pending = []
    } else pending.push(line)
  }
  return texts
}

function parsePairs(raw: string | null): Map<string, string> {
  const pairs = new Map<string, string>()
  for (const line of raw?.split('\n') ?? []) {
    const match = /^([\w-]+):[ \t]*(.+?)[ \t]*$/.exec(line)
    if (match) pairs.set(match[1], match[2])
  }
  return pairs
}

/** The scene JSON of a Markdown drawing, or `null` when the file holds no drawing block. */
function drawingJson(rest: string): { json: string; compressed: boolean } | null {
  const blocks = [...rest.matchAll(/^## Drawing[ \t]*\n```(compressed-json|json)[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm)]
  const block = blocks.at(-1)
  if (!block) return null
  if (block[1] === 'json') return { json: block[2], compressed: false }
  const json = decompressFromBase64(block[2].replace(/\s+/g, ''))
  if (!json) throw new Error('The compressed drawing data is damaged.')
  return { json, compressed: true }
}

/**
 * Read a Markdown drawing. An empty file or a note with only frontmatter opens as an empty drawing; anything
 * else without a drawing block is refused so a plain note is never mistaken for an empty scene.
 */
/** Frontmatter, the notes above the data and the image references of any Markdown file, drawing data or not. */
function markdownLayout(content: string): { frontmatter: string; rest: string; start: number; body: string; embedded: Map<string, string> } {
  const { frontmatter, rest } = splitFrontmatter(content)
  const start = dataStart(rest)
  const body = rest.slice(0, start).replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '')
  return { frontmatter, rest, start, body, embedded: parsePairs(section(rest, 'Embedded Files')) }
}

export function parseMarkdownDrawing(content: string): MarkdownDrawing {
  const { frontmatter, rest, start, body, embedded } = markdownLayout(content)
  const data = drawingJson(rest)
  if (!data && (body.trim() || rest.slice(start).trim())) throw new Error('The Markdown file contains no drawing data.')
  const parsed = data ? JSON.parse(data.json) as Record<string, unknown> : { type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The drawing data is not a scene.')
  const texts = parseTexts(section(rest, 'Text Elements'))
  const links = parsePairs(section(rest, 'Element Links'))
  const elements = Array.isArray(parsed.elements) ? parsed.elements.map((raw) => {
    const element = raw as Record<string, unknown>
    if (!element || typeof element !== 'object' || typeof element.id !== 'string') return raw
    let next = element
    const text = texts.get(element.id)
    if (element.type === 'text' && text !== undefined && text !== sectionText(String(element.originalText ?? element.text ?? ''))) next = { ...next, text, originalText: text }
    const link = links.get(element.id) ?? (element.type !== 'text' && text?.trim() ? text.trim() : undefined)
    if (link !== undefined && link !== element.link) next = { ...next, link }
    return next
  }) : parsed.elements
  return { scene: { ...parsed, elements } as RawScene, frontmatter, body, texts, links, embedded, compressed: data?.compressed ?? true }
}

function ensureFrontmatter(frontmatter: string): string {
  const lines = frontmatter.replace(/^\s*\n|\n\s*$/g, '').split('\n').filter((line, index, all) => all.length > 1 || line.trim())
  if (!lines.some((line) => new RegExp(`^${DRAWING_FRONTMATTER_KEY}:`).test(line))) lines.unshift(`${DRAWING_FRONTMATTER_KEY}: parsed`)
  if (!lines.some((line) => /^tags:/.test(line))) lines.push('tags: [excalidraw]')
  return lines.join('\n')
}

export interface MarkdownDrawingOptions { compress: boolean }

function compressedBlock(json: string): string {
  const packed = compressToBase64(json)
  const lines: string[] = []
  for (let index = 0; index < packed.length; index += COMPRESSED_LINE) lines.push(packed.slice(index, index + COMPRESSED_LINE))
  return lines.join('\n\n')
}

/**
 * Write `scene` as a Markdown drawing. Frontmatter and the notes above the data of `previous` are kept, and
 * images `previous` referenced as realm files stay references (their image data is left out of the JSON).
 */
export function serializeMarkdownDrawing(scene: RawScene, previous: string | null | undefined, options: MarkdownDrawingOptions): string {
  // A previous file without readable drawing data (a note being turned into a drawing) still keeps its notes.
  const prior = previous ? markdownLayout(previous) : null
  const elements = (scene.elements ?? []) as Record<string, unknown>[]
  const live = elements.filter((element) => element && !element.isDeleted)
  const texts = live.filter((element) => typeof element.id === 'string' && (element.type === 'text'
    || (typeof element.link === 'string' && element.link.trim() && !element.link.includes('\n'))))
    .map((element) => `${element.type === 'text' ? sectionText(String(element.originalText ?? element.text ?? '')) : String(element.link).trim()} ^${element.id}`)
  const imageFiles = new Set(live.filter((element) => element.type === 'image' && typeof element.fileId === 'string').map((element) => element.fileId as string))
  const embedded = [...(prior?.embedded ?? new Map<string, string>())].filter(([id]) => imageFiles.has(id))
  // Images inserted from the realm stay references to their file, like the ones the file already listed.
  // Formulas stay their LaTeX, PDF pages a link to their page.
  for (const element of live) {
    const data = (element.customData ?? {}) as { realmFile?: unknown; pdfPage?: unknown; latex?: unknown }
    if (element.type !== 'image' || typeof element.fileId !== 'string' || embedded.some(([id]) => id === element.fileId)) continue
    if (typeof data.realmFile === 'string' && data.realmFile) embedded.push([element.fileId, `[[${data.realmFile}${typeof data.pdfPage === 'number' ? `#page=${data.pdfPage}` : ''}]]`])
    else if (typeof data.latex === 'string' && data.latex.trim() && !/[\r\n]/.test(data.latex) && !data.latex.includes('$$')) embedded.push([element.fileId, `$$${data.latex}$$`])
  }
  const referenced = new Set(embedded.map(([id]) => id))
  const files = Object.fromEntries(Object.entries(scene.files ?? {}).filter(([id]) => !referenced.has(id)))
  const json = JSON.stringify({ ...scene, files }, null, options.compress ? undefined : '\t')
  const parts = [`---\n${ensureFrontmatter(prior?.frontmatter ?? '')}\n---\n`]
  if (prior?.body) parts.push(`${prior.body}\n`)
  parts.push('# Excalidraw Data\n')
  if (texts.length) parts.push(`## Text Elements\n${texts.join('\n\n')}\n`)
  if (embedded.length) parts.push(`## Embedded Files\n${embedded.map(([id, reference]) => `${id}: ${reference}`).join('\n')}\n`)
  parts.push(`%%\n## Drawing\n\`\`\`${options.compress ? 'compressed-json' : 'json'}\n${options.compress ? compressedBlock(json) : json}\n\`\`\`\n%%\n`)
  return parts.join('\n')
}

/** The LaTeX of a formula reference (`$$e=mc^2$$`), or null for any other reference. */
export function embeddedFormula(reference: string): string | null {
  const formula = /^\$\$([\s\S]*)\$\$$/.exec(reference.trim())
  return formula && formula[1].trim() ? formula[1] : null
}

/** The page a PDF reference names (`[[paper.pdf#page=3]]`), or null. */
export function embeddedPage(reference: string): number | null {
  const page = /^!?\[\[[^\]|#]+#page=(\d+)(?:\|[^\]]*)?\]\]$/.exec(reference.trim())
  return page ? Number(page[1]) : null
}

/** The realm path an Embedded Files reference names (`[[path]]`, `[[path|alias]]`, `![[path]]`), or null for URLs. */
export function embeddedFileTarget(reference: string): string | null {
  const wikilink = /^!?\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(reference.trim())
  return wikilink ? wikilink[1].trim() : null
}

export const EMPTY_MARKDOWN_DRAWING = serializeMarkdownDrawing({ type: 'excalidraw', version: 2, source: SCENE_SOURCE, elements: [], appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files: {} } as RawScene, null, { compress: true })

/** One top-level frontmatter property: its name and its value as written (a block list reads as `[a, b]`). */
export interface FrontmatterProperty { key: string; value: string }

interface FrontmatterBlock { key: string; start: number; end: number; value: string }

function frontmatterBlocks(lines: string[]): FrontmatterBlock[] {
  const blocks: FrontmatterBlock[] = []
  for (let index = 0; index < lines.length; index++) {
    const match = /^([^\s#:-][^:]*?|-[^\s:][^:]*?)[ \t]*:(?:[ \t]+(.*?))?[ \t]*$/.exec(lines[index])
    if (!match) { if (blocks.length && lines[index].trim()) blocks.at(-1)!.end = index + 1; continue }
    blocks.push({ key: match[1], start: index, end: index + 1, value: match[2] ?? '' })
  }
  for (const block of blocks) {
    if (block.end === block.start + 1) continue
    const nested = lines.slice(block.start + 1, block.end).filter((line) => line.trim())
    // A block scalar (`notes: |`) reads as its text.
    if (/^[|>][-+]?$/.test(block.value)) { block.value = nested.map((line) => line.trim()).join('\n'); continue }
    if (block.value) continue
    const items = nested.map((line) => /^\s*-\s+(.*)$/.exec(line)?.[1] ?? /^\s*-\s*$/.exec(line)?.[0].trim() ?? null)
    block.value = items.every((item) => item !== null) ? `[${items.map((item) => item === '-' ? '' : item).join(', ')}]` : nested.map((line) => line.trim()).join('\n')
  }
  return blocks
}

/** The top-level properties of a Markdown drawing's frontmatter, in file order. */
export function frontmatterProperties(content: string): FrontmatterProperty[] {
  const { frontmatter } = splitFrontmatter(content)
  return frontmatter ? frontmatterBlocks(frontmatter.split('\n')).map(({ key, value }) => ({ key, value })) : []
}

/** Why a property name cannot be used, or null: it needs a name, a single line without `:`, not already taken. */
export function frontmatterKeyProblem(content: string, key: string, previousKey?: string): 'empty' | 'invalid' | 'taken' | null {
  const name = key.trim()
  if (!name) return 'empty'
  if (/[:\n#]/.test(name) || /^[-?!&*|>'"%@`[{]/.test(name)) return 'invalid'
  return name !== previousKey && frontmatterProperties(content).some((property) => property.key === name) ? 'taken' : null
}

/**
 * `content` with one frontmatter property set, renamed, added (an unknown `key`) or removed (`next` null). The rest of
 * the file, its other properties and their layout stay as they were; a file without frontmatter gets one.
 */
export function setFrontmatterProperty(content: string, key: string, next: FrontmatterProperty | null): string {
  const normalized = content.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const { frontmatter, rest } = splitFrontmatter(normalized)
  const hasFences = frontmatter !== '' || /^---\n---[ \t]*(?:\n|$)/.test(normalized)
  const body = hasFences && !frontmatter ? normalized.replace(/^---\n---[ \t]*(?:\n|$)/, '') : rest
  const lines = frontmatter ? frontmatter.split('\n') : []
  const block = frontmatterBlocks(lines).find((candidate) => candidate.key === key)
  const value = next?.value.replace(/\r\n?/g, '\n').trim() ?? ''
  const written = next ? (value.includes('\n') ? [`${next.key.trim()}: |`, ...value.split('\n').map((line) => `  ${line}`)] : [`${next.key.trim()}:${value ? ` ${value}` : ''}`]) : []
  if (block) lines.splice(block.start, block.end - block.start, ...written)
  else if (next) lines.push(...written)
  else return content
  return `---\n${lines.join('\n')}\n---\n${body}`
}
