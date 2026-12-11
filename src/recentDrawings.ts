/** Drawings saved in this session, newest last: what "embed the most recently edited drawing" picks before asking the index. */
const recent: string[] = []

export function noteDrawingEdited(path: string): void {
  const index = recent.indexOf(path)
  if (index >= 0) recent.splice(index, 1)
  recent.push(path)
  if (recent.length > 32) recent.shift()
}

export function recentlyEditedDrawings(): readonly string[] { return recent }

export function forgetRecentDrawings(): void { recent.length = 0 }
