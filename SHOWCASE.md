# Excalidraw

## Hand-drawn sketches that link to your notes

Sketch flows and diagrams by hand in your realm, as Markdown drawings that link to your notes, sit inside them and play as slides.

![A hand-drawn booking flow with shapes, labelled arrows, sticky notes, a red ring and a phone wireframe, with the Excalidraw tab of the right panel listing its outline and links](gallery/dark/flow.png)

## Draw on an open canvas

Shapes, arrows, freehand strokes, text and pictures go on an infinite canvas in the hand-drawn Excalidraw style. Three tools sit at the top right of the canvas: **Sticky note** (N), **Bucket fill** (B) and **Turn stroke into shape** (Shift+X), which turns a rough freehand stroke into a clean rectangle, ellipse, diamond or line.

Give a shape a `[[wikilink]]` and it opens that note. The **Excalidraw** tab of the right panel lists the drawing's **Outline**, its **Links** and the notes that link to it; clicking an outline row selects the element and zooms to it.

## Drawings inside your notes

![A workshop note in the editor with the booking flow drawing embedded between its paragraphs](gallery/dark/note.png)

Write `![[Booking flow.excalidraw.md]]` in a note and the drawing shows there as a picture that follows every change; a click opens it. Add `#^frame=2 The idea` to show one frame only, or `|520` to cap its width. **Excalidraw: New drawing embedded in the current note** starts a drawing and embeds it at the cursor in one step.

## Frames become slides

![The second frame of a three-frame pitch shown as a slide, with the slide controls at the bottom](gallery/dark/present.png)

**Present frames** (Shift+Alt+P) shows the drawing's frames one after another, each filling the view with everything else hidden. Arrow keys, Space and Page Up or Down move between slides, the bar at the bottom adds **Full screen**, and Escape puts the drawing back as it was.

## Formulas, code, PDF pages and notes

![A drawing with a LaTeX formula, a code block, a PDF page, a note rendered as a picture and a screen image placed on the canvas](gallery/dark/inserts.png)

Commands place a LaTeX formula, a highlighted code block, pages of a PDF, a rendered note or any picture from your realm on the canvas. Each one stays linked to its source: an edited note or PDF shows its new version the next time the drawing opens, and a formula or code block can be edited in place.

## How it fits

- **Plain files.** New drawings are Markdown drawings (`.excalidraw.md`) next to the open file, or in the **Drawing folder** you set. `.excalidraw`, `.excalidraw.json` and editable `.excalidraw.svg` files open in the same editor and save back in their own format.
- **Part of the link graph.** Text and links in a drawing are Markdown, so links from a drawing count as backlinks, show in the graph and are found by search, down to the frame they sit in.
- **The Assistant.** With the Assistant plugin, the Assistant can list, read, create and edit drawings, for example to turn an outline into a flowchart. Its changes undo like your own.
- **Offline.** Formulas, code, PDF pages and notes are drawn inside the plugin, which reads and writes only your realm and needs no network access or account.

## Settings

Settings → **Excalidraw**, in the sections **Files**, **Export**, **Appearance**, **Inserts** and **Links**.

| Setting | What it does | Default |
| --- | --- | --- |
| **New drawing format** | Format of new drawings: **Markdown drawing** (`.excalidraw.md`) or **Excalidraw file** (`.excalidraw`). | Markdown drawing |
| **Drawing folder** | Realm folder for new drawings; empty puts them next to the open file. | Empty |
| **Template** | A drawing, or a folder of drawings, that starts every new drawing. | Empty |
| **Compress drawing data** | Stores the scene of Markdown drawings compressed; off writes readable JSON. | On |
| **Auto-export** | Keeps an SVG, a PNG or both next to the drawing, written on every save. | Off |
| **Drawing theme** | Shows drawings in the app's theme, or always light or dark. | Follow the app |
| **Pens** | Named pens for **Excalidraw: Draw with a pen**, one per line. | Fine pen, Marker, Highlighter |
| **Frame each PDF page** | Puts each inserted PDF page in a frame named after the page, ready to present. | On |
| **Preview links on hover** | Shows the link preview card without holding Cmd/Ctrl. | Off |
| **Show tasks as boxes** | Shows `- [ ]` and `- [x]` lines in texts as ☐ and ☑. | Off |

## Commands and shortcuts

| Command | Shortcut | What it does |
| --- | --- | --- |
| **Excalidraw: New drawing in a new tab** | — | Creates a drawing with the **Files** settings and opens it. |
| **Excalidraw: Embed a drawing in the current note** | — | Picks a drawing and embeds it at the cursor. |
| **Excalidraw: Present frames** | Shift+Alt+P | Shows the frames as slides. |
| **Excalidraw: Toggle full screen** | Shift+Alt+F | Lets the drawing fill the screen. |
| **Excalidraw: Search in drawing…** | — | Finds a text, frame name or link in the open drawing. |
| **Excalidraw: Go to frame…** | — | Shows a frame whole. |
| **Excalidraw: Insert LaTeX formula** | — | Places a formula with a live preview. |
| **Excalidraw: Insert PDF pages as images** | — | Places the chosen pages of a PDF, linked to each page. |
| **Excalidraw: Annotate image in a new drawing** | — | Opens the selected picture in a new drawing to draw over it. |
| **Excalidraw: Export image…** | Cmd/Ctrl+Shift+E | Opens the export dialog; PNG and SVG files go next to the drawing. |
| **Excalidraw: Convert drawing format** | — | Converts between `.excalidraw` and `.excalidraw.md` and updates the links. |

## Excalidraw code block

````markdown
```excalidraw
file: [[Booking flow.excalidraw.md]]
height: 400
```
````

The block shows the drawing as a picture at the given height in pixels (360 when left out); `file:` takes the same `#^frame=` anchors as an embed.

## Troubleshooting

- **"This Markdown file holds no readable drawing data."** A `.excalidraw.md` file opens as a drawing only when it is empty or holds a `# Excalidraw Data` section; any other note is left unchanged. Rename it without `.excalidraw` to keep it as a note.
- **"This SVG has no valid embedded Excalidraw scene."** The SVG was exported without the drawing inside. Export it again with **Embed the drawing** on.
- **"Could not load this drawing."** An embedded drawing did not load after three tries. Open the drawing itself to see what is wrong with it, or check the path in the embed.
- **"The drawing changed on disk. Your draft is preserved."** Another program or a sync changed the file while you drew. Save a copy or resolve the external change, then continue.
- **"Full screen needs a click or key in the drawing"** Full screen started from the command palette is refused by the system. Press Shift+Alt+F in the drawing or use the full-screen button.

[repository]: https://github.com/nausicaa-io/valley-plugin-excalidraw
