import { afterEach, describe, expect, it } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { PLUGIN_METADATA_V1 } from '@valley/plugin-sdk'
import config from '../config.json'
import plugin from '../src/index'
import { drawingFacts } from '../src/metadata'
import { initLocalization } from '../src/localization'
import { initRuntime } from '../src/runtime'
import { registerDrawingSession, type DrawingSession } from '../src/session'
import en from '../locales/en.json'
import de from '../locales/de.json'
import es from '../locales/es.json'
import fr from '../locales/fr.json'
import zhCN from '../locales/zh-CN.json'

const KEYS = ['excalidraw.meta.formats', 'excalidraw.meta.newDrawings', 'excalidraw.meta.open', 'excalidraw.meta.indexed', 'excalidraw.meta.nextToActive', 'excalidraw.meta.template']
let stop: (() => void) | undefined
afterEach(() => { stop?.(); stop = undefined })

describe('Settings → Metadata', () => {
  it('lists the formats, where new drawings go, the open drawings and the drawings in search', () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    initRuntime(mock.api); initLocalization(mock.api)
    expect(drawingFacts(mock.api, 0, null).map(({ id, value }) => [id, value])).toEqual([
      ['excalidraw.formats', '.excalidraw.md · .excalidraw · .excalidraw.json · .excalidraw.svg'],
      ['excalidraw.newDrawings', '.excalidraw.md · next to the active file'],
      ['excalidraw.open', '0']])
    const settings = { settings: { get: () => ({ newDrawingFormat: '.excalidraw', drawingFolder: 'Boards/', drawingTemplate: 'Boards/Template.excalidraw' }) } } as never
    const facts = drawingFacts(settings, 2, 14)
    expect(facts.find((fact) => fact.id === 'excalidraw.newDrawings')!.value).toBe('.excalidraw · Boards · template Boards/Template.excalidraw')
    expect(facts.find((fact) => fact.id === 'excalidraw.open')!.value).toBe('2')
    expect(facts.find((fact) => fact.id === 'excalidraw.indexed')).toMatchObject({ labelKey: 'excalidraw.meta.indexed', value: '14' })
  })

  it('is registered as a declared metadata.plugin extension that counts the open drawings live', async () => {
    expect(config.provides.map((contract) => contract.id)).toContain(PLUGIN_METADATA_V1.id)
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    stop = plugin.register(mock.api) as () => void
    const [provider] = mock.api.interop.extensions.providers(PLUGIN_METADATA_V1)
    expect(provider.extension).toMatchObject({ id: 'excalidraw.metadata', labelKey: 'manifest.name' })
    const open = (): string => provider.extension.facts().find((fact) => fact.id === 'excalidraw.open')!.value
    expect(open()).toBe('0')
    const off = registerDrawingSession('Board.excalidraw', {} as DrawingSession)
    expect(open()).toBe('1')
    off()
    expect(open()).toBe('0')
  })

  it('has every label in all five languages', () => {
    for (const catalog of [en, de, es, fr, zhCN] as Record<string, string>[]) for (const key of KEYS) expect(catalog[key], key).toBeTruthy()
    expect((de as Record<string, string>)['excalidraw.meta.indexed']).toBe('Zeichnungen in der Suche')
    for (const catalog of [en, de, es, fr, zhCN] as Record<string, string>[]) expect(catalog['excalidraw.meta.template']).toContain('{{name}}')
  })
})
