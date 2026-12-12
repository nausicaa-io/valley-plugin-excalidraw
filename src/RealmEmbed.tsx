/**
 * What an embedded realm file shows inside a drawing: a note (or other text) as rendered Markdown that follows the
 * file, every other file through Valley's own file preview (images, PDFs, media, drawings, plugin file types).
 */
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import type { FC } from 'react'
import { isDrawingPath } from './formats'
import { uiText } from './localization'
import { React } from './runtime'

// The note is drawn by Valley in the app's theme; Canvas and CanvasText follow that theme's colour scheme.
const box = { height: '100%', overflow: 'auto', padding: '12px 16px', boxSizing: 'border-box', background: 'Canvas', color: 'CanvasText' } as const

const NOTE_FILE = /\.(md|markdown|txt|text)$/i

/** Whether an embedded file shows as a rendered note rather than through the file preview. */
export const showsAsNote = (path: string): boolean => NOTE_FILE.test(path) && !isDrawingPath(path)

/** The part of a note a `#Heading` or `#^block` link names: the heading's section, or the block's paragraph; the whole note when it is not found. */
export function notePart(text: string, subpath?: string): string {
  const part = subpath?.replace(/^#/, '').trim()
  if (!part) return text
  const lines = text.split('\n')
  if (part.startsWith('^')) {
    const at = lines.findIndex((line) => line.trimEnd().endsWith(` ${part}`) || line.trim() === part)
    if (at < 0) return text
    let start = at, end = at
    while (start > 0 && lines[start - 1].trim() !== '') start--
    while (end < lines.length - 1 && lines[end + 1].trim() !== '') end++
    return lines.slice(start, end + 1).join('\n').replace(new RegExp(`\\s*\\${part}\\s*$`, 'm'), '')
  }
  const wanted = part.toLowerCase()
  const at = lines.findIndex((line) => { const match = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line); return !!match && match[2].toLowerCase() === wanted })
  if (at < 0) return text
  const level = /^#+/.exec(lines[at])![0].length
  let end = at + 1
  while (end < lines.length && !(/^(#{1,6})\s/.exec(lines[end]) && /^#+/.exec(lines[end])![0].length <= level)) end++
  return lines.slice(at, end).join('\n')
}

const NoteEmbed: FC<{ api: ValleyPluginApi; path: string; part?: string }> = ({ api, path, part }) => {
  const [text, setText] = React.useState<string | null | undefined>(undefined)
  React.useEffect(() => {
    let live = true
    const load = () => { api.realm.readFile(path).then((content) => { if (live) setText(content ?? null) }, () => { if (live) setText(null) }) }
    load()
    const off = api.realm.onChanged((info) => { if (info.full || info.changes.some((change) => change.relPath === path)) load() })
    return () => { live = false; off() }
  }, [api, path])
  if (text === undefined) return <api.ui.ContentLoader />
  if (text === null) return <div className="excalidraw-note-embed is-missing" style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>{uiText('excalidraw.insert.unreadable', { path })}</div>
  const body = /\.(md|markdown)$/i.test(path) ? notePart(text, part) : `\`\`\`\n${text.replace(/```/g, '\\`\\`\\`')}\n\`\`\``
  return (
    <div className="excalidraw-note-embed" style={box}>
      <div className="excalidraw-note-embed-title" style={{ fontWeight: 600, fontSize: '1.1em', marginBottom: 6 }}>{path.slice(path.lastIndexOf('/') + 1).replace(/\.(md|markdown)$/i, '')}</div>
      <api.ui.MarkdownView value={body} context={{ sourcePath: path }} />
    </div>
  )
}

/** The host view of one embedded realm file. */
export function realmEmbedView(api: ValleyPluginApi, path: string, sourcePath: string, subpath?: string) {
  return showsAsNote(path) ? <NoteEmbed api={api} path={path} part={subpath} /> : <api.ui.FilePreview relPath={path} sourcePath={sourcePath} subpath={subpath} />
}
