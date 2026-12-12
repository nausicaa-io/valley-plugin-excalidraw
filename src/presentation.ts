// Frames as slides: a drawing's frames, in the order they were added, shown one at a time filling the view, with the
// stock editor in view and zen mode and the frame outlines hidden. Arrow keys, Space, Page Up/Down, Home and End move;
// Escape ends it and puts the view back as it was. Full screen is separate: in full screen, Escape leaves full screen first.

export type FrameElement = { id: string; type: string; name?: string | null; isDeleted?: boolean; x: number; y: number; width: number; height: number }

/** The drawing's frames, in scene order (the order they were added). */
export function presentationFrames(elements: readonly unknown[]): FrameElement[] {
  return elements.filter((value): value is FrameElement => {
    const element = value as Partial<FrameElement> | null
    return !!element && typeof element.id === 'string' && (element.type === 'frame' || element.type === 'magicframe') && element.isDeleted !== true && Number.isFinite(element.x) && Number.isFinite(element.y) && (element.width ?? 0) > 0 && (element.height ?? 0) > 0
  })
}

/** The frame's own name, or "Frame n" (1-based) in the user's language. */
export function frameTitle(frame: Pick<FrameElement, 'name'>, index: number, unnamed: (index: number) => string): string {
  const name = typeof frame.name === 'string' ? frame.name.trim() : ''
  return name || unnamed(index + 1)
}

/** Zoom and scroll that show the whole frame as large as the view allows, centred, with a small margin. */
export function fitFrame(frame: Pick<FrameElement, 'x' | 'y' | 'width' | 'height'>, view: { width: number; height: number }, margin = 0.04): { zoom: number; scrollX: number; scrollY: number } {
  const zoom = Math.min(30, Math.max(0.1, Math.min(view.width / frame.width, view.height / frame.height) * (1 - margin * 2)))
  return { zoom, scrollX: view.width / 2 / zoom - (frame.x + frame.width / 2), scrollY: view.height / 2 / zoom - (frame.y + frame.height / 2) }
}

/** Which slide a key goes to from `index` of `count`, or null when the key is not a slide key. */
export function slideForKey(key: string, index: number, count: number): number | 'exit' | null {
  if (key === 'Escape') return 'exit'
  if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown' || key === ' ' || key === 'Enter') return Math.min(count - 1, index + 1)
  if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp' || key === 'Backspace') return Math.max(0, index - 1)
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}

export type PresentationText = (key: 'start' | 'previous' | 'next' | 'exit' | 'fullscreen' | 'noFrames' | 'fullscreenRefused') => string

type AppState = {
  width: number; height: number; scrollX: number; scrollY: number; zoom: { value: number }; viewBackgroundColor?: string
  viewModeEnabled: boolean; zenModeEnabled: boolean; selectedElementIds: Record<string, boolean>
  frameRendering?: { enabled: boolean; name: boolean; outline: boolean; clip: boolean }
}
export interface PresentationApi {
  getSceneElements(): readonly unknown[]
  getAppState(): AppState
  updateScene(update: { appState: Partial<AppState> & Record<string, unknown>; captureUpdate: unknown }): void
  setToast(toast: { message: string; duration?: number; closable?: boolean } | null): void
  onScrollChange?(callback: (scrollX: number, scrollY: number, zoom: { value: number }) => void): () => void
}

/** Where a frame sits on screen, relative to the editor's top-left corner. */
export function frameOnScreen(frame: Pick<FrameElement, 'x' | 'y' | 'width' | 'height'>, scrollX: number, scrollY: number, zoom: number): { left: number; top: number; width: number; height: number } {
  return { left: (frame.x + scrollX) * zoom, top: (frame.y + scrollY) * zoom, width: frame.width * zoom, height: frame.height * zoom }
}

export interface Presentation {
  /** Start at `index` (default the first frame), or move there while presenting; null when the drawing has no frames. */
  show(index?: number): { index: number; count: number } | null
  /** Where the presentation stands, or null when it is not running. */
  state(): { index: number; count: number; frame: string } | null
  stop(): void
  /** Whether the editor fills the screen. */
  fullscreen(): boolean
  /** Put the editor into full screen or take it out; resolves false when the browser refused (no click or key in the drawing). */
  toggleFullscreen(): Promise<boolean>
  dispose(): void
}

const ICONS = {
  previous: ['M15 6l-6 6 6 6'],
  next: ['M9 6l6 6-6 6'],
  fullscreen: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'],
  exit: ['M6 6l12 12', 'M18 6L6 18']
} as const

/**
 * Wire presentation and full screen to a mounted editor: Shift+Alt+P starts or ends a presentation, Shift+Alt+F
 * toggles full screen, and while presenting the slide keys move between frames. `changed` fires when either starts or
 * ends, so the host can update what it shows.
 */
