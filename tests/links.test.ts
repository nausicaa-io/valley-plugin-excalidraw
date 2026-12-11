import { describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { initRuntime } from '../src/runtime'
import { createLinkedNote, elementsLinking, fragmentAnchor, parseRealmLink, realmLinkDestination } from '../src/links'

describe('realm links on drawing elements', () => {
  it('reads wikilinks with anchors and aliases, bare paths, and leaves external addresses alone', () => {
    expect(parseRealmLink('[[Readme]]')).toEqual({ target: 'Readme', fragment: null })
    expect(parseRealmLink(' [[Readme#Layout|see the layout]] ')).toEqual({ target: 'Readme', fragment: 'Layout' })
    expect(parseRealmLink('[[Board.excalidraw#^frame=Intro]]')).toEqual({ target: 'Board.excalidraw', fragment: '^frame=Intro' })
    expect(parseRealmLink('[[#^shape]]')).toEqual({ target: '', fragment: '^shape' })
    expect(parseRealmLink('![[Pond.png]]')).toEqual({ target: 'Pond.png', fragment: null })
    expect(parseRealmLink('Docs/Readme.md#Layout')).toEqual({ target: 'Docs/Readme.md', fragment: 'Layout' })
    for (const external of ['https://example.test/#x', 'mailto:someone@example.test', 'valley://open', '', '[[#]]']) expect(parseRealmLink(external)).toBeNull()
    expect(fragmentAnchor('^id')).toEqual({ type: 'markdown-heading', heading: '^id' })
    expect(fragmentAnchor(null)).toBeUndefined()
  })

  it('finds the elements linking a target through their link or the links in their text', () => {
    const elements = [
      { id: 'a', link: '[[Fern#Leaves|the fern]]' },
      { id: 'b', link: 'Survey/Fern.md' },
      { id: 'c', link: 'https://example.test/Fern' },
      { id: 'd', text: 'See\n[[Fern]]', originalText: 'See [[fern]] and [[Moss]]' },
      { id: 'e', link: '[[Fern]]', isDeleted: true },
      { id: 'f', link: null, text: 'Fern' }
    ]
    expect(elementsLinking(elements, '[[Fern]]')).toEqual(['a', 'd'])
    expect(elementsLinking(elements, '[[Survey/Fern.md]]')).toEqual(['b'])
    expect(elementsLinking(elements, 'Moss')).toEqual(['d'])
    expect(elementsLinking(elements, '')).toEqual([])
    expect(elementsLinking(elements, 'https://example.test/Fern')).toEqual([])
  })

  it('resolves a target, keeps a fragment for this drawing, and names what is missing', () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' } })
    vi.spyOn(mock.api.workspace, 'resolveWikilink').mockImplementation((target: string) => target === 'Readme' ? 'Docs/Readme.md' : null)
    expect(realmLinkDestination(mock.api, { target: 'Readme', fragment: '^b1' }, 'Board.excalidraw')).toEqual({ path: 'Docs/Readme.md', anchor: { type: 'markdown-heading', heading: '^b1' } })
    expect(realmLinkDestination(mock.api, { target: '', fragment: 'Intro' }, 'Sketches/Board.excalidraw')).toEqual({ path: 'Sketches/Board.excalidraw', anchor: { type: 'markdown-heading', heading: 'Intro' } })
    expect(realmLinkDestination(mock.api, { target: 'Nowhere', fragment: null }, 'Board.excalidraw')).toEqual({ missing: 'Nowhere' })
  })

  it('creates a missing note beside the drawing, or where the link says, without overwriting', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'excalidraw' }, files: { 'Sketches/Taken.md': '# kept' } })
    initRuntime(mock.api)
    expect(await createLinkedNote(mock.api, 'Pond ideas', 'Sketches/Board.excalidraw')).toBe('Sketches/Pond ideas.md')
    expect(await mock.api.realm.readFile('Sketches/Pond ideas.md')).toBe('')
    expect(await createLinkedNote(mock.api, 'Plans/Garden', 'Sketches/Board.excalidraw')).toBe('Plans/Garden.md')
    expect(await createLinkedNote(mock.api, 'Data.csv', 'Board.excalidraw')).toBe('Data.csv')
    expect(await createLinkedNote(mock.api, 'Taken', 'Sketches/Board.excalidraw')).toBe('Sketches/Taken.md')
    expect(await mock.api.realm.readFile('Sketches/Taken.md')).toBe('# kept')
    await expect(createLinkedNote(mock.api, 'What?', 'Board.excalidraw')).rejects.toThrow('not a valid note name')
  })
})
