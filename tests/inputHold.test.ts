import { afterEach, describe, expect, it } from 'vitest'
import { holdInput } from '../src/inputHold'

const person = () => true
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('holding input during a fenced write', () => {
  afterEach(() => { document.body.innerHTML = '' })

  function editor() {
    const host = document.createElement('div'), canvas = document.createElement('div')
    canvas.tabIndex = 0
    host.appendChild(canvas)
    document.body.appendChild(host)
    const seen: string[] = []
    document.addEventListener('keydown', (event) => seen.push(`${event.key}${event.shiftKey ? '+shift' : ''}`))
    return { host, canvas, seen }
  }

  it('freezes the editor, keeps the keys pressed meanwhile and plays them again in order after it ends', async () => {
    const { host, canvas, seen } = editor()
    canvas.focus()
    const release = holdInput(host, person)
    expect(host.inert).toBe(true)
    canvas.blur()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'X', shiftKey: true, bubbles: true, cancelable: true }))
    expect(seen).toEqual([])
    release()
    expect(host.inert).toBeFalsy()
    await nextTask()
    expect(document.activeElement).toBe(canvas)
    expect(seen).toEqual(['b', 'X+shift'])
  })

  it('leaves focus where the person put it during the write', async () => {
    const { host, canvas } = editor()
    const elsewhere = document.createElement('input')
    document.body.appendChild(elsewhere)
    canvas.focus()
    const release = holdInput(host, person)
    elsewhere.focus()
    release()
    await nextTask()
    expect(document.activeElement).toBe(elsewhere)
  })

  it('lets the outer hold of two nested ones end the freeze and play the keys', async () => {
    const { host, canvas, seen } = editor()
    canvas.focus()
    const outer = holdInput(host, person)
    const inner = holdInput(host, person)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }))
    inner()
    await nextTask()
    expect(host.inert).toBe(true)
    expect(seen).toEqual([])
    outer()
    await nextTask()
    expect(host.inert).toBeFalsy()
    expect(seen).toEqual(['n'])
  })

  it('lets keys from code through untouched', () => {
    const { host, seen } = editor()
    const release = holdInput(host)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(seen).toEqual(['Enter'])
    release()
  })
})
