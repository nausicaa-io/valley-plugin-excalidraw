/**
 * A drawing embedded in a note (`![[Sketch.excalidraw]]`): a static, read-only SVG instead of a second live editor.
 * The part after `#` picks what to show (`#^frame=…`, `#^area=…`, see sceneView.ts) and the `|` options size and place
 * it: a number (`|400`) or `WxH` caps the image width, `left`, `center` and `right` align it. Click opens the drawing.
 */
import type { FC } from 'react'
import { React, api } from './runtime'
import { DrawingPreview, drawingPreviews } from './fence'
import { uiText } from './localization'

export interface EmbedLayout { align: 'left' | 'center' | 'right'; maxWidth?: number }

/** The layout `|…` options ask for. Unknown options are ignored. */
export function embedLayout(options: readonly string[] | undefined): EmbedLayout {
  let align: EmbedLayout['align'] = 'center'
  let maxWidth: number | undefined
  for (const raw of options ?? []) {
    const option = raw.trim().toLowerCase()
    const size = /^(\d+)(?:x\d+)?$/.exec(option)
    if (size && maxWidth === undefined) maxWidth = Math.min(4096, Math.max(16, Number(size[1])))
    else if (/^(left|right|center)(?:-wrap)?$/.test(option)) align = option.replace(/-wrap$/, '') as EmbedLayout['align']
  }
  return { align, maxWidth }
}

export const DrawingEmbed: FC<{ relPath: string; viewName?: string; embedOptions?: readonly string[] }> = ({ relPath, viewName, embedOptions }) => {
  const previews = drawingPreviews()
  const layout = React.useMemo(() => embedLayout(embedOptions), [embedOptions?.join('|')])
  if (!previews) return <div className="excalidraw-embed"><div className="excalidraw-fence-hint">{uiText('excalidraw.error.preview')}</div></div>
  return <DrawingPreview target={relPath} reference={relPath} view={viewName ?? ''} previews={previews} sessionApi={api} className="excalidraw-embed" align={layout.align} maxWidth={layout.maxWidth} />
}
