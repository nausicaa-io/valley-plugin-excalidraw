export interface DrawingStats {
  elements: number
  frames: number
  images: number
  links: number
  texts: number
  words: number
  characters: number
}

/** Runs of non-space text and the text's length: the counts a note's footer shows, so a drawing reads the same way. */
export function drawingStats(elements: readonly unknown[]): DrawingStats {
  const stats: DrawingStats = { elements: 0, frames: 0, images: 0, links: 0, texts: 0, words: 0, characters: 0 }
  const run = /\S+/g
  for (const raw of elements) {
    const element = raw as { type?: unknown; isDeleted?: unknown; link?: unknown; text?: unknown; originalText?: unknown }
    if (!element || typeof element !== 'object' || element.isDeleted) continue
    stats.elements++
    if (element.type === 'frame' || element.type === 'magicframe') stats.frames++
    if (element.type === 'image') stats.images++
    if (typeof element.link === 'string' && element.link.trim()) stats.links++
    if (element.type !== 'text') continue
    stats.texts++
    const text = typeof element.originalText === 'string' ? element.originalText : typeof element.text === 'string' ? element.text : ''
    stats.characters += text.length
    run.lastIndex = 0
    while (run.exec(text)) stats.words++
  }
  return stats
}
