/**
 * Insert commands for pictures made in the plugin: LaTeX formulas, code blocks, rendered notes, PDF pages, and SVG
 * files imported as editable shapes. Each opens a small form or picker from the palette and takes its input directly
 * from the CLI.
 */
import type { FC } from 'react'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import { React } from '../runtime'
import { refused } from '../commands'
import { pickItem } from '../embedCommands'
import { uiText } from '../localization'
import { listRealmEntries } from '../realmIndex'
import { drawingSession } from '../session'
import { isDrawingPath } from '../formats'
import { insertSettings } from '../settings'
import { insertRenderers } from '../island'
import { fencedCode } from './codeImage'
import { codePicture, isNotePath, isPdfPath, isPlainSvgPath, latexPicture, notePicture, pdfPageTotal, pdfPictures, pictureSource } from './pictures'
import { parsePageRange } from './pdfPages'
import { linkTarget } from '../links'

type Fail = (message: string, code?: string) => never
const fail: Fail = (message, code = 'INVALID_INPUT') => { throw refused(message, code) }
// Errors from the drawing's frame are not `instanceof Error` here.
const message = (reason: unknown): string => typeof (reason as { message?: unknown })?.message === 'string' ? (reason as { message: string }).message : String(reason)

function openDrawing(api: ValleyPluginApi) {
  const drawing = api.getState().activePath
  const session = drawing && isDrawingPath(drawing) ? drawingSession(drawing) : undefined
  if (!drawing || !session?.insertPictures) fail(uiText('excalidraw.insert.noDrawing'), 'NOT_FOUND')
  return { drawing: drawing!, session: session!, owner: session!.owner?.() ?? document }
}

function centerTarget() {
  const view = document.defaultView
  return { x: Math.round((view?.innerWidth ?? 800) / 2), y: Math.round((view?.innerHeight ?? 600) / 5) }
}

interface SourceFormProps {
  title: string
  initial: string
  language?: string
  submit: string
  placeholder?: string
  // The preview picture of the text, or the reason it cannot be drawn.
  preview(text: string, language: string): Promise<string>
  onSubmit(text: string, language: string): void
  onCancel(): void
}

/** A text field with a live preview: the formula or code drawn the way it will appear in the drawing. */
export const SourceForm: FC<SourceFormProps> = ({ title, initial, language: initialLanguage, submit, placeholder, preview, onSubmit, onCancel }) => {
  const [text, setText] = React.useState(initial)
  const [language, setLanguage] = React.useState(initialLanguage ?? '')
  const [picture, setPicture] = React.useState<{ src?: string; error?: string }>({})
  const area = React.useRef<HTMLTextAreaElement>(null)
  React.useEffect(() => { area.current?.focus(); area.current?.select() }, [])
  React.useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      if (!text.trim()) { setPicture({}); return }
      preview(text, language).then((src) => { if (current) setPicture({ src }) }, (reason) => { if (current) setPicture({ error: message(reason) }) })
    }, 180)
    return () => { current = false; clearTimeout(timer) }
  }, [text, language])
  const ready = !!text.trim() && !picture.error
  return (
    <form className="excalidraw-insert-form" aria-label={title} onSubmit={(event) => { event.preventDefault(); if (ready) onSubmit(text, language) }}>
      <div className="excalidraw-insert-title">{title}</div>
      {initialLanguage !== undefined ? (
        <input className="excalidraw-insert-language" value={language} placeholder={uiText('excalidraw.insert.code.language')} aria-label={uiText('excalidraw.insert.code.language')} onChange={(event) => setLanguage(event.target.value)} />
      ) : null}
      <textarea
        ref={area}
        className="excalidraw-insert-source"
        value={text}
        rows={6}
        spellCheck={false}
        placeholder={placeholder}
        aria-label={title}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); if (ready) onSubmit(text, language) } }}
      />
      <div className="excalidraw-insert-preview" aria-live="polite">
        {picture.error ? <span className="excalidraw-insert-error" role="alert">{picture.error}</span> : picture.src ? <img alt={uiText('excalidraw.insert.preview')} src={picture.src} /> : null}
      </div>
      <div className="excalidraw-insert-actions">
        <button type="button" onClick={onCancel}>{uiText('excalidraw.insert.cancel')}</button>
        <button type="submit" className="mod-cta" disabled={!ready}>{submit}</button>
      </div>
    </form>
  )
}

