import { describe, expect, it } from 'vitest'
import { DEFAULT_TEXT_DISPLAY, displayLine, displayScene, installTextDisplay, textDisplaySettings, type TextDisplay } from '../src/textDisplay'
import { textLinkAt } from '../src/drawingTools'

const settings = (values: Record<string, unknown>) => ({ settings: { get: () => values } }) as unknown as Parameters<typeof textDisplaySettings>[0]
const shown = (line: string, display: Partial<TextDisplay>) => displayLine(line, { ...DEFAULT_TEXT_DISPLAY, ...display }).text

describe('text display settings', () => {
  it('defaults to the text as written and reads every setting', () => {
    expect(textDisplaySettings(undefined)).toEqual(DEFAULT_TEXT_DISPLAY)
    expect(textDisplaySettings(settings({}))).toEqual({ brackets: true, linkPrefix: '', urlPrefix: '', iconOpacity: 1, parseTodo: false, todo: '☐', done: '☑' })
    expect(textDisplaySettings(settings({ linkBrackets: false, linkPrefix: '📍', urlPrefix: '🌐', linkIconOpacity: 40, parseTodo: true, todoIcon: ' ○ ', doneIcon: '●' })))
      .toEqual({ brackets: false, linkPrefix: '📍', urlPrefix: '🌐', iconOpacity: 0.4, parseTodo: true, todo: '○', done: '●' })
    expect(textDisplaySettings(settings({ linkIconOpacity: 250, todoIcon: '  ', doneIcon: 3 }))).toMatchObject({ iconOpacity: 1, todo: '☐', done: '☑' })
    expect(textDisplaySettings(settings({ linkIconOpacity: -5 })).iconOpacity).toBe(0)
    expect(textDisplaySettings({ settings: { get: () => { throw new Error('gone') } } } as never)).toEqual(DEFAULT_TEXT_DISPLAY)
  })
})

describe('displayLine', () => {
  it('leaves lines alone by default', () => {
    const line = '- [ ] See [[Note]] and https://example.com'
    expect(displayLine(line, DEFAULT_TEXT_DISPLAY)).toEqual({ text: line, source: [...Array(line.length + 1).keys()] })
  })

  it('drops link brackets, keeps aliases and embeds as their names', () => {
    expect(shown('See [[Folder/Note|Alias]] and [[Plain]].', { brackets: false })).toBe('See Alias and Plain.')
    expect(shown('[[Note#Part|]] ![[pic.png]]', { brackets: false })).toBe('Note#Part pic.png')
    expect(shown('Read [the guide](docs/Guide.md) or [site](https://example.com)', { brackets: false })).toBe('Read the guide or site')
    expect(shown('[](https://example.com)', { brackets: false })).toBe('[](https://example.com)')
  })

  it('puts the link prefix before realm links and the web prefix before web addresses', () => {
    expect(shown('[[A]] then https://example.com/x, done', { linkPrefix: '📍', urlPrefix: '🌐' })).toBe('📍[[A]] then 🌐https://example.com/x, done')
    expect(shown('[home](https://example.com) [n](Notes/N.md)', { linkPrefix: '📍', urlPrefix: '🌐', brackets: false })).toBe('🌐home 📍n')
  })

  it('shows tasks with the chosen icons only at the start of a line', () => {
    expect(shown('- [ ] Buy milk', { parseTodo: true })).toBe('☐ Buy milk')
    expect(shown('  * [x] Done [[Log]]', { parseTodo: true, brackets: false })).toBe('  ☑ Done Log')
    expect(shown('+ [X] Big x', { parseTodo: true, todo: '○', done: '●' })).toBe('● Big x')
    expect(shown('not - [ ] a task', { parseTodo: true })).toBe('not - [ ] a task')
    expect(shown('- [ ] Buy milk', { parseTodo: false, linkPrefix: '>' })).toBe('- [ ] Buy milk')
  })

  it('maps every shown character back to the written one', () => {
    const line = 'See [[Note|Alias]] here'
    const { text, source } = displayLine(line, { ...DEFAULT_TEXT_DISPLAY, brackets: false, linkPrefix: '>' })
    expect(text).toBe('See >Alias here')
    expect(source).toHaveLength(text.length + 1)
    expect(line[source[text.indexOf('A')]]).toBe('A')
    expect(source[text.indexOf('>')]).toBe(line.indexOf('[['))
    expect(line.slice(source[text.indexOf('here')])).toBe('here')
    expect(source[text.length]).toBe(line.length)
  })
})

