export interface OutlineItem { id: string; label: string }
export interface OutlineFrame extends OutlineItem { named: boolean; items: OutlineItem[] }
export interface OutlineLink extends OutlineItem { link: string }
export interface OutlineImage extends OutlineItem { mimeType: string; realmFile: string | null }
export interface DrawingOutline { frames: OutlineFrame[]; loose: OutlineItem[]; links: OutlineLink[]; images: OutlineImage[] }

type Element = { id?: unknown; type?: unknown; isDeleted?: unknown; frameId?: unknown; containerId?: unknown; name?: unknown; text?: unknown; originalText?: unknown; link?: unknown; fileId?: unknown; customData?: unknown }
const LABEL_LIMIT = 80

/** The first line with text, shortened: how one text element reads in a list. */
export function outlineLabel(value: string): string {
  const line = value.split('\n').map((part) => part.trim()).find(Boolean) ?? ''
  return line.length > LABEL_LIMIT ? `${line.slice(0, LABEL_LIMIT - 1)}…` : line
}

/**
 * What a drawing holds, in reading order: frames in their scene order with the text inside each (a label inside a
 * shape belongs to the shape's frame), then the text outside every frame; elements carrying links; images.
 */
export function drawingOutline(elements: readonly unknown[], files: Record<string, unknown> = {}): DrawingOutline {
  const live = elements.filter((raw): raw is Element & { id: string } => !!raw && typeof raw === 'object' && typeof (raw as Element).id === 'string' && !(raw as Element).isDeleted)
  const byId = new Map(live.map((element) => [element.id, element]))
  const frames: OutlineFrame[] = [], loose: OutlineItem[] = [], links: OutlineLink[] = [], images: OutlineImage[] = []
  const frameIndex = new Map<string, OutlineFrame>()
  for (const element of live) {
    if (element.type !== 'frame' && element.type !== 'magicframe') continue
    const name = typeof element.name === 'string' ? element.name.trim() : ''
    const frame: OutlineFrame = { id: element.id, label: name, named: !!name, items: [] }
    frames.push(frame); frameIndex.set(element.id, frame)
  }
  const frameOf = (element: Element): OutlineFrame | undefined => {
    const own = typeof element.frameId === 'string' ? frameIndex.get(element.frameId) : undefined
    if (own) return own
    const container = typeof element.containerId === 'string' ? byId.get(element.containerId) : undefined
    return container && typeof container.frameId === 'string' ? frameIndex.get(container.frameId) : undefined
  }
  for (const element of live) {
    if (typeof element.link === 'string' && element.link.trim()) {
      const text = typeof element.originalText === 'string' ? outlineLabel(element.originalText) : ''
      links.push({ id: element.id, label: text || element.link.trim(), link: element.link.trim() })
    }
    if (element.type === 'image') {
      const file = typeof element.fileId === 'string' ? files[element.fileId] as { mimeType?: unknown } | undefined : undefined
      const realmFile = (element.customData as { realmFile?: unknown } | undefined)?.realmFile
      const path = typeof realmFile === 'string' && realmFile ? realmFile : null
      images.push({ id: element.id, label: path ? path.slice(path.lastIndexOf('/') + 1) : '', mimeType: typeof file?.mimeType === 'string' ? file.mimeType : '', realmFile: path })
    }
    if (element.type !== 'text') continue
    const label = outlineLabel(typeof element.originalText === 'string' ? element.originalText : typeof element.text === 'string' ? element.text : '')
    if (!label) continue
    const frame = frameOf(element)
    if (frame) frame.items.push({ id: element.id, label }); else loose.push({ id: element.id, label })
  }
  return { frames, loose, links, images }
}
