import type { PluginMetadataFact, PluginMetadataProvider, ValleyPluginApi } from '@valley/plugin-sdk'
import { indexedDrawingCount } from './drawingSearch'
import { DRAWING_EXTENSIONS } from './formats'
import { uiText } from './localization'
import { openDrawingCount } from './session'
import { drawingSettings } from './settings'

/** What only the running plugin knows, for Settings → Metadata: the formats it opens, where new drawings go,
 *  how many drawings are open and how many the search index holds. */
export function drawingFacts(pluginApi: Pick<ValleyPluginApi, 'settings'>, open: number, indexed: number | null): PluginMetadataFact[] {
  const settings = drawingSettings(pluginApi)
  const fact = (id: string, value: string): PluginMetadataFact => ({ id: `excalidraw.${id}`, labelKey: `excalidraw.meta.${id}`, label: uiText(`excalidraw.meta.${id}`), value })
  const newDrawings = [
    settings.newDrawingFormat,
    settings.drawingFolder || uiText('excalidraw.meta.nextToActive'),
    ...(settings.drawingTemplate ? [uiText('excalidraw.meta.template', { name: settings.drawingTemplate })] : [])
  ]
  return [
    fact('formats', DRAWING_EXTENSIONS.join(' · ')),
    fact('newDrawings', newDrawings.join(' · ')),
    fact('open', String(open)),
    ...(indexed === null ? [] : [fact('indexed', String(indexed))])
  ]
}

export function drawingMetadataProvider(pluginApi: ValleyPluginApi): PluginMetadataProvider {
  return { id: 'excalidraw.metadata', labelKey: 'manifest.name', label: 'Excalidraw', facts: () => drawingFacts(pluginApi, openDrawingCount(pluginApi), indexedDrawingCount()) }
}
