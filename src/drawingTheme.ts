import type { ValleyPluginApi } from '@valley/plugin-sdk'
import { drawingSettings, type DrawingTheme } from './settings'

/** Whether the app shows its dark theme in `doc`: a plugin frame mirrors the app's colour scheme onto its root. */
export function appIsDark(doc: Document): boolean {
  const view = doc.defaultView
  const scheme = view ? view.getComputedStyle(doc.documentElement).colorScheme : doc.documentElement.style.colorScheme
  return (scheme ?? '').trim().split(/\s+/)[0] === 'dark'
}

/** Whether drawings are shown dark in `doc` under `theme`. */
export function drawingIsDark(theme: DrawingTheme, doc: Document): boolean {
  return theme === 'app' ? appIsDark(doc) : theme === 'dark'
}

/**
 * Calls `changed` with whether drawings show dark in `doc` and whether the app does, now and whenever either changes
 * (the Drawing theme setting or the app's theme). Returns the unsubscribe.
 */
export function watchDrawingTheme(api: Pick<ValleyPluginApi, 'settings'> | undefined, doc: Document, changed: (dark: boolean, appDark: boolean) => void): () => void {
  let last = ''
  const update = () => {
    const appDark = appIsDark(doc)
    const dark = drawingIsDark(drawingSettings(api).theme, doc)
    const key = `${dark}:${appDark}`
    if (key !== last) { last = key; changed(dark, appDark) }
  }
  update()
  const view = doc.defaultView
  const observer = view ? new view.MutationObserver(update) : null
  observer?.observe(doc.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] })
  let offSettings = () => {}
  try { offSettings = api?.settings?.subscribe(update) ?? offSettings } catch { /* settings are optional in previews */ }
  return () => { observer?.disconnect(); offSettings() }
}
