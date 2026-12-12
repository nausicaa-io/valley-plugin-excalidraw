/**
 * LaTeX formulas as pictures, offline: the bundled KaTeX lays the formula out in the drawing's own document with its
 * fonts, then the laid-out HTML goes into a self-contained SVG with only the KaTeX fonts the formula uses inlined.
 * Loaded only when a formula is drawn (its own chunk of the drawing runtime).
 */
import katex from 'katex'
import katexCss from 'katex/dist/katex.min.css'

export interface LatexImage { svg: string; width: number; height: number }
export class LatexError extends Error {}

/** Size of formula text, in pixels: about the size of the drawing's normal text. */
export const LATEX_FONT_SIZE = 28
const COLOR = '#1e1e1e'
const PADDING = 6
const STYLE_ID = 'valley-excalidraw-katex'

// `@font-face` rules of the bundled stylesheet: family, weight, style and the woff2 file each names.
interface FontFace { rule: string; family: string; weight: string; style: string; file: string }
const FACES: FontFace[] = [...String(katexCss ?? '').matchAll(/@font-face\{([^}]*)\}/g)].flatMap(([rule, body]) => {
  const family = /font-family:\s*([^;]+)/.exec(body)?.[1].trim().replace(/["']/g, '')
  const file = /url\(fonts\/([^)]+\.woff2)\)/.exec(body)?.[1]
  return family && file ? [{ rule, family, weight: /font-weight:\s*(\d+|bold|normal)/.exec(body)?.[1] ?? '400', style: /font-style:\s*(\w+)/.exec(body)?.[1] ?? 'normal', file }] : []
})
const BODY_CSS = String(katexCss ?? '').replace(/@font-face\{[^}]*\}/g, '')
const weightOf = (value: string): number => value === 'bold' ? 700 : value === 'normal' ? 400 : Number(value) || 400
const fontData = new Map<string, Promise<string>>()

// The plugin's runtime assets load as modules (fetching them is not allowed), so each KaTeX font is a module that
// exports its `data:` URL.
async function fontDataUrl(assetBase: string, file: string): Promise<string> {
  let pending = fontData.get(file)
  if (!pending) {
    pending = import(/* @vite-ignore */ `${assetBase}katex/${file}.js`).then((module: { default: string }) => module.default)
    fontData.set(file, pending)
    pending.catch(() => fontData.delete(file))
  }
  return pending
}

/** The KaTeX stylesheet in `owner`, with its fonts, so formulas lay out with real metrics. */
async function installStyles(owner: Document, assetBase: string): Promise<void> {
  if (owner.getElementById(STYLE_ID)) return
  const faces = await Promise.all(FACES.map(async (face) => `@font-face{font-family:${face.family};src:url(${JSON.stringify(await fontDataUrl(assetBase, face.file))}) format("woff2");font-weight:${face.weight};font-style:${face.style}}`))
  if (owner.getElementById(STYLE_ID)) return
  const style = owner.createElement('style')
  style.id = STYLE_ID
  style.textContent = faces.join('') + BODY_CSS
  owner.head.appendChild(style)
}

/** Macros a preamble defines (`\newcommand`, `\def`, `\gdef`), for every formula drawn with it. */
export function preambleMacros(preamble: string): Record<string, string> {
  const macros: Record<string, string> = {}
  if (preamble.trim()) {
    try { katex.renderToString(preamble, { macros, globalGroup: true, throwOnError: true, strict: 'ignore', trust: false }) }
    catch (reason) { throw new LatexError(`Preamble: ${reason instanceof Error ? reason.message : String(reason)}`) }
  }
  return macros
}

/** `tex` checked and laid out as KaTeX HTML; a `LatexError` names what is wrong with it. */
export function latexHtml(tex: string, preamble = ''): string {
  if (!tex.trim()) throw new LatexError('The formula is empty.')
  try { return katex.renderToString(tex, { displayMode: true, throwOnError: true, output: 'html', macros: preambleMacros(preamble), strict: 'ignore', trust: false }) }
  catch (reason) { throw reason instanceof LatexError ? reason : new LatexError(typeof (reason as { message?: unknown })?.message === 'string' ? (reason as { message: string }).message.replace(/^KaTeX parse error:\s*/, '') : String(reason)) }
}

/** `tex` drawn as a self-contained SVG picture. */
export async function renderLatexSvg(tex: string, preamble: string, assetBase: string, owner: Document): Promise<LatexImage> {
  const html = latexHtml(tex, preamble)
  await installStyles(owner, assetBase)
  const view = owner.defaultView ?? window
  const holder = owner.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText = `position:fixed;left:-100000px;top:0;display:inline-block;font-size:${LATEX_FONT_SIZE}px;color:${COLOR};line-height:normal;white-space:nowrap`
  holder.innerHTML = html
  owner.body.appendChild(holder)
  try {
    const display = holder.querySelector<HTMLElement>('.katex-display')
    if (display) display.style.margin = '0'
    const formula = holder.querySelector<HTMLElement>('.katex') ?? holder
    // Fonts start loading on first layout; measure once they are in.
    formula.getBoundingClientRect()
    await owner.fonts.ready
    const used = new Set<FontFace>()
    for (const node of [formula, ...formula.querySelectorAll('*')]) {
      if (![...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim())) continue
      const style = view.getComputedStyle(node), family = style.fontFamily.split(',')[0].trim().replace(/["']/g, '')
      const weight = weightOf(style.fontWeight), italic = style.fontStyle === 'italic'
      const faces = FACES.filter((face) => face.family === family)
      const face = faces.find((candidate) => (weightOf(candidate.weight) >= 600) === (weight >= 600) && (candidate.style === 'italic') === italic) ?? faces.find((candidate) => (candidate.style === 'italic') === italic) ?? faces[0]
      if (face) used.add(face)
    }
    const box = formula.getBoundingClientRect()
    const width = Math.ceil(box.width + PADDING * 2), height = Math.ceil(box.height + PADDING * 2)
    const container = owner.createElementNS('http://www.w3.org/1999/xhtml', 'div')
    container.setAttribute('style', `display:inline-block;padding:${PADDING}px;font-size:${LATEX_FONT_SIZE}px;color:${COLOR};line-height:normal;white-space:nowrap`)
    container.innerHTML = formula.outerHTML
    const fonts = await Promise.all([...used].map(async (face) => `@font-face{font-family:${face.family};src:url(${await fontDataUrl(assetBase, face.file)}) format("woff2");font-weight:${face.weight};font-style:${face.style}}`))
    const markup = new XMLSerializer().serializeToString(container)
    const css = (fonts.join('') + BODY_CSS).replace(/]]>/g, ']] >')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style><![CDATA[${css}]]></style><foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`
    return { svg, width, height }
  } finally { holder.remove() }
}
