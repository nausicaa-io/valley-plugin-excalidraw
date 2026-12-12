/**
 * Freeze the editor for a fenced write without losing the person's place. Making the editor inert blurs whatever had
 * focus (Chromium drops focus from an inert subtree), so the element focused before comes back afterwards, and the keys
 * pressed meanwhile, which an inert or read-only editor would swallow, are played again in order once it ends.
 * Returns the release; a hold inside another one leaves both to the outer release.
 */
export function holdInput(host: HTMLElement, byPerson: (event: Event) => boolean = (event) => event.isTrusted): () => void {
  const doc = host.ownerDocument, view = doc.defaultView!
  const before = host.inert
  const focused = doc.activeElement instanceof view.HTMLElement && host.contains(doc.activeElement) ? doc.activeElement : null
  const keys: KeyboardEvent[] = []
  const hold = (event: KeyboardEvent) => {
    if (!byPerson(event)) return
    keys.push(event)
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  if (!before) { view.addEventListener('keydown', hold, true); view.addEventListener('keyup', hold, true) }
  host.inert = true
  let released = false
  return () => {
    if (released) return
    released = true
    host.inert = before
    if (before) return
    // Let the editor take back its own state (read-only off, React committed) before the keys arrive.
    view.setTimeout(() => {
      view.removeEventListener('keydown', hold, true)
      view.removeEventListener('keyup', hold, true)
      if (host.inert) return
      const active = doc.activeElement
      if (focused?.isConnected && (!active || active === doc.body)) focused.focus({ preventScroll: true })
      for (const event of keys) {
        const target = doc.activeElement ?? doc.body
        target.dispatchEvent(new view.KeyboardEvent(event.type, {
          key: event.key, code: event.code, location: event.location, repeat: event.repeat,
          shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey,
          bubbles: true, cancelable: true, composed: true
        }))
      }
    }, 0)
  }
}
