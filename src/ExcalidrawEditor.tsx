/**
 * The file-owning view for `.excalidraw` files (manifest `fileViews`). The host
 * mounts it as a full workspace tab with the realm-relative `relPath`. Host-side
 * lifecycle mirrors MarkdownTab + Canvas: load on mount, debounced autosave, and
 * reload on external change while staying authoritative for in-flight edits. The
 * actual Excalidraw canvas lives on its own React root inside `island.ts`.
 *
 * Undo/redo is owned by Excalidraw's own in-canvas ⌘Z history — we deliberately do
 * NOT also push per-edit entries onto `api.undo` (that would double every stroke).
 */
import { React, api } from './runtime'
import type { FC } from 'react'
import { mountEditor, renderExportImage, type EditorHandle, type RawScene } from './island'
import { autoExportDrawing, drawingName, exportSettings, freeExportPath, writeRealmBlob } from './exportImage'
import { normalizeRelPathOpt } from '@valley/plugin-sdk/paths'
import { InvalidDrawingError, isDrawingPath, parseScene, readScene, readSceneReport, realmFileImage, writeScene } from './formats'
import { DrawingEmbed } from './DrawingEmbed'
import { realmEmbedView } from './RealmEmbed'
import { noteDrawingEdited } from './recentDrawings'
import { flushViews, rememberView, rememberedView } from './viewMemory'
import { createLinkedNote, elementsLinking, linkTarget, parseRealmLink, realmLinkDestination } from './links'
import { holdInput } from './inputHold'
import { parseSceneView, sceneForView } from './sceneView'
import type { FileBaseline } from '@valley/plugin-sdk/types'
import type { MountedPluginView, PluginEditorSnapshot } from '@valley/plugin-sdk'
import type { JumpAnchor } from '@valley/plugin-sdk/types'
import { acceptsNativeDrawingRequest, executeNativeDrawingRequest, executeDrawingViewCallback } from './actions'
import { uiText } from './localization'
import { popoverAnchor } from './popoverAnchor'
import { styleSettings, withGridDefaults } from './drawingStyle'
import { libraryFile, type LibraryFile } from './libraryFile'
import { drawingSettings } from './settings'
import { LinkPreviewCard, linkPreviewSettings, useHoveredLink } from './LinkPreview'
import { adoptDrawingDraft, claimDrawingDraftOwner, drawingDraft, saveDrawingDraft, registerDrawingSession, pendingDrawingView, notifyDrawing, subscribeDrawing } from './session'

const AUTOSAVE_MS = 600

/** Autosave once no gesture or text edit is under way: a save fences the editor, which would cut the edit off. */
function scheduleSave(timer: { current: number | undefined }, handle: { current: EditorHandle | null }, save: (handle: EditorHandle) => void): void {
  window.clearTimeout(timer.current)
  timer.current = window.setTimeout(function due() {
    const current = handle.current
    if (!current) return
    if (current.busy?.()) { timer.current = window.setTimeout(due, AUTOSAVE_MS); return }
    save(current)
  }, AUTOSAVE_MS)
}
/** A scene that never reports its load (a broken frame) still gets its view and jumps after this long. */
const SCENE_LOAD_WAIT_MS = 10_000
/** `api.workspace.onFileJump` (SDK 8.19); an older host has none and links open the drawing without its part. */
type FileJumpRegistration = (relPath: string, handler: (anchor: JumpAnchor, target: { tabId?: string }) => boolean | Promise<boolean>) => () => void
let editorInstances = 0

/** Open a realm link on a drawing element (with its `#heading` or `#^id`); an external address stays with Excalidraw. */
function openLink(href: string, fromPath: string, preventDefault: () => void, nativeEvent?: { metaKey?: boolean; ctrlKey?: boolean }): void {
  const link = parseRealmLink(href)
  if (!link) return
  preventDefault()
  const newTab = nativeEvent ? api.ui.hasModKey(nativeEvent as { metaKey: boolean; ctrlKey: boolean }) : false
  const destination = realmLinkDestination(api, link, fromPath)
  if ('missing' in destination) void createLinkedNote(api, destination.missing, fromPath).then(path => api.workspace.openFile(path, undefined, { newTab }))
  else api.workspace.openFile(destination.path, destination.anchor, { newTab })
}

