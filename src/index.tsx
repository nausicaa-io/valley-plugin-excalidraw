/**
 * Excalidraw — a real Excalidraw whiteboard that owns the `.excalidraw` file type
 * (standard Excalidraw JSON, portable with excalidraw.com). The host mounts
 * `ExcalidrawEditor` as a full workspace tab whenever a `.excalidraw` file opens
 * (manifest `fileViews`), passing the realm-relative `relPath`; the editor
 * reads/writes the file through `api.realm` and owns its debounced persistence.
 *
 * Note integration: a ```excalidraw``` code block embeds a drawing inside a
 * note (static SVG preview, click to open), and `[[wikilinks]]` on drawing elements
 * navigate to realm notes. The Excalidraw React library renders on its own bundled
 * React root inside `island.ts` (never the host instance).
 */
import { AGENT_TOOL_PROVIDER_V1, PLUGIN_METADATA_V1, SEARCH_RESULT_ACTION_V1, type ValleyPluginApi, type ValleyPluginModule } from '@valley/plugin-sdk'
import { drawingMetadataProvider } from './metadata'
import { createDrawingSearchAction, startDrawingSearch } from './drawingSearch'
import { initRuntime } from './runtime'
import { injectStyles } from './styles'
import { registerDrawingSurfaces } from './surfaces'
import { registerDrawingDetails } from './details'
import { registerExcalidrawCommands } from './commands'
import { registerExcalidrawFence } from './fence'
import { disposeExcalidrawStyles } from './island'
import ExcalidrawEditor from './ExcalidrawEditor'
import { initLocalization } from './localization'
import { registerDrawingActions } from './actions'
import { registerEmbedCommands } from './embedCommands'
import { registerExportCommands } from './exportCommands'
import { registerInsertCommands } from './insertCommands'
import { registerNavigateCommands } from './navigateCommands'
import { registerConvertCommands } from './convertCommand'
import { drawingAgentTools, registerAgentCommands } from './agentTools'
import { flushViews, forgetViewMemory } from './viewMemory'

export function register(api: ValleyPluginApi): () => void {
  initLocalization(api)
  initRuntime(api)
  const disposeStyles = injectStyles()

  // The host mounts this file view with a `relPath` prop (see TabView); cast
  // through the registry's propless `ComponentType` slot (same as Canvas).
  api.registerView('excalidraw.editor', ExcalidrawEditor as unknown as Parameters<typeof api.registerView>[1])
  const offCommands = registerExcalidrawCommands(api)
  const offEmbed = registerEmbedCommands(api)
  const offExport = registerExportCommands(api)
  const offInsert = registerInsertCommands(api)
  const offNavigate = registerNavigateCommands(api)
  const offConvert = registerConvertCommands(api)
  const offAgentCommands = registerAgentCommands(api)
  const offAgentTools = api.interop.services.provide(AGENT_TOOL_PROVIDER_V1, drawingAgentTools(api))
  const offSurfaces = registerDrawingSurfaces(api)
  const offDetails = registerDrawingDetails(api)
  const offSearchAction = api.interop.extensions.provide(SEARCH_RESULT_ACTION_V1, createDrawingSearchAction(api))
  const offSearch = startDrawingSearch(api)
  const offMetadata = api.interop.extensions.provide(PLUGIN_METADATA_V1, drawingMetadataProvider(api))
  const offActions = registerDrawingActions(api)
  const offFence = registerExcalidrawFence()

  return () => {
    offEmbed()
    offExport()
    offConvert()
    offAgentTools()
    offAgentCommands()
    offNavigate()
    offInsert()
    void flushViews(api).finally(() => forgetViewMemory(api))
    offCommands()
    offSurfaces()
    offDetails()
    offSearchAction()
    offSearch()
    offMetadata()
    offActions()
    offFence()
    disposeExcalidrawStyles()
    disposeStyles()
  }
}

const plugin: ValleyPluginModule = { register }
export default plugin