export function installPresentation(host: HTMLElement, api: () => PresentationApi | null, never: unknown, text: PresentationText, changed: () => void = () => {}): Presentation {
  const doc = host.ownerDocument, view = doc.defaultView!
  let frames: FrameElement[] = [], index = 0, saved: Partial<AppState> | null = null, overlay: HTMLElement | null = null, counter: HTMLElement | null = null
  let mask: HTMLElement | null = null, offScroll: (() => void) | null = null, refit = 0

  const button = (key: keyof typeof ICONS, run: () => void): HTMLButtonElement => {
    const element = doc.createElement('button')
    element.type = 'button'
    element.className = 'excalidraw-presentation-button'
    element.dataset.testid = `presentation-${key}`
    element.title = text(key)
    element.setAttribute('aria-label', text(key))
    element.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[key].map((d) => `<path d="${d}"/>`).join('')}</svg>`
    element.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); run() })
    return element
  }
  const showOverlay = () => {
    if (overlay) return
    overlay = doc.createElement('div')
    overlay.className = 'excalidraw-presentation'
    overlay.setAttribute('role', 'toolbar')
    counter = doc.createElement('span')
    counter.className = 'excalidraw-presentation-counter'
    counter.setAttribute('aria-live', 'polite')
    overlay.append(button('previous', () => go(index - 1)), counter, button('next', () => go(index + 1)), button('fullscreen', () => { void presentation.toggleFullscreen() }), button('exit', () => presentation.stop()))
    mask = doc.createElement('div')
    mask.className = 'excalidraw-presentation-mask'
    mask.setAttribute('aria-hidden', 'true')
    host.append(mask, overlay)
  }
  // Everything outside the slide is covered in the drawing's background, so neighbouring frames never show.
  const placeMask = (scrollX: number, scrollY: number, zoom: number) => {
    const frame = frames[index]
    if (!mask || !frame) return
    const box = frameOnScreen(frame, scrollX, scrollY, zoom)
    Object.assign(mask.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, color: api()?.getAppState().viewBackgroundColor || '#ffffff' })
  }
  // The editor's own size lags a resize by a frame, so measure the host itself.
  const viewSize = (state: AppState) => ({ width: host.clientWidth || state.width, height: host.clientHeight || state.height })
  const refreshFrames = () => {
    const imp = api()
    const current = frames[index]?.id
    frames = imp ? presentationFrames(imp.getSceneElements()) : []
    const at = current ? frames.findIndex((frame) => frame.id === current) : -1
    if (at >= 0) index = at
  }
  const go = (next: number) => {
    const imp = api()
    if (!imp || !saved) return
    refreshFrames()
    if (!frames.length) { presentation.stop(); return }
    index = Math.max(0, Math.min(frames.length - 1, next))
    const fit = fitFrame(frames[index], viewSize(imp.getAppState()))
    imp.updateScene({ appState: { zoom: { value: fit.zoom }, scrollX: fit.scrollX, scrollY: fit.scrollY, selectedElementIds: {} }, captureUpdate: never })
    placeMask(fit.scrollX, fit.scrollY, fit.zoom)
    if (counter) counter.textContent = `${index + 1} / ${frames.length}`
    host.dataset.presentationSlide = String(index + 1)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey) return
    const active = doc.activeElement
    if (active && active !== doc.body && !host.contains(active)) return
    if (event.altKey && event.shiftKey && (event.code === 'KeyF' || event.code === 'KeyP')) {
      event.preventDefault(); event.stopImmediatePropagation()
      if (event.code === 'KeyF') void presentation.toggleFullscreen()
      else if (saved) presentation.stop()
      else if (!presentation.show()) api()?.setToast({ message: text('noFrames'), duration: 3000 })
      return
    }
    if (!saved || event.altKey) return
    const target = slideForKey(event.key, index, frames.length)
    if (target === null) return
    event.preventDefault(); event.stopImmediatePropagation()
    if (target === 'exit') presentation.stop()
    else go(target)
  }
  const onResize = () => {
    if (!saved) return
    go(index)
    view.cancelAnimationFrame(refit)
    refit = view.requestAnimationFrame(() => { if (saved) go(index) })
  }

  const presentation: Presentation = {
    show(at = 0) {
      const imp = api()
      if (!imp) return null
      if (!saved) {
        const all = presentationFrames(imp.getSceneElements())
        if (!all.length) return null
        frames = all
        const state = imp.getAppState()
        saved = { viewModeEnabled: state.viewModeEnabled, zenModeEnabled: state.zenModeEnabled, scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom, selectedElementIds: state.selectedElementIds, frameRendering: state.frameRendering }
        imp.updateScene({ appState: { viewModeEnabled: true, zenModeEnabled: true, frameRendering: { enabled: true, clip: true, name: false, outline: false } }, captureUpdate: never })
        host.classList.add('excalidraw-presenting')
        showOverlay()
        view.addEventListener('resize', onResize)
        doc.addEventListener('fullscreenchange', onResize)
        offScroll = imp.onScrollChange?.((scrollX, scrollY, zoom) => placeMask(scrollX, scrollY, zoom.value)) ?? null
        changed()
      }
      go(at)
      return saved ? { index, count: frames.length } : null
    },
    state() {
      if (!saved) return null
      refreshFrames()
      return frames.length ? { index, count: frames.length, frame: frames[index]?.id ?? '' } : null
    },
    stop() {
      if (!saved) return
      const restore = saved
      saved = null
      view.removeEventListener('resize', onResize)
      doc.removeEventListener('fullscreenchange', onResize)
      view.cancelAnimationFrame(refit)
      offScroll?.(); offScroll = null
      overlay?.remove(); overlay = null; counter = null
      mask?.remove(); mask = null
      host.classList.remove('excalidraw-presenting')
      delete host.dataset.presentationSlide
      api()?.updateScene({ appState: restore as Partial<AppState> & Record<string, unknown>, captureUpdate: never })
      changed()
    },
    fullscreen() { return doc.fullscreenElement === host },
    async toggleFullscreen() {
      if (doc.fullscreenElement) { await doc.exitFullscreen().catch(() => {}); return true }
      try {
        await host.requestFullscreen()
        return true
      } catch {
        api()?.setToast({ message: text('fullscreenRefused'), duration: 5000, closable: true })
        return false
      }
    },
    dispose() {
      presentation.stop()
      doc.removeEventListener('keydown', onKey, true)
      if (doc.fullscreenElement === host) void doc.exitFullscreen().catch(() => {})
    }
  }
  doc.addEventListener('keydown', onKey, true)
  return presentation
}
