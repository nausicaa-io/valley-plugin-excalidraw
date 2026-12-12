/**
 * ```excalidraw``` code block — embed a drawing inside a note.
 *
 *   ```excalidraw
 *   file: [[My Sketch]]     → the drawing to show (wikilink or realm path; `#^frame=…` shows a part)
 *   height: 400             → optional embed height (px)
 *   ```
 *
 * Reading views render a static, read-only SVG of the scene (cheap — no editor);
 * clicking it opens the live `.excalidraw` editor. Mounts lazily when scrolled in.
 */
import codeBlockExamples from './codeBlockExamples.json'
import { React, api } from './runtime'
import type { FC } from 'react'
import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { parseFenceParams, fenceValue, fenceInt } from '@valley/plugin-sdk/fenceParams'
import { renderPreviewSvg } from './island'
import { createDrawingPreviews, type DrawingPreviews } from './previews'
import { uiText } from './localization'
import { isDrawingPath } from './formats'
import { watchDrawingTheme } from './drawingTheme'

/** Resolve the `file:` ref (wikilink or path, optionally `#^frame=…` and a `|alias`) to a realm drawing path and view. */

export const PREVIEW_RETRIES = 2
export const PREVIEW_RETRY_MS = 1_500
export function resolveTarget(ref: string, sessionApi: ValleyPluginApi): { target: string | null; view: string } {
  const inner = ref.replace(/^!?\[\[/, '').replace(/\]\]$/, '').split('|')[0].trim()
  const hash = inner.indexOf('#')
  const bare = (hash < 0 ? inner : inner.slice(0, hash)).trim()
  const view = hash < 0 ? '' : inner.slice(hash + 1).trim()
  if (!bare) return { target: null, view }
  const path = sessionApi.workspace.resolveWikilink(bare) ?? bare
  return { target: isDrawingPath(path) ? path : null, view }
}

export interface DrawingPreviewProps {
  /** Realm path of the drawing; null when the reference resolves to nothing. */
  target: string | null
  /** The reference as written, for the "not found" hint. */
  reference: string
  /** Part of the drawing to show (`^frame=…`, see sceneView.ts). */
  view?: string
  previews: DrawingPreviews
  sessionApi: ValleyPluginApi
  className: string
  /** `left`, `center` (default) or `right`. */
  align?: 'left' | 'center' | 'right'
  /** Largest width of the image in pixels. */
  maxWidth?: number
}