async function askSource(api: ValleyPluginApi, props: Omit<SourceFormProps, 'onSubmit' | 'onCancel'>): Promise<{ text: string; language: string } | null> {
  let chosen: { text: string; language: string } | null = null
  await api.ui.openPopover((ctx) => <SourceForm {...props} onSubmit={(text, language) => { chosen = { text, language }; ctx.close() }} onCancel={() => ctx.close()} />, centerTarget(), { width: 520, ariaLabel: props.title, className: 'excalidraw-insert-panel' })
  return chosen
}

export interface PdfOptions { pages: string; columns: number; scale: number; frames: boolean; lock: boolean }

/** Which pages of a PDF to place, how many in a row, how sharp, framed and locked. */
export const PdfForm: FC<{ name: string; count: number; initial: PdfOptions; onSubmit(options: PdfOptions): void; onCancel(): void }> = ({ name, count, initial, onSubmit, onCancel }) => {
  const [options, setOptions] = React.useState(initial)
  const set = (patch: Partial<PdfOptions>) => setOptions((current) => ({ ...current, ...patch }))
  let error = ''
  try { if (!parsePageRange(options.pages, count).length) error = uiText('excalidraw.insert.pdf.none') } catch { error = uiText('excalidraw.insert.pdf.range', { range: options.pages }) }
  return (
    <form className="excalidraw-insert-form" aria-label={uiText('excalidraw.insert.pdf.title')} onSubmit={(event) => { event.preventDefault(); if (!error) onSubmit(options) }}>
      <div className="excalidraw-insert-title">{uiText('excalidraw.insert.pdf.title')} · {name}</div>
      <label className="excalidraw-insert-field"><span>{uiText('excalidraw.insert.pdf.pages')}</span>
        <input autoFocus value={options.pages} placeholder={uiText('excalidraw.insert.pdf.pagesHint', { count })} onChange={(event) => set({ pages: event.target.value })} />
      </label>
      <label className="excalidraw-insert-field"><span>{uiText('excalidraw.insert.pdf.columns')}</span>
        <input type="number" min={1} max={20} value={options.columns} onChange={(event) => set({ columns: Math.max(1, Math.min(20, Number(event.target.value) || 1)) })} />
      </label>
      <div className="excalidraw-insert-field" role="group" aria-label={uiText('excalidraw.insert.pdf.scale')}><span>{uiText('excalidraw.insert.pdf.scale')}</span>
        <span className="excalidraw-insert-segments">{[1, 2, 3, 4].map((scale) => <button key={scale} type="button" aria-pressed={options.scale === scale} className={options.scale === scale ? 'is-active' : ''} onClick={() => set({ scale })}>{scale}×</button>)}</span>
      </div>
      <label className="excalidraw-insert-check"><input type="checkbox" checked={options.frames} onChange={(event) => set({ frames: event.target.checked })} />{uiText('excalidraw.insert.pdf.frames')}</label>
      <label className="excalidraw-insert-check"><input type="checkbox" checked={options.lock} onChange={(event) => set({ lock: event.target.checked })} />{uiText('excalidraw.insert.pdf.lock')}</label>
      {error ? <span className="excalidraw-insert-error" role="alert">{error}</span> : null}
      <div className="excalidraw-insert-actions">
        <button type="button" onClick={onCancel}>{uiText('excalidraw.insert.cancel')}</button>
        <button type="submit" className="mod-cta" disabled={!!error}>{uiText('excalidraw.insert.insert')}</button>
      </div>
    </form>
  )
}

const object = (raw: unknown, keys: string[]): Record<string, unknown> => {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some((key) => !keys.includes(key))) fail(`Expected { ${keys.join(', ')} }.`)
  return raw as Record<string, unknown>
}
const optionalString = (value: unknown, name: string): string | undefined => {
  if (value !== undefined && typeof value !== 'string') fail(`${name} must be a string.`)
  return value as string | undefined
}
const optionalPath = (value: unknown): string | undefined => {
  if (value !== undefined && (typeof value !== 'string' || !value || normalizeRelPathOpt(value) !== value)) fail('Expected a realm-relative path.')
  return value as string | undefined
}