const DrawingEditor: FC<{ relPath: string; mountedView?: MountedPluginView }> = ({ relPath, mountedView: incomingView }) => {
  const mountedView = React.useMemo(() => incomingView, [incomingView?.mountId, incomingView?.generation])
  const instanceId = React.useRef('')
  if (!instanceId.current) instanceId.current = `excalidraw-instance:${++editorInstances}`
  // Recovery drafts are this copy's own; a same-file sibling neither clears nor resumes them while it is open.
  const draftOwner = mountedView?.mountId ?? instanceId.current
  const sessionApi = api
  const hostRef = React.useRef<HTMLDivElement>(null)
  const hoveredLink = useHoveredLink()
  const hoverLink = React.useRef(hoveredLink.hover)
  hoverLink.current = hoveredLink.hover
  const handleRef = React.useRef<EditorHandle | null>(null)
  const lastContent = React.useRef('')
  const lastScene = React.useRef('')
  const adopting = React.useRef(true)
  const dirty = React.useRef(false)
  const fileRevisionRef = React.useRef(0)
  const refreshExternalRef = React.useRef<() => Promise<void>>(() => Promise.resolve())
  const saveTimer = React.useRef<number | undefined>(undefined)
  // Auto-export follows saves one at a time; a save made meanwhile replaces the queued one.
  const autoExportRef = React.useRef<(json: string) => void>(() => {})
  const autoExportQueue = React.useRef<{ running: boolean; next: string | null }>({ running: false, next: null })
  autoExportRef.current = (json: string) => {
    if (exportSettings(sessionApi).autoExport === 'off') return
    const queue = autoExportQueue.current
    queue.next = json
    if (queue.running) return
    queue.running = true
    void (async () => {
      while (queue.next !== null) {
        const scene = parseScene(queue.next)
        queue.next = null
        try {
          await autoExportDrawing(sessionApi, (value, options) => renderExportImage(value, options, hostRef.current?.ownerDocument ?? document, sessionApi), scene, relPath, exportSettings(sessionApi))
        } catch (reason) {
          handleRef.current?.toast?.(uiText('excalidraw.export.autoFailed', { error: reason instanceof Error ? reason.message : String(reason) }))
        }
      }
      queue.running = false
    })()
  }
  const baseline = React.useRef<FileBaseline | null>(null)
  const queue = React.useRef<Promise<unknown>>(Promise.resolve())
  const fenced = React.useRef<string | null>(null)
  const saving = React.useRef(false)
  const controlling = React.useRef(false)
  const uncertain = React.useRef(false)
  const live = React.useRef(true)
  const terminalSnapshot = React.useRef<PluginEditorSnapshot | null>(null)
  const flushRef = React.useRef<(json: string) => Promise<void>>(async () => {})
  const pendingJson = React.useRef<string | null>(null)
  // A frontmatter edit waiting for the next save: it is applied to the file the save writes, with the scene as it is then.
  const frontmatterEdit = React.useRef<((content: string) => string) | null>(null)
  const draftRevision = React.useRef({ source: '', revision: 0 })
  // Where the pointer last was over the drawing: forms opened from the palette appear there.
  const pointerAt = React.useRef<{ x: number; y: number } | null>(null)
  React.useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const move = (event: PointerEvent) => { pointerAt.current = { x: event.clientX, y: event.clientY } }
    const leave = () => { pointerAt.current = null }
    host.addEventListener('pointermove', move, true)
    host.addEventListener('pointerleave', leave)
    return () => { host.removeEventListener('pointermove', move, true); host.removeEventListener('pointerleave', leave) }
  }, [])
  const [error, setError] = React.useState('')
  const errorRef = React.useRef('')
  // A drawing that never loaded offers no save: only its text, the default app and another read.
  const [loadFailure, setLoadFailure] = React.useState<{ message: string; line?: number; text: string } | null>(null)
  const [showText, setShowText] = React.useState(false)
  const [loadAttempt, setLoadAttempt] = React.useState(0)
  const [notice, setNotice] = React.useState('')
  const loadedText = React.useRef('')
  const failureText = React.useRef<HTMLPreElement | null>(null)
  React.useEffect(() => { if (showText) failureText.current?.querySelector('.excalidraw-load-error-mark')?.scrollIntoView?.({ block: 'center' }) }, [showText])
  const editorSnapshot = React.useCallback((): PluginEditorSnapshot => {
    if (!live.current && terminalSnapshot.current) return terminalSnapshot.current
    const source = pendingJson.current ?? handleRef.current?.serialize() ?? ''
    if (draftRevision.current.source !== source) draftRevision.current = { source, revision: draftRevision.current.revision + 1 }
    return { revision: `${mountedView?.mountId ?? relPath}:${draftRevision.current.revision}`, dirty: dirty.current || Boolean(source && source !== lastScene.current), readiness: uncertain.current ? 'uncertain' : !handleRef.current ? 'loading' : saving.current ? 'saving' : 'ready' }
  }, [mountedView?.mountId, relPath])
  React.useEffect(() => {
    live.current = true
    terminalSnapshot.current = null
    if (!mountedView) return
    const off = sessionApi.realm.editors.register(mountedView, {
      getSnapshot: editorSnapshot,
      // Drawing notifications are shared by every mount; report only this copy's own draft changes, so another
      // same-file mount's view or save churn never invalidates a fence this copy has already admitted.
      subscribe: listener => {
        let last = JSON.stringify(editorSnapshot())
        return subscribeDrawing(() => { const next = JSON.stringify(editorSnapshot()); if (next !== last) { last = next; listener() } })
      },
      prepare: (revision, request) => {
        if (!live.current || fenced.current || editorSnapshot().revision !== revision) throw new Error(uiText('excalidraw.error.changed'))
        const handle = handleRef.current, host = hostRef.current
        if (!handle || !host) throw new Error(uiText('excalidraw.error.loading'))
        const readOnly = handle.getView().readOnly
        fenced.current = request.fenceId
        window.clearTimeout(saveTimer.current)
        const thaw = holdInput(host)
        handle.restoreView({ readOnly: true })
        return { validate: editorSnapshot, release: () => {
          if (fenced.current !== request.fenceId) return
          fenced.current = null
          handle.restoreView({ readOnly })
          thaw()
          if (!request.ownSave) void refreshExternalRef.current()
          // The lease stopped the pending autosave; a draft that is still unsaved gets it back.
          if (dirty.current && live.current) scheduleSave(saveTimer, handleRef, h => { void flushRef.current(h.serialize()).catch(() => {}) })
        } }
      },
      // The host's Save / Discard / Cancel dialog when this tab closes with a draft (SDK 8.19; older hosts never ask).
      save: async () => {
        if (!live.current || fenced.current) return false
        window.clearTimeout(saveTimer.current)
        await queue.current
        for (let attempt = 0; attempt < 3 && dirty.current; attempt++) {
          const json = handleRef.current?.serialize()
          if (!json) return false
          await flushRef.current(json)
        }
        const snapshot = editorSnapshot()
        return !snapshot.dirty && snapshot.readiness === 'ready'
      },
      discard: () => {
        window.clearTimeout(saveTimer.current)
        const json = handleRef.current?.serialize()
        if (json) lastScene.current = json
        dirty.current = false; pendingJson.current = null; uncertain.current = false
        errorRef.current = ''
        saveDrawingDraft(relPath, draftOwner, null)
        notifyDrawing()
      }
    } as Parameters<typeof sessionApi.realm.editors.register>[1])
    return () => {
      const snapshot = editorSnapshot()
      terminalSnapshot.current = snapshot.dirty || snapshot.readiness !== 'ready' || fenced.current ? { ...snapshot, dirty: true, readiness: 'uncertain' } : snapshot
      live.current = false
      off()
    }
  }, [draftOwner, editorSnapshot, mountedView, relPath, sessionApi])
  const flush = React.useCallback((json: string, beforeWrite?: () => Promise<void>, beforeApply?: () => void): Promise<void> => {
    const path = relPath
    const refused = (message: string, code: unknown = 'REVISION_CONFLICT'): Error => Object.assign(new Error(message), { code, outcome: 'not-applied', retryable: false, effectRefused: true })
    const write = async (): Promise<void> => {
      if (!live.current) throw refused(uiText('excalidraw.error.changed'))
      if (!json || json === lastScene.current && !frontmatterEdit.current) return
      if (uncertain.current) throw refused(uiText('excalidraw.error.save'), 'SAVE_UNCERTAIN')
      if (fenced.current) throw refused(uiText('excalidraw.error.changed'))
      await beforeWrite?.()
      const revision = editorSnapshot().revision
      saving.current = true
      notifyDrawing()
      let content: string
      let result: Awaited<ReturnType<typeof sessionApi.realm.writeFileGuarded>>
      let dispatched = false
      const expected = baseline.current
      // A generic save failure says nothing about whether bytes landed; an unchanged disk proves they did not.
      const untouched = async (): Promise<boolean> => {
        try {
          const now = (await sessionApi.realm.readFileBaseline(path))?.baseline ?? null
          return now === expected || !!now && !!expected && now.hash === expected.hash && now.size === expected.size && now.mtimeMs === expected.mtimeMs
        } catch { return false }
      }
      try {
        const edit = frontmatterEdit.current
        frontmatterEdit.current = null
        content = await writeScene(path, json, hostRef.current?.ownerDocument ?? document, sessionApi, edit ? edit(lastContent.current) : lastContent.current)
        await beforeWrite?.()
        beforeApply?.()
        if (!live.current || mountedView && editorSnapshot().revision !== revision) throw Object.assign(new Error(uiText('excalidraw.error.changed')), { outcome: 'not-applied' })
        dispatched = true
        result = mountedView ? await sessionApi.realm.editors.save(mountedView, content, baseline.current, revision) : await sessionApi.realm.writeFileGuarded(path, content, baseline.current)
        if (!live.current) throw Object.assign(new Error(uiText('excalidraw.error.changed')), { outcome: result.ok ? 'unknown' : 'not-applied', outcomeUnknown: result.ok, retryable: false })
      } catch (reason) {
        const failure = reason as { code?: unknown; outcome?: string; outcomeUnknown?: boolean }
        const unknownOutcome = failure?.outcome === 'unknown' || Boolean(failure?.outcomeUnknown)
        if (unknownOutcome) uncertain.current = true
        const message = uiText('excalidraw.error.save')
        errorRef.current = message; setError(message)
        saveDrawingDraft(path, draftOwner, { json: handleRef.current?.serialize() || json, baseline: baseline.current, error: message, uncertain: uncertain.current })
        notifyDrawing()
        saving.current = false
        notifyDrawing()
        if (!unknownOutcome && (!dispatched || failure?.outcome === 'not-applied' || await untouched())) throw refused(message, failure?.code ?? 'SAVE_REFUSED')
        throw new Error(message)
      }
      saving.current = false
      if (!result.ok) {
        const message = uiText(result.reason === 'conflict' ? 'excalidraw.error.conflict' : 'excalidraw.error.save')
        errorRef.current = message; setError(message)
        saveDrawingDraft(path, draftOwner, { json: handleRef.current?.serialize() || json, baseline: baseline.current, error: message, uncertain: uncertain.current })
        notifyDrawing()
        // A guarded conflict is decided before any write; the host's generic error can follow a dispatched write.
        if (result.reason === 'conflict') throw refused(message)
        if (await untouched()) throw refused(message, 'SAVE_REFUSED')
        throw new Error(message)
      }
      baseline.current = result.baseline
      lastContent.current = content
      lastScene.current = json
      noteDrawingEdited(path)
      autoExportRef.current(json)
      // A commit's scene is not on the canvas yet while it saves; compare what the canvas will hold, not the old scene.
      const applied = pendingJson.current ?? handleRef.current?.serialize()
      dirty.current = !!applied && applied !== json
      saveDrawingDraft(path, draftOwner, dirty.current ? { json: applied!, baseline: result.baseline, error: '' } : null)
      errorRef.current = ''; setError('')
      notifyDrawing()
      window.clearTimeout(saveTimer.current)
      if (dirty.current) scheduleSave(saveTimer, handleRef, h => { void flush(h.serialize()).catch(() => {}) })
    }
    const pending = queue.current.then(write, write)
    queue.current = pending.catch(() => {})
    return pending
  }, [draftOwner, editorSnapshot, mountedView, relPath, sessionApi])
  flushRef.current = flush

  const observe = React.useCallback(() => {
    if (!live.current) return
    const json = handleRef.current?.serialize()
    if (!json) return
    if (adopting.current) {
      adopting.current = false
      if (!dirty.current) lastScene.current = json
    }
    if (json === lastScene.current) {
      dirty.current = false
      saveDrawingDraft(relPath, draftOwner, null)
      notifyDrawing()
      return
    }
    dirty.current = true
    saveDrawingDraft(relPath, draftOwner, { json, baseline: baseline.current, error: errorRef.current, uncertain: uncertain.current })
    notifyDrawing()
    window.clearTimeout(saveTimer.current)
    if (!errorRef.current && !fenced.current) scheduleSave(saveTimer, handleRef, h => { void flush(h.serialize()).catch(() => {}) })
  }, [draftOwner, relPath, flush])

  React.useEffect(() => api.runtime.onBeforeUnload(async () => {
    window.clearTimeout(saveTimer.current)
    await queue.current
    const retained = drawingDraft(relPath, draftOwner)
    if (retained?.error) throw new Error(retained.error)
    while (dirty.current) {
      const json = handleRef.current?.serialize()
      if (!json) throw new Error(uiText('excalidraw.error.loading'))
      await flush(json)
    }
  }), [draftOwner, relPath, flush])

  // Load + mount the canvas whenever the bound file changes.
  React.useEffect(() => {
    let disposed = false
    live.current = true
    // The closures this mount hands out reach its view and editor only through `mount`, emptied at unmount: one a host or a
    // cache still holds never keeps a closed tab's document or scene alive.
    const mount: { host: HTMLDivElement | null; handle: EditorHandle | null } = { host: hostRef.current, handle: null }
    if (!mount.host) return
    const viewHost = (): HTMLDivElement => { if (!mount.host) throw new Error(uiText('excalidraw.error.changed')); return mount.host }
    const editor = (): EditorHandle => { if (!mount.handle) throw new Error(uiText('excalidraw.error.changed')); return mount.handle }
    const releaseDraftOwner = claimDrawingDraftOwner(relPath, draftOwner)
    let offSession: (() => void) | undefined, offJump: (() => void) | undefined, library: LibraryFile | null = null
    setLoadFailure(null); setShowText(false); setNotice(''); loadedText.current = ''
    let initialRevision = fileRevisionRef.current
    const readLatest = async () => {
      while (!disposed) {
        const requested = fileRevisionRef.current
        try {
          const file = await api.realm.readFileBaseline(relPath)
          if (disposed) return null
          if (requested !== fileRevisionRef.current) continue
          initialRevision = requested
          return file
        } catch (reason) {
          if (requested !== fileRevisionRef.current) continue
          throw reason
        }
      }
      return null
    }
    void readLatest().then(async (file) => {
      if (disposed) return
      if (!file) throw new Error(uiText('excalidraw.error.missing'))
      loadedText.current = file.content
      const retained = adoptDrawingDraft(relPath, draftOwner)
      const { scene, dropped } = retained ? { scene: parseScene(retained.json), dropped: 0 } : await readSceneReport(relPath, file.content, viewHost().ownerDocument, sessionApi)
      if (disposed) return
      if (dropped) setNotice(uiText('excalidraw.notice.dropped', { count: dropped }))
      baseline.current = retained?.baseline ?? file.baseline
      lastContent.current = file.content
      lastScene.current = retained ? '' : JSON.stringify(scene)
      dirty.current = !!retained
      uncertain.current = retained?.uncertain ?? false
      errorRef.current = retained?.error ?? ''; setError(errorRef.current)
      const remembered = rememberedView(sessionApi, relPath).catch(() => null)
      let viewReady = false
      // The library is one realm file every drawing shares; a file that is not a library is left alone.
      const libraryPath = drawingSettings(sessionApi).libraryPath
      library = libraryPath ? libraryFile(sessionApi, libraryPath) : null
      let libraryItems: readonly unknown[] | undefined, libraryProblem = ''
      if (library) {
        try { libraryItems = await library.load() } catch (reason) { libraryProblem = uiText('excalidraw.library.unreadable', { path: libraryPath, error: reason instanceof Error ? reason.message : String(reason) }) }
      }
      if (disposed) return
      const ownLibrary = library
      const created = await mountEditor(viewHost(), {
        initialData: withGridDefaults(scene, styleSettings(sessionApi)),
        libraryItems,
        onLibraryChange: ownLibrary && !libraryProblem ? (items) => {
          void ownLibrary.save(items).then((saved) => { if (saved !== items) void handleRef.current?.updateLibrary?.([...saved], false) })
            .catch((reason) => handleRef.current?.toast?.(uiText('excalidraw.library.saveFailed', { path: ownLibrary.path, error: reason instanceof Error ? reason.message : String(reason) })))
        } : undefined,
        toolText: (key) => uiText(`excalidraw.tool.${key}`),
        presentationText: (key) => uiText(`excalidraw.present.${key}`),
        name: drawingName(relPath),
        exportDefaults: exportSettings(sessionApi),
        renderRealmEmbed: (container, link, element) => {
          const linked = parseRealmLink(link)
          const named = typeof element.customData?.realmFile === 'string' ? element.customData.realmFile : null
          const destination = named ? { path: named } : linked ? realmLinkDestination(sessionApi, linked, relPath) : null
          container.setAttribute('data-plugin-widget-layout', 'fill')
          if (!destination || !('path' in destination)) { container.textContent = uiText('excalidraw.insert.missing', { link }); return () => { container.textContent = '' } }
          return sessionApi.ui.renderReact(container, realmEmbedView(sessionApi, destination.path, relPath))
        },
        realmSave: {
          choose: async (suggested) => {
            const folder = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/') + 1) : ''
            const wanted = normalizeRelPathOpt(folder + (suggested.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Drawing'))
            if (!wanted) return null
            const exists = async (candidate: string) => !!await sessionApi.realm.stat(candidate)
            if (wanted === relPath) return freeExportPath(exists, wanted, relPath)
            if (!await exists(wanted)) return wanted
            const copy = await freeExportPath(exists, wanted, relPath)
            const box = viewHost().getBoundingClientRect()
            const choice = await sessionApi.ui.openMenu([
              { id: 'replace', label: uiText('excalidraw.export.replace', { name: wanted.slice(wanted.lastIndexOf('/') + 1) }) },
              { id: 'copy', label: uiText('excalidraw.export.keepBoth', { name: copy.slice(copy.lastIndexOf('/') + 1) }) }
            ], { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 3) })
            return choice === 'replace' ? wanted : choice === 'copy' ? copy : null
          },
          write: (path, blob) => writeRealmBlob(sessionApi, path, blob),
          saved: (path) => uiText('excalidraw.export.saved', { path })
        },
        onViewport: (view) => { if (!disposed && viewReady) rememberView(sessionApi, relPath, view) },
        onChange: () => {
          if (disposed) return
          observe()
        },
        acceptsNativeRequest: acceptsNativeDrawingRequest,
        onNativeRequest: mountedView ? request => executeNativeDrawingRequest(sessionApi, mountedView, request) : undefined,
        onLinkHover: (link) => hoverLink.current(link),
        previewWithoutKey: () => linkPreviewSettings(sessionApi).withoutKey,
        onLinkOpen: (href, preventDefault, elementId, nativeEvent) => { if (!mountedView) { openLink(href, relPath, preventDefault, nativeEvent); return }; preventDefault(); const external = !parseRealmLink(href); void executeDrawingViewCallback(sessionApi, mountedView, external ? 'element-link-external-open' : 'element-link-realm-open', { elementId, link: href, ...(external ? {} : { newTab: nativeEvent ? sessionApi.ui.hasModKey(nativeEvent as { metaKey: boolean; ctrlKey: boolean }) : false }) }).catch(reason => { errorRef.current = String(reason); setError(errorRef.current) }) }
      })
      // The tab may have been torn down while the library lazy-loaded.
      if (disposed) {
        created.unmount()
        return
      }
      mount.handle = created
      handleRef.current = created
      if (libraryProblem) editor().toast?.(libraryProblem)
      ownLibrary?.onExternal((items) => { void handleRef.current?.updateLibrary?.(items, false) })
      observe()
      if (!retained && initialRevision !== fileRevisionRef.current) await refreshExternalRef.current()
      if (disposed) return
      let viewSource = '', viewScene = '', viewSequence = 0
      const active = (): void => { if (!live.current || disposed || fenced.current || sessionApi !== api) throw new Error(uiText('excalidraw.error.changed')) }
      const persistence = async () => {
        active()
        const file = await sessionApi.realm.readFileBaseline(relPath)
        active()
        if (!file?.baseline) throw new Error(uiText('excalidraw.error.missing'))
        return { diskRevision: JSON.stringify(file.baseline), draftRevision: editorSnapshot().revision, dirty: editorSnapshot().dirty, uncertain: uncertain.current, error: errorRef.current }
      }
      offSession = registerDrawingSession(relPath, {
        get: () => {
          active()
          const revision = editor().serialize(); if (!revision) throw new Error(uiText('excalidraw.error.loading'))
          // The scene is parsed only when a caller reads it: view and selection snapshots of a large drawing never pay for it.
          const view = editor().getView(), source = JSON.stringify([view, errorRef.current, uncertain.current])
          if (source !== viewSource || revision !== viewScene) { viewSource = source; viewScene = revision; viewSequence++ }
          let scene: RawScene | undefined
          return { revision, get scene() { return scene ??= JSON.parse(revision) as RawScene }, view, error: errorRef.current, sceneRevision: editorSnapshot().revision, viewRevision: `excalidraw-view:${mountedView?.mountId ?? relPath}:${mountedView?.generation ?? 0}:${viewSequence}`, ready: !saving.current && !uncertain.current, uncertain: uncertain.current, blocked: Boolean(fenced.current || controlling.current) }
        },
        restore: (view) => { if (!live.current || disposed || fenced.current) throw new Error(uiText('excalidraw.error.changed')); editor().restoreView(view) },
        reveal: editor().revealElements ? (ids) => { active(); return editor().revealElements!(ids) } : undefined,
        details: editor().details ? () => {
          active()
          const { stats, tool } = editor().details!(), view = editor().getView()
          const status = errorRef.current ? 'error' as const : saving.current ? 'saving' as const : dirty.current ? 'unsaved' as const : 'saved' as const
          return { stats, tool, selected: view.selectedIds.length, zoom: view.zoom, status, savedAt: baseline.current?.mtimeMs ?? null }
        } : undefined,
        controls: editor().controls ? () => { active(); return editor().controls!() } : undefined,
        action: editor().nativeAction ? async (name, value, beforePerform, beforeApply, beforeEffect) => {
          active()
          if (controlling.current) throw new Error('The drawing controls are busy.')
          window.clearTimeout(saveTimer.current)
          const thaw = holdInput(viewHost())
          try { await editor().nativeAction!(name, value, () => { beforePerform(); controlling.current = true }, beforeApply, beforeEffect); active(); await flush(editor().serialize()); notifyDrawing() }
          catch (reason) {
            const failure = reason as { outcomeUnknown?: boolean }
            if (failure.outcomeUnknown) { uncertain.current = true; errorRef.current = String(reason); setError(errorRef.current); saveDrawingDraft(relPath, draftOwner, { json: editor().serialize(), baseline: baseline.current, error: errorRef.current, uncertain: true }); window.clearTimeout(saveTimer.current) }
            throw reason
          } finally { controlling.current = false; thaw(); notifyDrawing() }
        } : undefined,
        tool: editor().tool ? async (type, beforeEffect = async () => {}) => { active(); if (controlling.current) throw new Error('The drawing controls are busy.'); const thaw = holdInput(viewHost()); try { const before = editor().serialize(); await editor().tool!(type, async () => { await beforeEffect(); controlling.current = true }); active(); const after = editor().serialize(); if (after !== before) await flush(after) } finally { controlling.current = false; thaw(); notifyDrawing() } } : undefined,
        pen: editor().pen ? enabled => { active(); editor().pen!(enabled) } : undefined,
        toolLock: editor().toolLock ? () => { active(); editor().toolLock!() } : undefined,
        library: editor().library ? () => { active(); return editor().library!() } : undefined,
        updateLibrary: editor().updateLibrary ? async (items, merge) => { active(); await editor().updateLibrary!(items, merge); active() } : undefined,
        sidebar: editor().sidebar ? open => { active(); editor().sidebar!(open) } : undefined,
        nativeControl: editor().nativeControl ? async (form, action, value, beforeEffect) => { active(); if (controlling.current) throw new Error('The drawing controls are busy.'); const thaw = holdInput(viewHost()); try { await editor().nativeControl!(form, action, value, async () => { await beforeEffect(); controlling.current = true }); active(); await flush(editor().serialize()); notifyDrawing() } finally { controlling.current = false; thaw(); notifyDrawing() } } : undefined,
        nativeEdit: editor().nativeEdit ? async (action, value, beforeEffect) => { active(); if (controlling.current) throw new Error('The drawing controls are busy.'); window.clearTimeout(saveTimer.current); const thaw = holdInput(viewHost()); try { await editor().nativeEdit!(action, value, async () => { await beforeEffect(); controlling.current = true }); active(); await flush(editor().serialize()); notifyDrawing() } catch (reason) { const failure = reason as { outcomeUnknown?: boolean }; if (failure.outcomeUnknown) { uncertain.current = true; errorRef.current = String(reason); setError(errorRef.current); saveDrawingDraft(relPath, draftOwner, { json: editor().serialize(), baseline: baseline.current, error: errorRef.current, uncertain: true }); window.clearTimeout(saveTimer.current) } throw reason } finally { controlling.current = false; thaw(); notifyDrawing() } } : undefined,
        exportDialog: () => editor().openExportDialog?.(),
        frontmatter: (edit) => {
          if (!live.current || disposed || fenced.current) return Promise.reject(new Error(uiText('excalidraw.error.changed')))
          if (editor().getView().readOnly) return Promise.reject(new Error(uiText('excalidraw.error.readOnly')))
          const earlier = frontmatterEdit.current
          const pending = earlier ? (content: string) => edit(earlier(content)) : edit
          frontmatterEdit.current = pending
          window.clearTimeout(saveTimer.current)
          // A refused save takes the edit with it: the caller hears the failure, and no later save applies it silently.
          return flush(editor().serialize()).catch((reason) => { if (frontmatterEdit.current === pending) frontmatterEdit.current = null; throw reason })
        },
        presentation: editor().presentation,
        insertRealmFile: async (path: string, as: 'image' | 'embed') => {
          if (as === 'embed') { editor().insertEmbeddable?.({ link: `[[${linkTarget(sessionApi, path)}]]`, customData: { realmFile: path } }); return }
          const image = await realmFileImage(sessionApi, path, hostRef.current?.ownerDocument ?? document)
          if (!image) throw new Error(uiText('excalidraw.insert.unreadable', { path }))
          await editor().insertImage?.(image, { link: `[[${linkTarget(sessionApi, path)}]]`, customData: { realmFile: path } }, isDrawingPath(path) ? 800 : 640)
        },
        owner: () => hostRef.current?.ownerDocument ?? document,
        popoverAnchor: (width) => hostRef.current ? popoverAnchor(hostRef.current, pointerAt.current, width) : null,
        insertPictures: async (pictures, layout) => { active(); const current = editor(); if (!current.insertPictures) throw new Error(uiText('excalidraw.insert.noDrawing')); return current.insertPictures(pictures, layout) },
        replacePicture: async (id, picture) => { active(); const current = editor(); if (!current.replacePicture) throw new Error(uiText('excalidraw.insert.noDrawing')); current.replacePicture(id, picture) },
        setAppState: async (patch, save) => {
          active()
          editor().updateScene({ appState: patch } as RawScene, false)
          if (save) { window.clearTimeout(saveTimer.current); await flush(editor().serialize()) }
        },
        editElements: async (edit) => {
          active()
          const current = editor()
          if (!current.editElements) throw new Error(uiText('excalidraw.insert.noDrawing'))
          // Saved at once: the command may move on to another tab, where a hidden drawing's autosave waits.
          const ids = current.editElements(edit)
          if (ids.length) { window.clearTimeout(saveTimer.current); await flush(editor().serialize()) }
          return ids
        },
        insertShapes: async (shapes, size) => { active(); const current = editor(); if (!current.insertShapes) throw new Error(uiText('excalidraw.insert.noDrawing')); return current.insertShapes(shapes, size) },
        persistence,
        lifecycle: async (action, diskRevision, draftRevision, beforeEffect, beforeApply) => {
          active()
          const assertPersistence = async () => { const current = await persistence(); if (current.diskRevision !== diskRevision || current.draftRevision !== draftRevision) throw new Error(uiText('excalidraw.error.changed')) }
          window.clearTimeout(saveTimer.current)
          await queue.current
          await assertPersistence(); await beforeEffect(); await assertPersistence()
          if (action === 'retry-save') { if (uncertain.current) throw new Error(uiText('excalidraw.error.save')); await flush(editor().serialize(), beforeEffect, beforeApply); return }
          const file = await sessionApi.realm.readFileBaseline(relPath)
          if (!file?.baseline) throw new Error(uiText('excalidraw.error.missing'))
          const scene = await readScene(relPath, file.content, viewHost().ownerDocument, sessionApi)
          await assertPersistence(); await beforeEffect(); await assertPersistence(); beforeApply(); active()
          baseline.current = file.baseline; lastContent.current = file.content; dirty.current = false
          lastScene.current = JSON.stringify(scene); adopting.current = true; uncertain.current = false
          saveDrawingDraft(relPath, draftOwner, null); editor().updateScene(scene); observe()
          errorRef.current = ''; setError(''); notifyDrawing()
        },
        commit: async (scene, revision, beforeWrite, beforeApply) => {
          if (!live.current || disposed || fenced.current) throw new Error(uiText('excalidraw.error.changed'))
          if (editor().getView().readOnly) throw new Error(uiText('excalidraw.error.readOnly'))
          if (editor().serialize() !== revision) throw new Error(uiText('excalidraw.error.changed'))
          window.clearTimeout(saveTimer.current)
          const wasDirty = dirty.current
          const thaw = beforeWrite ? holdInput(viewHost()) : null
          if (!beforeWrite) editor().restoreView({ readOnly: true })
          try {
            const previous = JSON.parse(revision) as RawScene
            const next = { ...previous, ...scene, appState: { ...previous.appState, ...scene.appState } }
            const json = JSON.stringify(next)
            pendingJson.current = json
            dirty.current = true
            try { await flush(json, beforeWrite, beforeApply) } catch (reason) { if (lastScene.current !== json) dirty.current = wasDirty; throw reason }
            if (!live.current || disposed) throw new Error(uiText('excalidraw.error.changed'))
            // Adopt Excalidraw's own normalization of the saved scene as clean, as load and refresh do, so a commit
            // never chains a second unaddressed save (or an autosave) behind the one its caller authorized.
            window.clearTimeout(saveTimer.current)
            pendingJson.current = null
            dirty.current = false
            adopting.current = true
            editor().updateScene(next, true)
            observe()
            notifyDrawing()
          } finally { pendingJson.current = null; if (thaw) thaw(); else editor().restoreView({ readOnly: false }); notifyDrawing() }
        }
      }, mountedView, sessionApi)
      // The view, a fit and jumps act on the loaded scene; before that Excalidraw's own load would undo them.
      if (editor().loaded) {
        let timer: number | undefined
        await Promise.race([editor().loaded, new Promise<void>((resolve) => { timer = window.setTimeout(resolve, SCENE_LOAD_WAIT_MS) })])
        window.clearTimeout(timer)
      }
      if (disposed) return
      const pending = pendingDrawingView(relPath)
      if (pending) editor().restoreView(pending)
      // Where the drawing was last looked at, else fitted to its content; a view requested before mount wins.
      if (pending?.zoom === undefined && pending?.scrollX === undefined && pending?.scrollY === undefined) {
        const view = await remembered
        if (disposed) return
        if (view) editor().restoreView(view); else editor().fitToContent?.()
      }
      // A view kept from a wider (or other) pane that shows little of the drawing here gives way to the content.
      editor().keepContentInView?.()
      viewReady = true
      // Links and search hits into this drawing (`#^elementId`, `#^frame=…`, `#Heading`) select and show their part.
      const onFileJump = (sessionApi.workspace as { onFileJump?: FileJumpRegistration }).onFileJump
      offJump = onFileJump?.call(sessionApi.workspace, relPath, (anchor, target) => {
        if (disposed || target.tabId && mountedView?.tabId && target.tabId !== mountedView.tabId) return false
        if (anchor.type === 'none') return true
        // A backlink from this drawing names the link it holds: show the elements holding it, or just the drawing.
        if (anchor.type === 'markdown-line') {
          const json = anchor.snippet ? editor().serialize() : null, ids = json ? elementsLinking(parseScene(json).elements as Parameters<typeof elementsLinking>[0], anchor.snippet!) : []
          if (ids.length) editor().revealElements?.(ids)
          return true
        }
        if (anchor.type !== 'markdown-heading') return false
        const json = editor().serialize(), part = json ? sceneForView(parseScene(json), parseSceneView(anchor.heading)) : null
        return !!part?.found && part.focusIds.length > 0 && (editor().revealElements?.(part.focusIds) ?? false)
      })
    }).catch((reason) => {
      if (disposed) return
      if (!handleRef.current) { setLoadFailure({ message: reason instanceof Error ? reason.message : String(reason), line: reason instanceof InvalidDrawingError ? reason.line : undefined, text: loadedText.current }); return }
      errorRef.current = String(reason); setError(String(reason))
    })
    return () => {
      disposed = true
      if (live.current) {
        const snapshot = editorSnapshot()
        terminalSnapshot.current = snapshot.dirty || snapshot.readiness !== 'ready' || fenced.current ? { ...snapshot, dirty: true, readiness: 'uncertain' } : snapshot
        live.current = false
      }
      window.clearTimeout(saveTimer.current)
      const h = handleRef.current
      if (h && dirty.current) saveDrawingDraft(relPath, draftOwner, { json: pendingJson.current ?? h.serialize(), baseline: baseline.current, error: errorRef.current, uncertain: uncertain.current })
      releaseDraftOwner()
      offJump?.()
      void flushViews(sessionApi)
      offSession?.()
      library?.dispose()
      h?.unmount()
      handleRef.current = null
      mount.handle = null
      mount.host = null
    }
  }, [draftOwner, relPath, flush, observe, sessionApi, editorSnapshot, loadAttempt])

  // Reload after an external edit — never while we hold unsaved changes.
  React.useEffect(() => {
    let disposed = false
    let pending = false
    let running: Promise<void> = Promise.resolve()
    const refresh = async (): Promise<void> => {
      pending = true
      try {
        while (!disposed && !dirty.current && !fenced.current && !controlling.current && handleRef.current) {
          const requested = fileRevisionRef.current
          const written = lastContent.current
          try {
            const file = await api.realm.readFileBaseline(relPath)
            if (disposed || dirty.current || fenced.current || controlling.current) return
            if (requested !== fileRevisionRef.current) continue
            if (written !== lastContent.current) return
            if (!file) throw new Error(uiText('excalidraw.error.missing'))
            if (file.content !== lastContent.current) {
              const scene = await readScene(relPath, file.content, hostRef.current?.ownerDocument ?? document, sessionApi)
              if (disposed || dirty.current || fenced.current || controlling.current) return
              if (requested !== fileRevisionRef.current) continue
              if (written !== lastContent.current) return
              baseline.current = file.baseline
              lastContent.current = file.content
              lastScene.current = JSON.stringify(scene)
              adopting.current = true
              handleRef.current?.updateScene(scene)
              observe()
              notifyDrawing()
            }
          } catch (reason) {
            if (disposed || dirty.current) return
            if (requested !== fileRevisionRef.current) continue
            if (written !== lastContent.current) return
            errorRef.current = String(reason); setError(String(reason))
          }
          if (requested === fileRevisionRef.current) return
        }
      } finally { pending = false }
    }
    const requestRefresh = (): Promise<void> => {
      if (!disposed && !dirty.current && !controlling.current && handleRef.current && !pending) running = refresh()
      return running
    }
    refreshExternalRef.current = requestRefresh
    const off = api.realm.onChanged((info) => {
      if (!info.full && !info.changes.some((change) => change.relPath === relPath || relPath.startsWith(`${change.relPath}/`))) return
      fileRevisionRef.current++
      void requestRefresh()
    })
    return () => {
      disposed = true
      if (refreshExternalRef.current === requestRefresh) refreshExternalRef.current = () => Promise.resolve()
      off()
    }
  }, [relPath, observe, sessionApi])


  const reloadDisk = async (): Promise<void> => {
    if (!live.current || fenced.current) throw new Error(uiText('excalidraw.error.changed'))
    const choice = await api.ui.confirm({ title: uiText('excalidraw.action.reload'), message: uiText('excalidraw.error.discard'), actions: [{ label: uiText('excalidraw.action.cancel'), value: 'cancel', variant: 'ghost' }, { label: uiText('excalidraw.action.reload'), value: 'reload', variant: 'danger' }] })
    if (choice !== 'reload') return
    if (mountedView) { await executeDrawingViewCallback(sessionApi, mountedView, 'reload-disk'); return }
    try {
      window.clearTimeout(saveTimer.current)
      await queue.current
      const file = await api.realm.readFileBaseline(relPath)
      if (!file) throw new Error(uiText('excalidraw.error.missing'))
      const scene = await readScene(relPath, file.content, hostRef.current?.ownerDocument ?? document, sessionApi)
      if (!live.current || fenced.current) throw new Error(uiText('excalidraw.error.changed'))
      baseline.current = file.baseline; lastContent.current = file.content; dirty.current = false
      lastScene.current = JSON.stringify(scene); adopting.current = true; uncertain.current = false
      saveDrawingDraft(relPath, draftOwner, null); handleRef.current?.updateScene(scene)
      observe()
      errorRef.current = ''; setError(''); notifyDrawing()
    } catch (reason) { errorRef.current = String(reason); setError(String(reason)) }
  }

  const failureCard = loadFailure && <div className="excalidraw-load-error" role="alert">
    <p>{loadFailure.message}</p>
    {loadFailure.line !== undefined && <p>{uiText('excalidraw.error.line', { line: loadFailure.line })}</p>}
    <div className="excalidraw-load-error-actions">
      <button onClick={() => setLoadAttempt((attempt) => attempt + 1)}>{uiText('excalidraw.action.reload')}</button>
      {loadFailure.text && <button aria-expanded={showText} onClick={() => setShowText((shown) => !shown)}>{uiText(showText ? 'excalidraw.action.hideText' : 'excalidraw.action.showText')}</button>}
      <button onClick={() => api.files.openWithDefaultApp(relPath)}>{uiText('excalidraw.action.openDefault')}</button>
    </div>
    {showText && <pre ref={failureText} className="excalidraw-load-error-text" tabIndex={0}>{loadFailure.text.split('\n').map((line, index) => <span key={index} className={index + 1 === loadFailure.line ? 'excalidraw-load-error-mark' : undefined}>{`${String(index + 1).padStart(4)}  ${line}\n`}</span>)}</pre>}
  </div>
  const noticeCard = notice && !error && !loadFailure && <div className="excalidraw-notice" role="status">{notice}<button onClick={() => setNotice('')}>{uiText('excalidraw.action.dismiss')}</button></div>
  return <><div ref={hostRef} className="excalidraw-editor" data-native-history />{hoveredLink.link && <LinkPreviewCard pluginApi={sessionApi} fromPath={relPath} link={hoveredLink.link} secondOrder={linkPreviewSettings(sessionApi).secondOrder} onKeep={hoveredLink.keep} onClose={hoveredLink.close} />}{failureCard}{noticeCard}{error && !loadFailure && <div className="excalidraw-save-error" role="alert">{error}<button onClick={() => { if (mountedView) void executeDrawingViewCallback(sessionApi, mountedView, 'retry-save').catch(() => {}); else { const json = handleRef.current?.serialize(); if (json) void flush(json).catch(() => {}) } }}>{uiText('excalidraw.action.retry')}</button><button onClick={() => void reloadDisk()}>{uiText('excalidraw.action.reload')}</button></div>}</>
}

/** The file view: a live editor in a tab, a static preview where a note embeds the drawing (`embedded`). */
const ExcalidrawEditor: FC<{ relPath: string; mountedView?: MountedPluginView; embedded?: boolean; viewName?: string; embedOptions?: readonly string[] }> = ({ relPath, mountedView, embedded, viewName, embedOptions }) => embedded
  ? <DrawingEmbed key={relPath} relPath={relPath} viewName={viewName} embedOptions={embedOptions} />
  : <DrawingEditor key={relPath} relPath={relPath} mountedView={mountedView} />

export default ExcalidrawEditor