/** A static SVG of a drawing (or part of one), rendered once visible; click or Enter opens the drawing. */
export const DrawingPreview: FC<DrawingPreviewProps> = ({ target, reference, view = '', previews, sessionApi, className, align = 'center', maxWidth }) => {
  const hostRef = React.useRef<HTMLDivElement>(null)
  const previewRef = React.useRef<HTMLDivElement>(null)
  const [visible, setVisible] = React.useState(false)
  const [darkMode, setDarkMode] = React.useState(false)
  const [appDark, setAppDark] = React.useState(false)
  const [state, setState] = React.useState<'loading' | 'ready' | 'empty' | 'missing' | 'error'>('loading')
  const [attempt, setAttempt] = React.useState(0)
  const [revision, invalidate] = React.useReducer((value: number) => value + 1, 0)
  React.useEffect(() => { setAttempt(0) }, [target, view, revision])

  React.useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const io = new IntersectionObserver(
      (records) => {
        if (records.some((r) => r.isIntersecting)) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '120px' }
    )
    io.observe(host)
    return () => io.disconnect()
  }, [])

  React.useEffect(() => {
    const owner = hostRef.current?.ownerDocument
    if (!owner) return
    return watchDrawingTheme(sessionApi, owner, (dark, app) => { setDarkMode(dark); setAppDark(app) })
  }, [sessionApi])

  // Render the scene to a static SVG once visible.
  React.useEffect(() => {
    if (!visible) return
    let cancelled = false
    const preview = previewRef.current
    if (!preview) return
    preview.replaceChildren()
    setState('loading')
    if (!target) {
      setState('missing')
      return
    }
    let retry: ReturnType<typeof setTimeout> | undefined
    const request = previews.acquire(target, darkMode, preview.ownerDocument, invalidate, view)
    void request.load().then((svg) => {
      if (cancelled) return
      if (svg) {
        svg.style.maxWidth = '100%'
        svg.style.height = '100%'
        if (align !== 'center') svg.setAttribute('preserveAspectRatio', `${align === 'left' ? 'xMin' : 'xMax'}YMid meet`)
        preview.appendChild(svg)
        setState('ready')
      } else {
        setState('empty')
      }
    }).catch(() => {
      if (cancelled) return
      // A load that failed or timed out (a frame closed mid-load, a stalled render) is tried again before it shows as an error.
      if (attempt < PREVIEW_RETRIES) retry = setTimeout(() => setAttempt((n) => n + 1), PREVIEW_RETRY_MS * (attempt + 1))
      else setState('error')
    })
    return () => {
      cancelled = true
      clearTimeout(retry)
      request.release()
      preview.replaceChildren()
    }
  }, [visible, target, view, darkMode, revision, previews, align, attempt])

  const onOpen = React.useCallback((e?: React.MouseEvent | React.KeyboardEvent) => {
    if (target) sessionApi.workspace.openFile(target, undefined, { newTab: e ? sessionApi.ui.hasModKey(e) : false })
  }, [target, sessionApi])

  const hint =
    state === 'missing'
      ? uiText('auto.ec4a540b3f68', { p0: reference || uiText('auto.3c6b183d348f') })
      : state === 'error'
        ? uiText('excalidraw.error.preview')
        : state === 'empty'
          ? uiText('auto.28ada8fd4202')
          : state === 'loading'
            ? uiText('auto.329e1c1fb40a')
            : ''

  return (
    <div
      ref={hostRef}
      className={className}
      data-align={align}
      data-drawing-theme={darkMode !== appDark ? (darkMode ? 'dark' : 'light') : undefined}
      role="button"
      tabIndex={0}
      title={target ? uiText('auto.19295522fe5c', { p0: target }) : undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onOpen(e)
      }}
    >
      <div ref={previewRef} className="excalidraw-fence-preview" hidden={state !== 'ready'} style={maxWidth ? { maxWidth: `${maxWidth}px` } : undefined} />
      {state !== 'ready' ? <div className="excalidraw-fence-hint">{hint}</div> : null}
    </div>
  )
}

const ExcalidrawFence: FC<{ code: string; previews: DrawingPreviews; sessionApi: ValleyPluginApi }> = ({ code, previews, sessionApi }) => {
  const params = parseFenceParams(code)
  const ref = fenceValue(params, 'file', 'of', 'drawing') ?? ''
  const { target, view } = resolveTarget(ref, sessionApi)
  return <DrawingPreview target={target} reference={ref} view={view} previews={previews} sessionApi={sessionApi} className="excalidraw-fence-inner" />
}

let shared: DrawingPreviews | null = null
/** The preview cache the fence registered, shared with drawing embeds. */
export function drawingPreviews(): DrawingPreviews | null { return shared }

/** Register the ```excalidraw``` fence; returns the unregister fn. */
export function registerExcalidrawFence(): () => void {
  const sessionApi = api
  const previews = createDrawingPreviews(sessionApi, (scene, dark, owner, active, options) => renderPreviewSvg(scene, dark, owner, active, sessionApi, options))
  shared = previews
  const unregister = sessionApi.markdown.registerCodeBlockRenderer('excalidraw', (code, el, ctx) => {
    void ctx
    el.classList.add('excalidraw-fence')
    const params = parseFenceParams(code)
    const height = fenceInt(params, 'height', 2000) ?? 360
    el.style.height = `${height}px`
    return sessionApi.ui.renderReact(el, <ExcalidrawFence code={code} previews={previews} sessionApi={sessionApi} />)
  }, { examples: codeBlockExamples.excalidraw })
  return () => { unregister(); if (shared === previews) shared = null; previews.dispose() }
}