async function pickFile(api: ValleyPluginApi, path: string | undefined, accept: (path: string) => boolean, notAccepted: string, placeholder: string): Promise<string> {
  if (path !== undefined) {
    if (!accept(path)) fail(uiText(notAccepted, { path }))
    if (!await api.realm.stat(path)) fail(uiText('excalidraw.insert.unreadable', { path }), 'NOT_FOUND')
    return path
  }
  const files = (await listRealmEntries(api, '', accept, 5000, true)).sort((left, right) => right.mtimeMs - left.mtimeMs || left.relPath.localeCompare(right.relPath))
  const picked = await pickItem(api, files.map((entry) => ({ key: entry.relPath, name: entry.relPath.split('/').pop()!, detail: entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '' })), { placeholder: uiText(placeholder), empty: uiText('excalidraw.insert.empty') })
  if (!picked) fail(uiText('excalidraw.insert.cancelled'), 'CANCELLED')
  return picked!
}

const latexPreview = (api: ValleyPluginApi, owner: Document) => async (text: string) => (await latexPicture(api, text, owner)).file.dataURL
const codePreview = async (text: string, language: string) => codePicture(text, language).file.dataURL

const insertedOutput = { type: 'object', properties: { into: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } }, required: ['into', 'ids'], additionalProperties: true }