describe('text links under shown text', () => {
  it('finds the link under the pointer in the text as shown', () => {
    const element = { id: 't', type: 'text', x: 0, y: 0, width: 13, height: 20, text: '[[A]] [[Bee]]', originalText: '[[A]] [[Bee]]', textAlign: 'left' }
    const hidden = { ...DEFAULT_TEXT_DISPLAY, brackets: false }
    // Shown as "A Bee": column 3 is in "Bee"; as written, column 3 is still inside [[A]].
    expect(textLinkAt(element, 3.5 * (13 / 13), 5, (value) => value.length, hidden)).toBe('[[Bee]]')
    expect(textLinkAt(element, 3.5, 5, (value) => value.length)).toBe('[[A]]')
    expect(textLinkAt(element, 0.5, 5, (value) => value.length, hidden)).toBe('[[A]]')
  })
})

describe('installTextDisplay', () => {
  const fakeWindow = () => {
    const calls: { text?: string; alpha?: number }[] = []
    class Context {
      globalAlpha = 1
      constructor(public canvas: { hasAttribute(name: string): boolean }) {}
      fillText(text: string) { calls.push({ text }) }
      drawImage() { calls.push({ alpha: this.globalAlpha }) }
    }
    const originals = { fillText: Context.prototype.fillText, drawImage: Context.prototype.drawImage }
    return { win: { CanvasRenderingContext2D: Context } as unknown as Window, Context, calls, originals }
  }
  const textCanvas = { hasAttribute: (name: string) => name === 'dir' }
  const otherCanvas = { hasAttribute: () => false }

  it('paints only the drawing text differently and dims only the link icon', () => {
    const { win, Context, calls } = fakeWindow()
    let display: TextDisplay = { ...DEFAULT_TEXT_DISPLAY, brackets: false, parseTodo: true, iconOpacity: 0.25 }
    const off = installTextDisplay(win, () => display)
    const text = new Context(textCanvas) as unknown as CanvasRenderingContext2D
    text.fillText('- [ ] [[Note]]', 0, 0)
    new Context(otherCanvas).fillText('- [ ] [[Note]]')
    const icon = Object.assign({ tagName: 'CANVAS' }, { zoom: 1 })
    text.drawImage(icon as never, 0, 0)
    expect(text.globalAlpha).toBe(1)
    text.drawImage({ tagName: 'CANVAS' } as never, 0, 0)
    text.drawImage({ tagName: 'IMG', zoom: 1 } as never, 0, 0)
    display = { ...display, brackets: true }
    text.fillText('[[Note]]', 0, 0)
    expect(calls).toEqual([{ text: '☐ Note' }, { text: '- [ ] [[Note]]' }, { alpha: 0.25 }, { alpha: 1 }, { alpha: 1 }, { text: '[[Note]]' }])
    off()
  })

  it('is shared by the editors of one frame and restores the canvas when the last one leaves', () => {
    const { win, Context, originals } = fakeWindow()
    const first = installTextDisplay(win, () => DEFAULT_TEXT_DISPLAY)
    const patched = Context.prototype.fillText
    expect(patched).not.toBe(originals.fillText)
    const second = installTextDisplay(win, () => ({ ...DEFAULT_TEXT_DISPLAY, linkPrefix: '>' }))
    expect(Context.prototype.fillText).toBe(patched)
    first(); first()
    expect(Context.prototype.fillText).toBe(patched)
    second()
    expect(Context.prototype.fillText).toBe(originals.fillText)
    expect(Context.prototype.drawImage).toBe(originals.drawImage)
    expect((win as { __valleyTextDisplay?: unknown }).__valleyTextDisplay).toBeUndefined()
    expect(installTextDisplay({} as Window, () => DEFAULT_TEXT_DISPLAY)).toBeTypeOf('function')
  })
})

describe('displayScene', () => {
  it('shows every text line of a static picture in its display form and leaves the written scene alone', () => {
    const text = { id: 't', type: 'text', text: '- [ ] Buy milk\n- [x] Call [[Note|Dates]]', originalText: '- [ ] Buy milk\n- [x] Call [[Note|Dates]]' }
    const scene = { elements: [text, { id: 'r', type: 'rectangle', link: '[[Note]]' }, { id: 'gone', type: 'text', text: '[[Old]]', isDeleted: true }], appState: {} }
    const display = { ...DEFAULT_TEXT_DISPLAY, brackets: false, linkPrefix: '📍', parseTodo: true }
    const shown = displayScene(scene, display)
    expect(shown.elements[0]).toEqual({ ...text, text: '☐ Buy milk\n☑ Call 📍Dates' })
    expect(shown.elements[1]).toBe(scene.elements[1])
    expect(shown.elements[2]).toBe(scene.elements[2])
    expect(text.text).toBe('- [ ] Buy milk\n- [x] Call [[Note|Dates]]')
    expect(displayScene(scene, DEFAULT_TEXT_DISPLAY)).toBe(scene)
    expect(displayScene(scene, { ...DEFAULT_TEXT_DISPLAY, iconOpacity: 0.2 })).toBe(scene)
    expect(displayScene({ elements: [{ type: 'text', text: 'plain words' }] }, display).elements[0]).toEqual({ type: 'text', text: 'plain words' })
  })
})
