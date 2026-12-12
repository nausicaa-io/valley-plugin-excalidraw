/**
 * Code blocks as pictures: a small syntax highlighter for common languages and the SVG it draws into. Pure text in,
 * SVG text out, so the picture looks the same in the editor, in exports and in every theme (dark mode inverts it with
 * the rest of the drawing).
 */

export type TokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'tag' | 'attribute'
export interface Token { text: string; kind: TokenKind }

interface Grammar { keywords: Set<string>; types?: Set<string>; line?: string[]; block?: [string, string][]; strings: string[]; markup?: boolean; caseless?: boolean }

const words = (list: string): Set<string> => new Set(list.split(/\s+/).filter(Boolean))
const C_LIKE = 'if else for while do switch case default break continue return goto sizeof typedef struct union enum static const volatile extern inline void'
const grammars: Record<string, Grammar> = {
  javascript: { keywords: words('async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield true false null undefined'), types: words('Array Object String Number Boolean Promise Map Set Date RegExp Error JSON Math'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'] },
  typescript: { keywords: words('abstract as async await break case catch class const continue declare default delete do else enum export extends finally for from function if implements import in infer instanceof interface is keyof let namespace new of private protected public readonly return satisfies static super switch this throw try type typeof var void while yield true false null undefined'), types: words('string number boolean unknown never any object bigint symbol Array Record Partial Promise Map Set Date'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'] },
  python: { keywords: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None self'), types: words('int float str bool list dict set tuple bytes object type'), line: ['#'], strings: ['"""', "'''", '"', "'"] },
  rust: { keywords: words('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while'), types: words('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box'), line: ['//'], block: [['/*', '*/']], strings: ['"'] },
  go: { keywords: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil'), types: words('int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 string bool byte rune error any'), line: ['//'], block: [['/*', '*/']], strings: ['"', '`', "'"] },
  java: { keywords: words(`${C_LIKE} abstract assert catch class extends final finally implements import instanceof interface new package private protected public super synchronized this throw throws try true false null var record`), types: words('int long short byte char float double boolean String Integer List Map Object'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'"] },
  c: { keywords: words(`${C_LIKE} auto register restrict #include #define #ifdef #ifndef #endif #if #else NULL true false`), types: words('int long short char float double unsigned signed bool size_t uint8_t uint32_t int32_t'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'"] },
  cpp: { keywords: words(`${C_LIKE} auto class namespace using template typename public private protected virtual override new delete this throw try catch constexpr nullptr true false #include #define`), types: words('int long short char float double unsigned bool std string vector map size_t'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'"] },
  csharp: { keywords: words(`${C_LIKE} abstract as async await base catch class finally foreach in interface internal is namespace new null override private protected public readonly sealed this throw try using var virtual true false`), types: words('int long string bool double float decimal object Task List'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'"] },
  swift: { keywords: words('associatedtype break case catch class continue default defer do else enum extension fallthrough for func guard if import in init inout internal let nil private protocol public repeat return self Self static struct switch throw throws try var where while true false async await'), types: words('Int Double Float String Bool Array Dictionary Set Optional Any'), line: ['//'], block: [['/*', '*/']], strings: ['"'] },
  kotlin: { keywords: words('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias val var when while data sealed override private public internal suspend'), types: words('Int Long Double Float String Boolean List Map Set Any Unit'), line: ['//'], block: [['/*', '*/']], strings: ['"', "'"] },
  sql: { keywords: words('select from where and or not insert into values update set delete create table index view drop alter add join left right inner outer on group by order having limit offset as distinct union all null is in like between case when then else end primary key foreign references default'), types: words('int integer bigint text varchar char boolean date timestamp numeric real'), line: ['--'], block: [['/*', '*/']], strings: ["'", '"'], caseless: true },
  shell: { keywords: words('if then else elif fi for while until do done case esac in function return export local readonly echo cd exit set unset source'), line: ['#'], strings: ['"', "'"] },
  css: { keywords: words('@media @import @keyframes @font-face @supports !important'), line: [], block: [['/*', '*/']], strings: ['"', "'"] },
  json: { keywords: words('true false null'), strings: ['"'] },
  yaml: { keywords: words('true false null yes no on off'), line: ['#'], strings: ['"', "'"] },
  html: { keywords: new Set(), block: [['<!--', '-->']], strings: ['"', "'"], markup: true },
  plain: { keywords: new Set(), strings: [] }
}
const aliases: Record<string, string> = { js: 'javascript', jsx: 'javascript', mjs: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rs: 'rust', golang: 'go', 'c++': 'cpp', cc: 'cpp', h: 'c', hpp: 'cpp', cs: 'csharp', 'c#': 'csharp', kt: 'kotlin', sh: 'shell', bash: 'shell', zsh: 'shell', console: 'shell', scss: 'css', less: 'css', jsonc: 'json', yml: 'yaml', xml: 'html', svg: 'html', vue: 'html', text: 'plain', txt: 'plain', '': 'plain' }

/** The highlighter's name for a fence language (`ts`, `py`, `c++` …); unknown languages are plain text. */
export function codeLanguage(language: string): string {
  const name = language.trim().toLowerCase()
  const known = aliases[name] ?? name
  return grammars[known] ? known : 'plain'
}

/** `code` split into lines of highlighted tokens. */
export function highlightCode(code: string, language: string): Token[][] {
  const grammar = grammars[codeLanguage(language)]
  const lines: Token[][] = [[]]
  const push = (text: string, kind: TokenKind) => {
    const parts = text.split('\n')
    parts.forEach((part, index) => {
      if (index > 0) lines.push([])
      if (!part) return
      const line = lines[lines.length - 1], last = line[line.length - 1]
      if (last && last.kind === kind) last.text += part; else line.push({ text: part, kind })
    })
  }
  const source = code.replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
  let index = 0, inTag = false
  while (index < source.length) {
    const rest = source.slice(index)
    const block = grammar.block?.find(([open]) => rest.startsWith(open))
    if (block) { const end = source.indexOf(block[1], index + block[0].length); const stop = end < 0 ? source.length : end + block[1].length; push(source.slice(index, stop), 'comment'); index = stop; continue }
    const line = grammar.line?.find((open) => rest.startsWith(open))
    if (line) { const end = source.indexOf('\n', index); const stop = end < 0 ? source.length : end; push(source.slice(index, stop), 'comment'); index = stop; continue }
    const quote = grammar.strings.find((open) => rest.startsWith(open))
    if (quote) {
      let cursor = index + quote.length
      while (cursor < source.length && !source.startsWith(quote, cursor)) { if (source[cursor] === '\\') cursor++; if (quote.length === 1 && quote !== '`' && source[cursor] === '\n') break; cursor++ }
      const stop = Math.min(source.length, cursor + (source.startsWith(quote, cursor) ? quote.length : 0))
      push(source.slice(index, stop), inTag || !grammar.markup ? (grammar === grammars.json && /^\s*:/.test(source.slice(stop)) ? 'attribute' : 'string') : 'plain'); index = stop; continue
    }
    if (grammar.markup) {
      const tag = /^<\/?[A-Za-z][\w:.-]*/.exec(rest)
      if (tag) { push(tag[0], 'tag'); index += tag[0].length; inTag = true; continue }
      if (inTag && /^\/?>/.test(rest)) { const close = /^\/?>/.exec(rest)![0]; push(close, 'tag'); index += close.length; inTag = false; continue }
      const attribute = inTag ? /^[A-Za-z_:][\w:.-]*/.exec(rest) : null
      if (attribute) { push(attribute[0], 'attribute'); index += attribute[0].length; continue }
    }
    const number = /^(?:0x[\da-f]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)\b/i.exec(rest)
    if (number && !/[\w$]/.test(source[index - 1] ?? '')) { push(number[0], 'number'); index += number[0].length; continue }
    const word = /^[#@]?[A-Za-z_$][\w$-]*/.exec(rest)
    if (word) {
      const text = grammar === grammars.css || grammar === grammars.shell ? word[0] : word[0].replace(/-.*$/, '')
      const key = grammar.caseless ? text.toLowerCase() : text
      const kind: TokenKind = grammar.keywords.has(key) ? 'keyword' : grammar.types?.has(key) ? 'type' : grammar === grammars.yaml && /^\s*:/.test(source.slice(index + text.length)) ? 'attribute' : 'plain'
      push(text, kind); index += text.length; continue
    }
    push(source[index], 'plain'); index++
  }
  while (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop()
  return lines
}

const palette: Record<TokenKind, string> = { plain: '#24292f', keyword: '#cf222e', string: '#0a3069', comment: '#6e7781', number: '#0550ae', type: '#8250df', tag: '#116329', attribute: '#953800' }

const escapeXml = (text: string): string => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)
// Characters drawn two columns wide in a monospace font (CJK, full-width forms, most emoji).
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u
/** Columns `text` takes in a monospace font. */
export function textColumns(text: string): number {
  let columns = 0
  for (const char of text) columns += WIDE.test(char) ? 2 : 1
  return columns
}

export interface CodeImageOptions { fontSize?: number; padding?: number; label?: boolean }
export interface CodeImage { svg: string; width: number; height: number }

/** The SVG picture of a code block: highlighted monospace text on a light card, the language in its corner. */
export function codeBlockSvg(code: string, language: string, options: CodeImageOptions = {}): CodeImage {
  const fontSize = options.fontSize ?? 16, padding = options.padding ?? 18, lineHeight = Math.round(fontSize * 1.5), charWidth = fontSize * 0.6
  const lines = highlightCode(code, language)
  const name = codeLanguage(language), label = options.label !== false && language.trim() ? language.trim() : ''
  const columns = Math.max(1, ...lines.map((line) => textColumns(line.map((token) => token.text).join(''))))
  const top = padding + (label ? Math.round(fontSize * 0.9) : 0)
  const width = Math.ceil(Math.max(columns * charWidth, label ? textColumns(label) * fontSize * 0.45 + 24 : 0) + padding * 2)
  const height = Math.ceil(top + lines.length * lineHeight + padding)
  const rows = lines.map((line, index) => {
    const spans = line.map((token) => `<tspan fill="${palette[token.kind]}"${token.kind === 'comment' ? ' font-style="italic"' : token.kind === 'keyword' ? ' font-weight="600"' : ''}>${escapeXml(token.text)}</tspan>`).join('')
    return `<text x="${padding}" y="${top + index * lineHeight + Math.round(fontSize * 1.05)}" xml:space="preserve">${spans}</text>`
  }).join('')
  const caption = label ? `<text x="${width - 12}" y="${Math.round(padding * 0.5 + fontSize * 0.6)}" text-anchor="end" font-size="${Math.round(fontSize * 0.7)}" fill="#6e7781" font-family="system-ui, -apple-system, sans-serif">${escapeXml(label)}</text>` : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-language="${escapeXml(name)}">`
    + `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8" fill="#f6f8fa" stroke="#d0d7de"/>${caption}`
    + `<g font-family="'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace" font-size="${fontSize}">${rows}</g></svg>`
  return { svg, width, height }
}

/** The first fenced code block in `text` (```lang … ```), or null; pasted code blocks keep their language. */
export function fencedCode(text: string): { language: string; code: string } | null {
  const match = /^[ \t]*(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/m.exec(text)
  return match ? { language: match[2], code: match[3] } : null
}
