/**
 * Where new content goes in a drawing: as close to the middle of the view as it can be without covering anything
 * already there, so inserts made one after another sit side by side instead of on top of each other.
 */
export interface Box { x: number; y: number; width: number; height: number }

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const inside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

/**
 * The top-left corner for content of `size` in the scene: the view centre when that spot is free, else the nearest
 * free spot beside something already placed, preferring spots that stay in `view`. Elements are kept `gap` apart.
 */
export function freePlace(size: { width: number; height: number }, view: Box, occupied: Box[], gap = 24): { x: number; y: number } {
  const start = { x: Math.round(view.x + view.width / 2 - size.width / 2), y: Math.round(view.y + view.height / 2 - size.height / 2) }
  // Only what is near the view can be in the way; far content never changes where the nearest free spot is.
  const reach = { x: view.x - view.width - size.width, y: view.y - view.height - size.height, width: view.width * 3 + size.width * 2, height: view.height * 3 + size.height * 2 }
  const near = occupied.filter((box) => overlaps(box, reach)).map((box) => ({ x: box.x - gap, y: box.y - gap, width: box.width + gap * 2, height: box.height + gap * 2 }))
  const free = (spot: { x: number; y: number }) => !near.some((box) => overlaps(box, { ...spot, ...size }))
  if (free(start)) return start
  const candidates: { x: number; y: number }[] = []
  for (const box of near) {
    const right = box.x + box.width, below = box.y + box.height, left = box.x - size.width, above = box.y - size.height
    candidates.push({ x: right, y: start.y }, { x: left, y: start.y }, { x: start.x, y: below }, { x: start.x, y: above },
      { x: right, y: box.y }, { x: left, y: box.y }, { x: box.x, y: below }, { x: box.x, y: above })
  }
  let best: { x: number; y: number } | null = null, bestScore = Infinity
  for (const spot of candidates) {
    const score = Math.hypot(spot.x - start.x, spot.y - start.y) + (inside({ ...spot, ...size }, view) ? 0 : 1e7)
    if (score < bestScore && free(spot)) { best = spot; bestScore = score }
  }
  // Right of everything nearby is always free.
  return best ? { x: Math.round(best.x), y: Math.round(best.y) } : { x: Math.round(Math.max(...near.map((box) => box.x + box.width))), y: start.y }
}

/** The scene boxes of the live elements of a drawing (bound text is inside its container and needs no box). */
export function occupiedBoxes(elements: readonly unknown[]): Box[] {
  const boxes: Box[] = []
  for (const raw of elements) {
    const element = raw as { isDeleted?: boolean; containerId?: string | null; x?: number; y?: number; width?: number; height?: number; points?: [number, number][] }
    if (element.isDeleted || element.containerId || !Number.isFinite(element.x) || !Number.isFinite(element.y)) continue
    let { x = 0, y = 0, width = 0, height = 0 } = element
    if (Array.isArray(element.points) && element.points.length) {
      const xs = element.points.map((point) => point[0]), ys = element.points.map((point) => point[1])
      x += Math.min(...xs); y += Math.min(...ys); width = Math.max(...xs) - Math.min(...xs); height = Math.max(...ys) - Math.min(...ys)
    }
    boxes.push({ x, y, width: Math.max(1, Math.abs(width)), height: Math.max(1, Math.abs(height)) })
  }
  return boxes
}
