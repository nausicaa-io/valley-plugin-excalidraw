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

const NoteEmbed: FC<{ api: ValleyPluginApi; path: string }> = ({ api, path }) => {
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
  const body = /\.(md|markdown)$/i.test(path) ? text : `\`\`\`\n${text.replace(/```/g, '\\`\\`\\`')}\n\`\`\``
  return (
    <div className="excalidraw-note-embed" style={box}>
      <div className="excalidraw-note-embed-title" style={{ fontWeight: 600, fontSize: '1.1em', marginBottom: 6 }}>{path.slice(path.lastIndexOf('/') + 1).replace(/\.(md|markdown)$/i, '')}</div>
      <api.ui.MarkdownView value={body} context={{ sourcePath: path }} />
    </div>
  )
}

/** The host view of one embedded realm file. */
export function realmEmbedView(api: ValleyPluginApi, path: string, sourcePath: string) {
  return showsAsNote(path) ? <NoteEmbed api={api} path={path} /> : <api.ui.FilePreview relPath={path} sourcePath={sourcePath} />
}