export function registerPictureCommands(api: ValleyPluginApi): () => void {
  const register = <I extends Record<string, unknown>>(id: string, label: string, labelKey: string, properties: Record<string, unknown>, parse: (raw: unknown) => I, run: (input: I) => Promise<Record<string, unknown>>) => api.commands.register<I, Record<string, unknown>, 'write'>({
    id, label, labelKey, sideEffect: 'write', outputSchema: insertedOutput,
    input: { schema: { type: 'object', properties, additionalProperties: false }, parse },
    revision: () => ({ drawing: api.getState().activePath }),
    preview: (input) => ({ action: id, drawing: api.getState().activePath, ...input }),
    // The drawing's own undo takes the insertion back.
    run: async (input) => ({ value: await run(input), revert: null })
  })

  const offs = [
    register('insert-latex', 'Excalidraw: Insert LaTeX formula', 'excalidraw.command.insert.latex', { tex: { type: 'string', minLength: 1, description: 'The formula in LaTeX; a form with a live preview opens when left out.' } },
      (raw) => ({ tex: optionalString(object(raw, ['tex']).tex, 'tex') }),
      async ({ tex }) => {
        const { drawing, session, owner } = openDrawing(api)
        let source = tex
        if (source === undefined) {
          const asked = await askSource(api, { title: uiText('excalidraw.insert.latex.title'), initial: 'e=mc^2', submit: uiText('excalidraw.insert.insert'), preview: latexPreview(api, owner) })
          if (!asked) fail(uiText('excalidraw.insert.cancelled'), 'CANCELLED')
          source = asked!.text
        }
        const picture = await latexPicture(api, source, owner).catch((reason) => fail(uiText('excalidraw.insert.latex.error', { message: message(reason) })))
        return { into: drawing, ids: await session.insertPictures!([picture], { columns: 1, gap: 0 }) }
      }),

    register('insert-code', 'Excalidraw: Insert code block as image', 'excalidraw.command.insert.code', { code: { type: 'string', minLength: 1, description: 'The code; a form opens when left out (filled from a fenced code block on the clipboard).' }, language: { type: 'string', description: 'Language for highlighting, as in a code fence (ts, python, sql …).' } },
      (raw) => { const input = object(raw, ['code', 'language']); return { code: optionalString(input.code, 'code'), language: optionalString(input.language, 'language') } },
      async ({ code, language }) => {
        const { drawing, session } = openDrawing(api)
        let source = code, lang = language ?? ''
        if (source === undefined) {
          const pasted = await api.ui.readClipboardText().then(fencedCode, () => null)
          const asked = await askSource(api, { title: uiText('excalidraw.insert.code.title'), initial: pasted?.code ?? '', language: language ?? pasted?.language ?? '', submit: uiText('excalidraw.insert.insert'), preview: codePreview })
          if (!asked) fail(uiText('excalidraw.insert.cancelled'), 'CANCELLED')
          source = asked!.text; lang = asked!.language
        }
        if (!source.trim()) fail(uiText('excalidraw.insert.code.empty'))
        return { into: drawing, ids: await session.insertPictures!([codePicture(source, lang)], { columns: 1, gap: 0 }) }
      }),

    register('edit-picture', 'Excalidraw: Edit formula or code block', 'excalidraw.command.edit.picture', { id: { type: 'string', minLength: 1, description: 'The picture element; the selected one when left out.' }, tex: { type: 'string', minLength: 1 }, code: { type: 'string', minLength: 1 }, language: { type: 'string' } },
      (raw) => { const input = object(raw, ['id', 'tex', 'code', 'language']); return { id: optionalString(input.id, 'id'), tex: optionalString(input.tex, 'tex'), code: optionalString(input.code, 'code'), language: optionalString(input.language, 'language') } },
      async ({ id, tex, code, language }) => {
        const { drawing, session, owner } = openDrawing(api)
        const { scene, view } = session.get()
        const live = ((scene.elements ?? []) as Record<string, unknown>[]).filter((element) => element && !element.isDeleted)
        const chosen = id !== undefined ? live.filter((element) => element.id === id) : live.filter((element) => view.selectedIds.includes(element.id as string))
        const target = chosen.length === 1 ? chosen[0] : undefined
        const source = pictureSource(target)
        if (!target || !source || !('latex' in source || 'code' in source)) fail(uiText('excalidraw.insert.edit.none'), 'NOT_FOUND')
        let picture
        if ('latex' in source!) {
          let next = tex
          if (next === undefined) {
            const asked = await askSource(api, { title: uiText('excalidraw.insert.latex.title'), initial: source.latex, submit: uiText('excalidraw.insert.update'), preview: latexPreview(api, owner) })
            if (!asked) fail(uiText('excalidraw.insert.cancelled'), 'CANCELLED')
            next = asked!.text
          }
          picture = await latexPicture(api, next, owner).catch((reason) => fail(uiText('excalidraw.insert.latex.error', { message: message(reason) })))
        } else {
          const block = source as { code: string; language: string }
          let next = code, lang = language ?? block.language
          if (next === undefined) {
            const asked = await askSource(api, { title: uiText('excalidraw.insert.code.title'), initial: block.code, language: lang, submit: uiText('excalidraw.insert.update'), preview: codePreview })
            if (!asked) fail(uiText('excalidraw.insert.cancelled'), 'CANCELLED')
            next = asked!.text; lang = asked!.language
          }
          if (!next.trim()) fail(uiText('excalidraw.insert.code.empty'))
          picture = codePicture(next, lang)
        }
        await session.replacePicture!(target!.id as string, picture)
        return { into: drawing, ids: [target!.id as string] }
      }),

    register('insert-note-picture', 'Excalidraw: Insert note as image', 'excalidraw.command.insert.note', { path: { type: 'string', minLength: 1, description: 'Realm path of the note; a picker opens when left out.' } },
      (raw) => ({ path: optionalPath(object(raw, ['path']).path) }),
      async ({ path }) => {
        const { drawing, session, owner } = openDrawing(api)
        const note = await pickFile(api, path, isNotePath, 'excalidraw.insert.notNote', 'excalidraw.insert.pickNote')
        const image = await notePicture(api, note, owner).catch((reason) => fail(message(reason)))
        if (!image) fail(uiText('excalidraw.insert.unreadable', { path: note }), 'NOT_FOUND')
        const ids = await session.insertPictures!([{ file: { mimeType: image!.mimeType, dataURL: image!.dataURL }, width: image!.width, height: image!.height, element: { link: `[[${linkTarget(api, note)}]]`, customData: { realmFile: note, naturalWidth: image!.width } } }], { columns: 1, gap: 0 })
        return { into: drawing, ids, path: note }
      }),

    register('insert-pdf-pages', 'Excalidraw: Insert PDF pages as images', 'excalidraw.command.insert.pdf', {
      path: { type: 'string', minLength: 1, description: 'Realm path of the PDF; a picker opens when left out.' },
      pages: { type: 'string', description: 'Pages like "1-3, 5"; all pages when empty. A form opens when path is left out.' },
      columns: { type: 'integer', minimum: 1, maximum: 20 }, scale: { type: 'integer', minimum: 1, maximum: 4 }, frames: { type: 'boolean' }, lock: { type: 'boolean' }
    }, (raw) => {
      const input = object(raw, ['path', 'pages', 'columns', 'scale', 'frames', 'lock'])
      for (const key of ['columns', 'scale'] as const) if (input[key] !== undefined && !(Number.isInteger(input[key]) && (input[key] as number) >= 1 && (input[key] as number) <= (key === 'scale' ? 4 : 20))) fail(`${key} is out of range.`)
      for (const key of ['frames', 'lock'] as const) if (input[key] !== undefined && typeof input[key] !== 'boolean') fail(`${key} must be true or false.`)
      return { path: optionalPath(input.path), pages: optionalString(input.pages, 'pages'), columns: input.columns as number | undefined, scale: input.scale as number | undefined, frames: input.frames as boolean | undefined, lock: input.lock as boolean | undefined }
    }, async (input) => {
      const { drawing, session, owner } = openDrawing(api)
      const pdf = await pickFile(api, input.path, isPdfPath, 'excalidraw.insert.notPdf', 'excalidraw.insert.pickPdf')
      const settings = insertSettings(api)
      let options: PdfOptions = { pages: input.pages ?? '', columns: input.columns ?? settings.pdfColumns, scale: input.scale ?? settings.pdfScale, frames: input.frames ?? settings.pdfFrames, lock: input.lock ?? settings.pdfLock }
      const count = await pdfPageTotal(api, pdf, owner).catch((reason) => fail(uiText('excalidraw.insert.pdf.unreadable', { path: pdf, message: message(reason) }), 'NOT_FOUND'))
      // From the palette a form asks for the pages and layout; the CLI names them (or takes the settings).
      if (input.path === undefined) {
        let chosen: PdfOptions | null = null
        await api.ui.openPopover((ctx) => <PdfForm name={pdf.split('/').pop()!} count={count} initial={options} onSubmit={(next) => { chosen = next; ctx.close() }} onCancel={() => ctx.close()} />, centerTarget(), { width: 380, ariaLabel: uiText('excalidraw.insert.pdf.title'), className: 'excalidraw-insert-panel' })
        if (!chosen) fail(uiText('excalidraw.insert.cancelled'), 'CANCELLED')
        options = chosen!
      }
      try { if (!parsePageRange(options.pages, count).length) fail(uiText('excalidraw.insert.pdf.none')) } catch (reason) { if ((reason as { code?: string })?.code) throw reason; fail(uiText('excalidraw.insert.pdf.range', { range: options.pages })) }
      const pictures = await pdfPictures(api, pdf, options.pages, options.scale, (page) => `[[${pdf}#page=${page}]]`, owner).catch((reason) => fail(uiText('excalidraw.insert.pdf.unreadable', { path: pdf, message: message(reason) })))
      const frames = options.frames ? pictures.map((picture) => uiText('excalidraw.insert.pdf.page', { name: pdf.split('/').pop()!.replace(/\.pdf$/i, ''), page: (picture.element.customData as { pdfPage: number }).pdfPage })) : undefined
      const ids = await session.insertPictures!(pictures, { columns: options.columns, gap: insertSettings(api).pdfGap, frames, lock: options.lock })
      return { into: drawing, ids, path: pdf, pages: pictures.map((picture) => (picture.element.customData as { pdfPage: number }).pdfPage) }
    }),

    register('import-svg', 'Excalidraw: Import SVG as editable elements', 'excalidraw.command.import.svg', { path: { type: 'string', minLength: 1, description: 'Realm path of the SVG file; a picker opens when left out.' } },
      (raw) => ({ path: optionalPath(object(raw, ['path']).path) }),
      async ({ path }) => {
        const { drawing, session, owner } = openDrawing(api)
        const file = await pickFile(api, path, isPlainSvgPath, 'excalidraw.insert.notSvg', 'excalidraw.insert.pickSvg')
        const content = await api.realm.readFile(file)
        if (content === null || content === undefined) fail(uiText('excalidraw.insert.unreadable', { path: file }), 'NOT_FOUND')
        const imported = await (await insertRenderers(owner, api)).importSvgShapes(content!).catch(() => fail(uiText('excalidraw.insert.svg.invalid', { path: file })))
        if (!imported.elements.length) fail(uiText('excalidraw.insert.svg.none', { path: file }))
        const ids = await session.insertShapes!(imported.elements, { width: imported.width, height: imported.height })
        return { into: drawing, ids, path: file, skipped: imported.skipped }
      })
  ]
  return () => { for (const off of offs.reverse()) off() }
}

