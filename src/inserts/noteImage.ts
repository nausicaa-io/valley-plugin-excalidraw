/**
 * Markdown notes as pictures: the note rendered (headings, lists, tasks, tables, code, quotes, links, embedded realm
 * images) into a self-contained SVG with the font, colours, border and extra CSS the settings choose. Loaded only
 * when a note picture is drawn (its own chunk of the drawing runtime).
 */
import { marked } from 'marked'

export interface NoteStyle {
  width: number
  maxHeight: number
  font: string
  fontSize: number
  color: string
  background: string
  border: string
  css: string
}
export interface NoteImage { svg: string; width: number; height: number; clipped: boolean }

const EMBED = /!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g
const LINK = /\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]*))?\]\]/g
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i
const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)
const baseName = (path: string): string => path.split('/').pop()!.replace(/\.md$/i, '')

/** The note's Markdown without frontmatter, its wikilinks as link text and its embedded images as placeholders. */
export function noteMarkdown(content: string): { markdown: string; embeds: string[] } {
  const body = content.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').replace(/^%%[\s\S]*?%%$/gm, '')
  const embeds: string[] = []
  const parts = body.split(/(^[ \t]*(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*(?:`{3,}|~{3,})[ \t]*$)/m)
  const markdown = parts.map((part, index) => index % 2 ? part : part
    .replace(EMBED, (_match, target: string, size?: string) => {
      const path = target.trim()
      if (!IMAGE_FILE.test(path)) return `<span class="note-link">${escapeHtml(baseName(path))}</span>`
      embeds.push(path)
      const width = size && /^\d+/.test(size) ? Number(/^\d+/.exec(size)![0]) : 0
      return `<img data-embed="${embeds.length - 1}" alt="${escapeHtml(baseName(path))}"${width ? ` width="${width}"` : ''}>`
    })
    .replace(LINK, (_match, target: string, heading?: string, alias?: string) => `<span class="note-link">${escapeHtml(alias?.trim() || `${baseName(target.trim())}${heading ? ` › ${heading.slice(1)}` : ''}`)}</span>`)
  ).join('')
  return { markdown, embeds }
}

const css = (style: NoteStyle): string => `
.vnp{box-sizing:border-box;width:${style.width}px;overflow:hidden;padding:${style.border || style.background ? 18 : 4}px;font-family:${style.font || "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif"};font-size:${style.fontSize}px;line-height:1.55;color:${style.color || '#1e1e1e'};background:${style.background || 'transparent'};${style.border ? `border:1.5px solid ${style.border};border-radius:8px;` : ''}word-wrap:break-word;overflow-wrap:anywhere}
.vnp>:first-child{margin-top:0}.vnp>:last-child{margin-bottom:0}
.vnp h1,.vnp h2,.vnp h3,.vnp h4,.vnp h5,.vnp h6{margin:1em 0 .45em;line-height:1.25;font-weight:650}
.vnp h1{font-size:1.75em}.vnp h2{font-size:1.45em}.vnp h3{font-size:1.2em}.vnp h4,.vnp h5,.vnp h6{font-size:1em}
.vnp p,.vnp ul,.vnp ol,.vnp blockquote,.vnp pre,.vnp table{margin:0 0 .8em}
.vnp ul,.vnp ol{padding-left:1.5em}.vnp li{margin:.15em 0}.vnp li>input[type=checkbox]{margin:0 .45em 0 -1.3em;vertical-align:middle}
.vnp li:has(>input[type=checkbox]){list-style:none}
.vnp a,.vnp .note-link{color:#5b57d1;text-decoration:none}
.vnp code{font-family:'SF Mono',SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em;background:rgba(127,127,127,.14);border-radius:4px;padding:.1em .3em}
.vnp pre{background:rgba(127,127,127,.1);border-radius:6px;padding:.7em .9em;white-space:pre-wrap}.vnp pre code{background:none;padding:0}
.vnp blockquote{border-left:3px solid rgba(127,127,127,.45);padding:.1em 0 .1em .9em;color:inherit;opacity:.85}
.vnp table{border-collapse:collapse}.vnp th,.vnp td{border:1px solid rgba(127,127,127,.4);padding:.3em .6em;text-align:left}
.vnp hr{border:0;border-top:1px solid rgba(127,127,127,.4);margin:1em 0}
.vnp img{max-width:100%;height:auto;border-radius:4px}
.vnp mark{background:#fff3a3;color:inherit}
${style.css}`

/** Render the note `content` into a picture; `image` gives an embedded realm image's data URL. */
export async function renderNoteSvg(content: string, style: NoteStyle, owner: Document, image: (path: string) => Promise<string | null>): Promise<NoteImage> {
  const { markdown, embeds } = noteMarkdown(content)
  const html = await marked.parse(markdown.replace(/==([^=\n]+)==/g, '<mark>$1</mark>'), { gfm: true, async: true })
  const holder = owner.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none'
  const sheet = owner.createElement('style')
  sheet.textContent = css(style)
  const note = owner.createElement('div')
  note.className = 'vnp'
  note.innerHTML = html
  for (const node of [...note.querySelectorAll('script, iframe, object, embed, link, meta, style, form, video, audio')]) node.remove()
  for (const node of [...note.querySelectorAll('*')]) for (const attribute of [...node.attributes]) if (/^on/i.test(attribute.name) || /^\s*javascript:/i.test(attribute.value)) node.removeAttribute(attribute.name)
  let budget = 8 * 1024 * 1024
  await Promise.all([...note.querySelectorAll('img')].map(async (img) => {
    const embed = img.getAttribute('data-embed')
    const src = embed !== null ? await image(embeds[Number(embed)]).catch(() => null) : img.getAttribute('src')
    img.removeAttribute('data-embed')
    if (src && src.startsWith('data:') && src.length <= budget) { budget -= src.length; img.setAttribute('src', src); return }
    // A picture is self-contained: web images and missing files show their name instead.
    img.replaceWith(Object.assign(owner.createElement('span'), { className: 'note-link', textContent: img.getAttribute('alt') || img.getAttribute('src') || '' }))
  }))
  holder.append(sheet, note)
  owner.body.appendChild(holder)
  try {
    await Promise.all([...note.querySelectorAll('img')].map((img) => Promise.resolve().then(() => img.decode()).catch(() => {})))
    const full = Math.ceil(note.getBoundingClientRect().height)
    const height = Math.max(24, Math.min(full, style.maxHeight)), width = style.width
    note.style.height = `${height}px`
    const serializer = new XMLSerializer()
    const body = owner.createElementNS('http://www.w3.org/1999/xhtml', 'div')
    body.innerHTML = note.outerHTML
    const markup = serializer.serializeToString(body.firstElementChild ?? body)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style><![CDATA[${css(style).replace(/]]>/g, ']] >')}]]></style><foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`
    return { svg, width, height, clipped: full > height }
  } finally { holder.remove() }
}
