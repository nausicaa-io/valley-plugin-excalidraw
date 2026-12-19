<p align="center">
  <img src="gallery/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">Excalidraw</h1>

<p align="center">
  Sketch flows and diagrams by hand in your realm, as Markdown drawings that link to your notes, sit inside them and play as slides.
</p>

<p align="center">
  <a href="https://github.com/nausicaa-io"><img src="https://img.shields.io/badge/Valley-plugin-4163e4" alt="Valley plugin"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fnausicaa-io%2Fvalley-plugin-excalidraw%2Fmain%2Fmanifest.json&query=%24.version&label=version&color=4163e4" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/nausicaa-io/valley-plugin-excalidraw?color=4163e4" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/nausicaa-io"><img src="https://github.com/nausicaa-io.png?size=56" width="28" height="28" alt="" align="center"></a>&nbsp;
  A plugin for <a href="https://github.com/valley-app">Valley</a> by <a href="https://github.com/nausicaa-io">nausicaa</a>
</p>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/flow.png">
  <img src="gallery/light/flow.png" alt="A hand-drawn booking flow with shapes, labelled arrows, sticky notes, a red ring and a phone wireframe, with the Excalidraw tab of the right panel listing its outline and links">
</picture>

## Draw on an open canvas

Shapes, arrows, freehand strokes, text and pictures go on an infinite canvas in the hand-drawn Excalidraw style. Three tools sit at the top right of the canvas: **Sticky note** (N), **Bucket fill** (B) and **Turn stroke into shape** (Shift+X), which turns a rough freehand stroke into a clean rectangle, ellipse, diamond or line.

Give a shape a `[[wikilink]]` and it opens that note. The **Excalidraw** tab of the right panel lists the drawing's **Outline**, its **Links** and the notes that link to it; clicking an outline row selects the element and zooms to it.

## Drawings inside your notes

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/note.png">
  <img src="gallery/light/note.png" alt="A workshop note in the editor with the booking flow drawing embedded between its paragraphs">
</picture>

Write `![[Booking flow.excalidraw.md]]` in a note and the drawing shows there as a picture that follows every change; a click opens it. Add `#^frame=2 The idea` to show one frame only, or `|520` to cap its width. **Excalidraw: New drawing embedded in the current note** starts a drawing and embeds it at the cursor in one step.

## Frames become slides

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/present.png">
  <img src="gallery/light/present.png" alt="The second frame of a three-frame pitch shown as a slide, with the slide controls at the bottom">
</picture>

**Present frames** (Shift+Alt+P) shows the drawing's frames one after another, each filling the view with everything else hidden. Arrow keys, Space and Page Up or Down move between slides, the bar at the bottom adds **Full screen**, and Escape puts the drawing back as it was.

## Formulas, code, PDF pages and notes

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/inserts.png">
  <img src="gallery/light/inserts.png" alt="A drawing with a LaTeX formula, a code block, a PDF page, a note rendered as a picture and a screen image placed on the canvas">
</picture>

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
| **Show tasks as boxes** | Shows `- [ ]` and `- [x]` lines in texts as open and done boxes. | Off |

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

---

## About this repository

Excalidraw whiteboard for Markdown drawings (.excalidraw.md), .excalidraw, .excalidraw.json and editable .excalidraw.svg files: freehand drawing, shapes, arrows and text on an infinite canvas. Embed drawings, or one frame, group or area of a drawing, in notes as images (`![[Sketch.excalidraw#^frame=Intro|400]]` or an excalidraw code block), and link elements to notes with [[wikilinks]].

This repository owns the plugin’s interface, behavior, dependencies, schemas, tests, translations, and compiled releases. It uses Valley manifest API 5 and the injected SDK 8 (vendored 8.18.0).

This is an external plugin and is not bundled with Valley. An installed copy lives in the realm's `.valley/plugins/packages/github/excalidraw/` (installed from GitHub) or `.valley/plugins/packages/local/excalidraw/` (installed from a local package). Core and external installations run with the same sandbox, permissions, and SDK/IPC contract. Ordinary realm documents and saved plugin data (`.valley/plugins/data/excalidraw/`) keep their existing locations.

## Installation

Excalidraw is installed from its GitHub repository. In Valley, open Settings → **Plugins** → **GitHub**, choose **Add plugin**, paste `https://github.com/nausicaa-io/valley-plugin-excalidraw` into **Repository** and choose **Check repository**. Pick a branch under **Branch** (normally `main`) and choose **Install**. The repository includes the compiled plugin, so installation needs neither Git nor npm. Updates and branch changes are applied only when you choose them on the plugin's detail page; **Remove installation** keeps your drawings, which are ordinary realm files.

## File formats

All four extensions open in the drawing editor and save back to their original format. SVG files must contain embedded Excalidraw scene data; each save updates both the visible SVG and the embedded drawing. Invalid drawings are reported without overwriting the file. Each drawing keeps the style you picked last in it (stroke and background colour, fill, stroke width and style, sloppiness, opacity, font, font size, text alignment, arrowheads, arrow type and corners) and reopens with it; an SVG drawing keeps what its embedded scene holds. Edits save on their own a moment after you stop; a save waits while you are typing into text or still drawing, dragging or resizing, so it never ends a text edit, and keys pressed during a save (a tool key, Escape) take effect as soon as it is done, with the keyboard focus where it was. Closing a drawing's tab while an edit is still unsaved (or still loading) asks *Save*, *Don’t save* or *Cancel* on hosts with SDK 8.19; *Don’t save* drops the edit and its recovery copy. Drawing commands, Properties, bookmarks, and `excalidraw` code-block previews support every format. Every saved drawing names `https://github.com/nausicaa-io/valley-plugin-excalidraw` as its `source`, so a save changes only what you changed.

### Markdown drawings (`.excalidraw.md`)

A Markdown drawing is a note that carries a drawing, in the common Markdown drawing file layout, so files move between tools without conversion:

- frontmatter with `excalidraw-plugin: parsed` (added if missing, every other property kept);
- your own notes above `# Excalidraw Data`, kept verbatim on every save;
- `## Text Elements`: each text element's text, and the link of each linked shape, followed by ` ^elementId`;
- `## Embedded Files`: `fileId: [[path]]` for images stored as realm files rather than inside the scene;
- the scene itself in a hidden `%%` block under `## Drawing`, as `compressed-json` (LZ-string Base64 in lines of 256 characters) or readable `json`.

Because text and links are ordinary Markdown, `[[links]]` written in a drawing show up as backlinks, in the graph and in search. Edits made to the Text Elements section in a Markdown editor win over the scene data the next time the drawing opens (an `## Element Links` section with `id: link` lines is read too). Images listed under Embedded Files are loaded from the realm through the plugin's backend (`realm.readDataUrl`; realm-relative image paths only, at most 32 MB); a missing image keeps its place as a placeholder and its reference. Pasted images stay inside the scene data. An empty file, or one with only frontmatter, opens as an empty drawing; any other note without drawing data is refused rather than overwritten.

**Properties.** The Excalidraw tab of the right panel lists a Markdown drawing's frontmatter at the top, like a note's properties. Click a name or a value to change it, *Add property* for a new one (name, Tab, value, Enter), the × of a row to remove it; Escape cancels the field. Lists show as `[a, b]`, and a value of several lines is written as a `|` block. `excalidraw-plugin` is shown but stays as it is. The name column widens to fit the longest name, up to 45 % of the panel; a longer name shows whole in its tooltip. An empty, invalid (with `:` or `#`, or starting with a YAML sign) or already used name is refused with a note under the list. While the drawing is open, a change is saved together with the drawing as it is on the canvas, unsaved strokes included, so the two never overwrite each other; in a read-only drawing properties can't be changed.

### Opening drawings

A drawing opens where it was last looked at (scroll and zoom). The plugin keeps that in its own data folder (`views.json`, the 500 most recent drawings), so panning and zooming never change the drawing file. A drawing opened for the first time is fitted to its content: a small one centred at 100 %, a large one zoomed out down to 10 %. The fit uses only the part of the canvas the toolbar, the style panel, an open sidebar and the zoom controls leave clear, so nothing is hidden behind them. In the narrow layout the fit also keeps clear of the tool rail on the right (reading mode, lock, hand, undo and redo). A kept view that would show less than half of the drawing in the pane it opens in (a view from a wider pane, or one scrolled away from everything) gives way to the drawing's content, at the kept zoom when the drawing fits at it; the same check runs when a pane is widened, for example when a split closes. Back and Forward in the path bar step through the files the tab showed, not through each pan or zoom, and a drawing you come back to shows the part you left it at.

Large drawings stay quick: a drawing of 5,000 elements opens in under a second and one of 18,000 elements (a 10 MB Markdown drawing) in about two. Workspace, bookmark and selection snapshots read only the view and never copy or parse the scene, so panning, zooming and selecting cost the same in a large drawing as in a small one.

A drawing with some unreadable elements (an unknown shape type, a missing id, a coordinate that is not a number) opens with all the others, and a notice says how many were left out. The file stays as it is until you edit the drawing; the next save then writes it without them. A file that is not a drawing at all (broken or truncated JSON) does not open an editor: the tab says why and on which line the JSON breaks, shows the file's text on request with that line marked, opens it in the default app, or reads it again once fixed. It never offers to save a drawing that never loaded.

### Drawing tools

Three tools sit on top of the stock toolbar, as buttons at the top right of the canvas and as keys (never while typing, in a dialog, with a modifier, or in view mode):

| Key | Tool |
| --- | --- |
| N | Sticky note: a yellow note under the pointer (or in the middle of the view), selected and ready to type into. |
| B | Bucket fill: click a shape or a closed stroke to fill it with the current background colour (with a transparent background, the light partner of the stroke colour), or text, arrows and open lines to give them the stroke colour; clicking a note's text fills the note. Esc, B or another tool stops it. |
| Shift+X | Turn the selected freehand strokes into the shape each resembles: a closed stroke into a rectangle, ellipse or diamond, an open one into a straight line or a line through its corners. Colour, width and roughness are kept, and a stroke too small or too irregular to read is left alone with a message. |

Each tool change is one undo step and saves like any other edit.

### Creating and embedding drawings

| Command | Does |
| --- | --- |
| `excalidraw:create` | new drawing in the current tab (Plugins menu → New Drawing) |
| `excalidraw:create-new-tab` | new drawing in a new tab |
| `excalidraw:create-right` | new drawing in a split to the right |
| `excalidraw:create-embed` | new drawing next to the active note (or in the drawing folder), embedded at the caret and opened to the right; undo removes the drawing |
| `excalidraw:embed` | embed an existing drawing at the caret: a picker lists the realm's drawings newest first and filters as you type (`--path` skips it) |
| `excalidraw:embed-last` | embed the drawing saved last in this session, else the one changed last in the realm |
| `excalidraw:copy-embed-link` | copy `![[…]]` for the active drawing (or `--path`) |

The embed commands write into the Markdown note of the focused pane in Edit mode, and refuse a read-only note without changing anything. Every embed command, Copy embed link and a realm file inserted into a drawing write links in one form: the file name with its whole extension (`![[Plan.excalidraw.md]]`, `![[Map.excalidraw]]`), or the realm path when another file answers to that name. An embed gets lines of its own: a line break goes before it unless the caret starts a line and after it unless text follows, so successive embeds never run together (needs a host with SDK 8.19; an older host inserts at the caret as is). Run from the palette, a hotkey or the drawing itself, the embed is your edit and saves like typing; run by automation (the CLI, an agent), the note waits for an explicit save, as every automated edit in Valley does.

New Tab has a "New drawing" entry (Cmd/Ctrl-click opens it in a new tab), and the Files context menu has "New drawing" for a folder (or the folder of a file).

### Embedding drawings in notes

`![[Sketch.excalidraw]]` (any of the four formats) shows the drawing as a static image inside the note: no second editor, no autosave, and it follows the drawing as it changes. A click, or Enter on the focused image, opens the drawing (Cmd/Ctrl-click in a new tab). The ```` ```excalidraw ```` code block renders the same image (`file: [[Sketch]]`, `height: 400`).

Images render when they scroll into view, at most two at a time. One that cannot load within 20 seconds (or whose note was closed while it loaded) gives its place to the next and is tried twice more before it shows *Could not load this drawing.*, so one stuck drawing never holds up the others.

Options after `|` size and place the image: a number (`|400`) or `WxH` (`|600x300`) caps the width, the height comes from the note's embed size; `left`, `center` (default) and `right` align it (`left-wrap` and `right-wrap` are read as `left` and `right`).

The part after `#` shows only part of a drawing, in embeds, the code block's `file:` and links:

| Anchor | Shows |
| --- | --- |
| `#^elementId` | the element with its label |
| `#^group=elementId` | the element's outermost group |
| `#^area=elementId` | everything overlapping the element's box |
| `#^frame=frameId` or `#^frame=Frame name` | the frame and its contents |
| `#^clippedframe=…` | the frame, its contents clipped to it |
| `#Heading` | a text element that starts with `# Heading` |

Each may end in `,padding=N` (pixels around the part, default 10). An anchor that names nothing shows the whole drawing.

### Links

An element's link opens in Valley when it points into the realm: `[[Note]]`, `[[Note#Heading]]` and `[[Note#^block]]` open the note at that heading or block, `[[Note|text]]` shows its own text, `[[#^elementId]]` stays in this drawing, and a bare realm path works too. Cmd/Ctrl-click opens it in a new tab; web and mail addresses open outside. A link to a note that does not exist yet creates it (empty, next to the drawing unless the link names a folder) and opens it, as an unresolved link in a note does.

Links written inside text work too: `[[Note]]` (with headings, blocks and aliases as above), `[label](Folder/Note.md)` and plain `https://…` addresses. In the editor Cmd/Ctrl-click one to open it (add Shift for a new tab); in view mode a plain click opens it (Cmd/Ctrl for a new tab). Holding Cmd/Ctrl over linked text shows a pointer and the link as a tooltip. In a text with several links the one under the pointer opens.

A link or a search hit into a drawing (`[[Sketch.excalidraw#^frame=Intro]]`, `#^elementId`, `#Heading`, any anchor from the table above) opens the drawing with that part selected and zoomed to fill the clear part of the canvas (up to 200 %, never behind the toolbar or the style panel); an anchor that names nothing leaves the drawing where it was and reports the link as not found. `[[Sketch.excalidraw]]` also finds the Markdown drawing `Sketch.excalidraw.md`. This needs Valley with plugin SDK 8.19; an older Valley opens the drawing without moving to the part.

Drawings are part of the realm's link graph. Element links and the `[[links]]` in text of a JSON drawing (`.excalidraw`) are read by Valley's link index, as a Markdown drawing's are: the drawing's Links tab in Properties lists them (unresolved ones apart), each target shows the drawing among its backlinks, and the graph draws the edges. A drawing's own Backlinks tab lists every note and drawing that links or embeds it, including links that name it by a path end such as `![[readfiles/Shapes.excalidraw]]`. Opening a backlink that comes from a drawing selects and shows the elements holding that link. This needs Valley with plugin SDK 8.19.

**Link previews.** Hold Cmd/Ctrl and rest the pointer on a linked element, or on a link inside a text, to see a card beside it:
- A note shows as rendered text: only the section of the heading the link names (`[[Note#Heading]]`), or the paragraph of its block (`[[Note#^block]]`). A drawing, picture, PDF or other realm file is shown by Valley's own preview. Click its title to open it; Cmd/Ctrl-click opens it in a new tab.
- Below the preview, **Linked from** lists the other notes and drawings that link to the same file (second-order links), each one click away.
- A link to a note that does not exist yet says so, and a web address shows the address.

The card stays while the pointer is on it. It closes when the pointer leaves it, on a click anywhere else, when the drawing loses focus, or with Escape. Two settings, in **Settings → Excalidraw → Links**, change this:
- **Preview links on hover** shows the card without holding Cmd/Ctrl.
- **Second-order links** (on by default) hides the backlinks list when switched off.

**How texts show links and tasks.** In **Settings → Excalidraw → Links** you choose how texts show what they hold, on the canvas and in every picture of the drawing. The text itself never changes: the file keeps the Markdown, and editing a text shows it exactly as written.
- **Show link brackets** (on): off shows `[[Folder/Note|Alias]]` as `Alias` and `[[Note]]` as `Note`, and a Markdown link `[label](target)` as `label`.
- **Link prefix** and **Web link prefix** (empty): shown before every note or drawing link and before every web address, for example `→`.
- **Show tasks as boxes** (off): a line starting with `- [ ]` or `- [x]` (also `*` or `+`) shows the **Open task icon** (☐) or the **Done task icon** (☑) in place of the box.
- **Link icon opacity** (100 %): how visible the link icon on linked elements is; 0 hides it, and the element still opens its link.
Cmd/Ctrl+click and the hover preview find the link under the pointer in the text as shown. Every picture of the drawing shows texts the same way: the open canvas, drawings embedded in notes, Canvas cards, hover previews, drawings placed inside other drawings, and PNG and SVG exports; a changed setting repaints the open previews. Only the picture an `.excalidraw.svg` file stores of itself keeps the text as written, because it is part of the file. A link the editor wraps across two lines keeps its brackets.

### Details, the Excalidraw tab and search

- **Footer and Info.** With a drawing open the status bar shows its backlinks, words and characters (the words and characters of all its texts), like a note's. The footer's details menu adds elements, selected elements, frames, images, links, zoom, the active tool, the save state and the time of the last save; pick any of them for the footer. The same figures appear in the Info tab of the right panel.
- **The Excalidraw tab** beside Info shows the drawing at a glance: an outline of its frames with the texts inside each, then the loose texts; the element links (click one to follow it, *Show in drawing* selects its element); the notes and drawings linking here; the images, with the realm file each came from; and figures with the background colour. Clicking an outline row or an image selects that element and zooms to it, opening the drawing first if needed. *Export image…* opens the export dialog of the open drawing. The tab follows edits as they happen.
- **Settings → Metadata** lists Excalidraw with the formats it opens, where new drawings go (format, folder, template), how many drawings are open and how many the search index holds. Bases lists Markdown drawings like notes, with their properties (see *Properties* above) as columns and filters.
- **Search.** Content Search finds the texts, frame names and element links inside drawings: each hit names the drawing and its frame, and opening it shows the drawing with that element selected and zoomed to (Cmd/Ctrl for a new tab). The plugin keeps this text index itself: on start it reads only drawings changed since the last start, then every saved change. It is a cache, so clearing the plugin's cache rebuilds it. Settings → Search has the Excalidraw switch.

### Inserting realm files

- **Excalidraw: Insert image or drawing from the realm** picks an image (PNG, JPEG, GIF, WebP, SVG, AVIF, BMP, ICO) or another drawing, newest first, and places it in the middle of the view at its own size (at most 640 px, drawings 800 px). The picture follows its file: when the image changes or the inner drawing is edited, the next time this drawing opens it shows the new version. Drawings inside drawings render up to three levels deep, and a drawing that contains itself stops there. The inserted element links to its file, so Cmd/Ctrl-click (or a click in view mode) opens it.
- **Excalidraw: Insert any file from the realm** places any file (a note, a PDF, a table, another drawing, …) as an embedded element that shows Valley's own live preview of the file. Resize it like any element.
- In Markdown drawings (`.excalidraw.md`) inserted pictures are stored as references under `## Embedded Files` (`id: [[Pictures/Map.png]]`), not as copies, so the file stays small and other tools that read the format find the same images.
- From the CLI both commands take `path` and return it with the drawing it went into: `valley run command:plugin:excalidraw:insert-picture --input-json '{"path":"Pictures/Map.png"}'`. Without `path` the picker opens. The drawing's own undo takes an insertion back.

### Formulas, code, notes, PDF pages and SVG files

All of these render offline inside the plugin; none of them needs the network. A form or picker opened from the command palette appears at the pointer when it is over the drawing, else centred near the drawing's top. New content goes in the middle of the view when that spot is free, else in the nearest free spot beside what is already drawn (24 units apart), so inserts made one after another never cover each other; content that has to go outside the view is scrolled to.

- **Excalidraw: Insert LaTeX formula** opens a form with `e=mc^2`, a live preview and the parse error of a formula that cannot be drawn; Cmd/Ctrl+Enter inserts it. The formula becomes a picture drawn by the bundled KaTeX in the drawing's text colour. **Excalidraw: Edit formula or code block** edits the selected formula (or code block) in place: the picture keeps its position and zoom. A realm file named in *LaTeX preamble* holds macros (`\newcommand`, `\def`) every formula can use.
- **Excalidraw: Insert code block as image** opens a form filled from a fenced code block on the clipboard (` ```python … ``` `), with its language. The code becomes a highlighted, light code card (JavaScript, TypeScript, Python, Rust, Go, Java, C, C++, C#, Swift, Kotlin, SQL, shell, CSS, JSON, YAML, HTML; anything else stays plain). Code and language stay on the picture, so it can be edited again.
- **Excalidraw: Insert note as image** picks a Markdown note and places it rendered (headings, lists, tasks, tables, code, quotes, `==highlights==`, embedded realm images) as a picture that links to the note and follows it: an edited note shows its new text the next time the drawing opens, the picture keeping its width. Frontmatter and `%% comments %%` are left out; links show as text; web images show their name, since a picture holds no network content. Width, height limit, font, size, colours, border and a CSS file (selectors start with `.vnp`) are settings.
- **Excalidraw: Insert PDF pages as images** picks a PDF and asks which pages (`1-3, 5`, `8-`; empty: all), how many per row, how sharp (1×–4×), whether to frame each page (frames named `Paper – page 2`, ready for presenting; a frame leaves a 32-unit margin around its page, where the page's link icon sits clear of the next frame's name) and whether to lock them. Each page is a picture at its size in points that links to `[[Paper.pdf#page=2]]` and follows the PDF. Pages are drawn by the bundled PDF.js with its bundled data: CMaps for CJK and other text in fonts the PDF does not embed, the standard Times, Courier, Symbol and Dingbats fonts, and the JPEG 2000 and JBIG2 image decoders. The standard Helvetica family uses the system's sans-serif font (its PDF.js font files are OFL-licensed and not bundled); CMYK ICC colour profiles use PDF.js's built-in conversion.
- **Excalidraw: Import SVG as editable elements** turns a plain SVG file (not a drawing saved as SVG) into one group of Excalidraw shapes: rectangles and ellipses stay rectangles and ellipses, paths, lines, polylines and polygons become lines (closed ones filled), text becomes text, with their colours, stroke widths and opacity, transforms and `<use>` applied. Scripts, foreign content and embedded images are skipped, and the command reports how many.
- In Markdown drawings (`.excalidraw.md`) a one-line formula is stored as its LaTeX (`id: $$e=mc^2$$`) and a PDF page as `id: [[Docs/Paper.pdf#page=2]]` under `## Embedded Files`, both drawn again on open; code pictures and multi-line formulas keep their picture in the drawing data. Excalidraw files (`.excalidraw`) keep every picture with its source in `customData`.
- From the CLI every command takes its input directly and opens no form: `{"tex": "…"}`, `{"code": "…", "language": "ts"}`, `{"path": "Notes/Plan.md"}`, `{"path": "Docs/Paper.pdf", "pages": "1-3", "columns": 3, "scale": 2, "frames": true, "lock": false}` (missing options come from the settings), `{"path": "Icons/logo.svg"}`, and `edit-picture` `{"id": "…", "tex": "…"}` or `{"code": "…"}`.

### Image tools

The stock image tools crop a picture (double-click it, or Crop image in its menu). Four commands work on the selected pictures, or on the picture named by `id` from the CLI; each is one undo step:

| Command | What it does |
| --- | --- |
| Excalidraw: Reset image to 100 % size | back to the picture's own size, keeping its middle: the cropped part's size for a cropped picture, the placed size for a formula, code block, note or PDF page |
| Excalidraw: Reset image aspect ratio | the picture's own proportions at its current width |
| Excalidraw: Duplicate image with its own copy | a copy with a new element and its own copy of the picture data, placed free of the drawing, so the two never share an edit of the data |
| Excalidraw: Annotate image in a new drawing | writes `<picture name> annotated` (in the new-drawing format) next to the drawing, with the picture locked at the size it is shown, and opens it in a new tab. The original picture then shows that drawing, refreshed each time its drawing opens, so whatever is drawn over the picture appears in place; marks drawn beyond the picture's edges widen it, and it keeps its width and proportions |

### Searching, presenting and full screen

- **Excalidraw: Search in drawing…** lists every text, frame name and link in the open drawing, with the frame each sits in; type to narrow it and pick one to select it and bring it into view. From the CLI `query` finds every element that contains all its words (any case) and selects them all: `valley run excalidraw:find --input-json '{"query":"budget"}'` returns the matching element ids.
- **Excalidraw: Go to frame…** picks a frame by name (unnamed frames are *Frame 1*, *Frame 2*, … in the order they were added) and shows it whole. From the CLI `frame` takes the frame's id or name.
- **Present frames** (Shift+Alt+P, the present button in the drawing's tool bar, or *Excalidraw: Present frames*) shows the drawing's frames as slides, in the order they were added. Each slide fills the view; the frame outlines and names are hidden and everything outside the slide is covered, so neighbouring frames never show. Right, Down, Space, Enter and Page Down move on; Left, Up, Backspace and Page Up go back; Home and End jump to the first and last slide. The bar at the bottom (previous, slide count, next, full screen, stop) fades until the pointer reaches it. Escape or Shift+Alt+P ends the presentation and puts the view, selection and editing mode back as they were; presenting never changes the drawing. *Excalidraw: Next slide*, *Previous slide* and *Stop presenting* step from the palette or the CLI, and `excalidraw:present` takes `slide` (1-based).
- **Full screen** (Shift+Alt+F, the full-screen button, or *Excalidraw: Toggle full screen*) lets the drawing fill the whole screen, with or without a presentation; a running presentation re-fits its slide. Escape leaves full screen first and the presentation second. The browser only allows full screen after a click or key in the drawing, so the palette command says to use the key or button when it was started from elsewhere.

### Exporting images

Exports go into the realm, next to the drawing, named after it: `Boards/Plan.excalidraw.md` exports to `Boards/Plan.png` or `Boards/Plan.svg`.

- **Export dialog** (Cmd/Ctrl+Shift+E, the menu's Export image, or the command *Excalidraw: Export image…*) shows the preview with background, dark mode, embedding and scale. It is filled in with the drawing's name and the Export settings. Its PNG and SVG buttons, and the menu's *Save to…*, write into the realm next to the drawing and say where. If that file exists a menu asks: replace it, or keep both and save as `Plan 2.png`. The drawing file itself is never replaced.
- **Commands** *Excalidraw: Export as PNG* and *Excalidraw: Export as SVG* export the open drawing with the Export settings at once. From the CLI they take `path` (any drawing in the realm), `scale` (1–4), `padding` (0–500 px), `background`, `dark` and `embedScene`, and return the written path: `valley run command:plugin:excalidraw:export-png --input-json '{"path":"Boards/Plan.excalidraw.md","scale":2}'`.
- **Auto-export** keeps `Plan.svg`, `Plan.png` or both current: every save of the drawing writes them again. With *Light and dark copies* it writes `Plan.light.svg` and `Plan.dark.svg` (and the PNG pair) instead. A failed auto-export shows a message on the canvas; the drawing is saved either way.

With *Embed the drawing* the PNG or SVG carries the whole drawing, so dropping it back into a drawing or opening it with Excalidraw restores the editable scene. Exports are not renamed or moved with their drawing.

The file tree's menu on a drawing offers *Export as PNG* and *Export as SVG* (with the Export settings, next to the drawing) without opening it.

### Converting between formats

*Convert to Markdown drawing* (on `.excalidraw`, `.excalidraw.json` and `.excalidraw.svg` files) and *Convert to Excalidraw file* (on `.excalidraw.md` files) are in the file tree's menu of a drawing; the command *Excalidraw: Convert drawing format* converts the open drawing to the other format. The converted drawing is written next to the old one (`Boards/Plan.excalidraw` becomes `Boards/Plan.excalidraw.md` and back), every note that links to the old file is pointed at the new one (`[[…]]` links and `![[…]]` embeds by path or by name, keeping their `#heading`, `#^block` and `|alias` part, and Markdown `[…](path)` links), the old file goes to the trash (the realm's or the system's, as the Files settings choose), and an open drawing reopens in the new file. Undo (Cmd/Ctrl+Z) brings the old file back, from the realm's trash or rewritten from what it held, removes the new one and puts the notes back as they were; it refuses when the converted drawing was edited since. A conversion never replaces an existing file. Notes written above `# Excalidraw Data` in a Markdown drawing are not carried into a plain file, which has no place for them. From the CLI: `valley run command:plugin:excalidraw:convert --input-json '{"path":"Boards/Plan.excalidraw","to":"markdown"}'` returns the new path, the old one, how many links were changed and in which notes.

On a Valley version older than SDK 8.19 the menu entries appear on every file and refuse anything that is not a drawing.

### Drawings as text, for the Assistant and the CLI

The Assistant plugin can read and edit drawings. Excalidraw offers it five tools:
- **list_drawings** lists the realm's drawings, newest first, optionally only in a folder or with words in the path.
- **read_drawing** reads a drawing as text. Each shape is listed once with its id, label, position, size, link and group, and its label is folded into it. Arrows and lines show the shapes they connect, and frame members are listed under their frame.
- **create_drawing** makes a new drawing and opens it.
- **add_to_drawing** adds labelled rectangles, ellipses, diamonds, text, frames and connecting arrows. Ask, for example, "turn this outline into a flowchart".
- **edit_drawing** changes elements by id: new label, position, size, colours or link, or removal.

All of them default to the drawing in the active tab. Each tool runs one of the plugin's own commands, so Guard attribution and Undo (Cmd/Ctrl+Z) work as for the commands.

The same three commands are available from the CLI:
- `excalidraw:inspect {path?}` returns the text, the element list and the drawing's revision.
- `excalidraw:insert-elements {path?, expectedRevision?, elements, layout?}` adds elements. Each element has a `type` and an optional `ref`, `x`, `y`, `width`, `height`, `text`, `link`, `strokeColor`, `backgroundColor` and `fontSize`; arrows and lines also take `from` and `to`, and frames take `children`.
- `excalidraw:edit-elements {path?, expectedRevision?, changes}` applies changes. Each change has an `id` and optional `text`, `x`, `y`, `width`, `height`, `link`, `strokeColor`, `backgroundColor` or `delete`.

How elements are placed and bound:
- Shapes without a position are placed under one another (`layout: "column"`, the default) or side by side (`"row"`), to the right of what the drawing already holds.
- A shape's size fits its label.
- An arrow runs from edge to edge and is bound to both shapes, so it follows them when they move. `from` and `to` name a new element's `ref` or an existing id.
- A frame wraps its `children`.
- Changing a shape's text edits its label, or adds one if it has none. Moving a shape moves its label. Deleting a shape removes its label and unbinds the arrows that pointed at it.

How edits are saved and undone:
- An open drawing changes in place, and the canvas's own Undo steps back.
- A closed drawing is rewritten on disk, and Cmd/Ctrl+Z restores it.
- With `expectedRevision`, an edit is refused when the drawing changed since `inspect`.

Example:

```sh
valley run command:plugin:excalidraw:insert-elements --input-json '{"path":"Boards/Plan.excalidraw.md","elements":[{"type":"rectangle","ref":"a","text":"Idea"},{"type":"diamond","ref":"b","text":"Worth it?"},{"type":"arrow","from":"a","to":"b"}]}'
```

### Grid, pens and laser

- **Grid**: Excalidraw: Show or hide the grid toggles the active drawing's grid, or sets it with `on` and `step` from the CLI (`step`: a bold line every this many cells, 1 to 100). The choice is saved with the drawing; drawings that have not made one open with the Grid on open and Grid step settings. The stock Ctrl/Cmd+' toggles it too.
- **Pens**: Excalidraw: Draw with a pen picks a pen from the Pens setting (or takes `name` from the CLI) and switches to the draw tool; the next strokes take the pen's colour, width, style, roughness and opacity. Nothing already drawn changes. The default pens:

  ```text
  Fine pen: #1e1e1e, 1, solid, 0, 100
  Marker: #1971c2, 4, solid, 1, 100
  Highlighter: #ffd43b, 16, solid, 0, 40
  ```

  Colours are `#rgb`/`#rrggbb` (with optional alpha) or CSS colour names; width 0.5 to 40; style `solid`, `dashed` or `dotted`; roughness 0 to 2; opacity 0 to 100. A line that does not read as a pen is skipped.
- **Laser**: the stock laser pointer (K, or the extra tools menu) draws a fading trail for presenting; it leaves nothing in the drawing.
- Not available in the pinned Excalidraw: own colour palettes, grid colour, opacity or direction, laser colour or fade time, and pens with their own stroke shapes.

### Library

The stock library sidebar (the book button) is one library for every drawing, kept as a realm file: `Excalidraw/Libraries/local-library.excalidrawlib` unless the Library file setting names another. The file is the standard `.excalidrawlib` format (version 2 is written; version 1 files are read), so a library downloaded or exported elsewhere works when it is put there, and the file syncs and backs up like any other.

- Adding, removing, renaming or importing items saves the file; the file is created with the first item.
- Every open drawing shows a change at once, whether it came from another drawing, a sync or an edit of the file. When the file changed on both sides, items added on either side are kept.
- A file at that path that is not a library is never overwritten: the drawing says so, and library changes stay unsaved until it is fixed or the setting names another file.
- The sidebar's export writes a copy to a file of your choice; Excalidraw: Inspect native library items reads the items (see Mounted drawing commands).

### Settings

Settings → Excalidraw → Files:

| Setting | Default | Effect |
| --- | --- | --- |
| New drawing format | Markdown drawing | `.excalidraw.md` (Markdown drawing) or `.excalidraw` (scene JSON) for new drawings |
| Drawing folder | empty | realm folder for new drawings; empty: next to the open file |
| Template | empty | drawing (or folder of drawings) that starts every new drawing |
| Library file | `Excalidraw/Libraries/local-library.excalidrawlib` | realm file the drawing library is kept in (see Library); empty: the library is not saved |
| Name | `Drawing ` | how a new drawing's name starts; a taken name gets ` 2`, ` 3`, … |
| Date in the name | `YYYY-MM-DD HH.mm.ss` | date and time after the name (`YYYY` `YY` `MM` `M` `DD` `D` `HH` `H` `hh` `h` `mm` `ss` `A` `a`; `[text]` stays as written); empty: no date. Characters a file name cannot hold become `-` |
| Compress drawing data | on | compressed (smaller) or readable JSON in Markdown drawings |

Settings → Excalidraw → Export:

| Setting | Default | Effect |
| --- | --- | --- |
| Scale | 1× | pixel scale of PNG exports (1×–4×) |
| Padding | 10 | space around the drawing in exports, in pixels (commands and auto-export) |
| Background | on | the drawing's background colour; off: transparent |
| Dark theme | off | export in the dark theme |
| Embed the drawing | off | store the editable drawing inside PNG and SVG exports |
| Auto-export | Off | Off, SVG, PNG or SVG and PNG next to the drawing, written on every save |
| Light and dark copies | off | auto-export `Name.light.*` and `Name.dark.*` instead of one image |

Settings → Excalidraw → Appearance:

| Setting | Default | Effect |
| --- | --- | --- |
| Drawing theme | Follow the app | Follow the app, Light or Dark: the theme of the drawing editor, drawings embedded in notes (`![[…]]`) and `excalidraw` code-block previews alike, switched live when the setting or the app's theme changes; an embed or preview in a theme other than the app's sits on a card of that theme so it stays legible. Saved drawings do not change; Shift+Alt+D still switches the open editor until the next change |
| Grid on open | off | show the grid in drawings that have not chosen for themselves, such as new ones |
| Grid step | 5 | a bold grid line every this many cells, in drawings that have not chosen their own |
| Pens | Fine pen, Marker, Highlighter | one pen per line, `Name: colour, width, style, roughness, opacity` (see Grid, pens and laser) |

Settings → Excalidraw → Inserts:

| Setting | Default | Effect |
| --- | --- | --- |
| LaTeX preamble | empty | realm file of macro definitions for every formula |
| Note picture width | 500 | width of a note picture, in pixels |
| Note picture height | 800 | longer notes are cut off at this height |
| Note font, font size | system font, 16 | CSS font family and text size of note pictures |
| Note text colour, background, border | near black, transparent, none | CSS colours of note pictures; a border is drawn rounded |
| Note CSS file | empty | realm CSS file applied to note pictures (selectors start with `.vnp`) |
| PDF page sharpness | 2× | pixel scale PDF pages are drawn at |
| PDF pages per row, space between | 3, 20 | grid of placed PDF pages |
| Frame each PDF page | on | a frame named after each page |
| Lock PDF pages | off | placed pages do not move while drawing on them |

## Mounted drawing commands

`excalidraw:view-inspect` exposes an explicit mounted view identity and separate scene, view, control, form, library, disk, and draft revisions. Mutations require the observations for their exact target. Native actions, selection geometry, tools, library controls, Mermaid drafts, publication, links, and recovery retain the library's existing history and format handlers. Command-bus Undo does not add a second scene history.

The owning build applies a hash-checked additive bridge to Excalidraw 0.18.1 and browser-fs-access 0.29.1. It refuses changed dependency bytes or versions. Native callbacks retain their original implementations; the bridge preserves awaited completion and rechecks the mounted owner, authorization, cancellation, scene, and library after asynchronous work before publication. Typed exports are bounded to 2 MiB, library data to 512 items and 512 KiB. Publication exposes a server receipt separately from an unknown request outcome; accepted effects are never replayed automatically.

## Package

- `manifest.json`: readable English identity, version, and paired `author` / `authorUrl` arrays.
- `config.json`: runtime entry points, permissions, contributions, and storage declarations.
- `src/`: plugin interface.
- `locales/`: English, German, Spanish, French, and Simplified Chinese catalogs.
- `tests/`: package-owned checks using the portable SDK testkit; `tests/showcase/shots.json` describes the gallery pictures.
- `runtime/`: compiled installation artifact, including the package’s locale catalogs. The drawing editor ships as `runtime/assets/island.js` plus code-split `runtime/assets/chunks/`: a drawing loads only the editor code it uses, and diagram, math and font chunks load when a drawing first needs them.
- `SHOWCASE.md` and `gallery/`: the showcase shown on the website and in Valley's plugin details, with every picture in a dark and a light version.
- `vendor/`: pinned SDK, testkit, and build-tool archives for independent development, and PDF.js 6.2.108 (`vendor/pdfjs/`, Apache-2.0, with its licence) with its CMaps (`cmaps/`, Adobe BSD-3-Clause), Foxit standard fonts (`standard_fonts/`, BSD-3-Clause) and OpenJPEG and JBIG2 decoders (`wasm/`, BSD-2-Clause, BSD-3-Clause and Apache-2.0), each with its licence, which the build copies to `runtime/assets/pdfjs/` (the binary data as base64 modules, `*.bcmap.js`, `*.pfb.js`, `*.wasm.js`).
- Third-party code shipped in `runtime/`: Excalidraw 0.18.1 (MIT), KaTeX 0.16.47 (MIT; its fonts as `runtime/assets/katex/*.woff2.js`, licence beside them), marked 16.4.2 (MIT, licence in `runtime/assets/marked/`), PDF.js 6.2.108 (Apache-2.0, licence in `runtime/assets/pdfjs/`; its CMaps, standard fonts and image decoders under BSD and Apache licences, beside them), lz-string (MIT).

The package’s `manifest.name` and `manifest.description` catalog entries translate its identity, including while disabled. Missing translations fall back to this package’s English catalog. A plugin never falls back to Valley’s catalog or another plugin’s catalog.

## Development and releases

Use Node 24.19.0 and npm 11.17.0. From this repository, run:

```sh
npm ci
npm run check
```

The check validates types and package boundaries, runs the package tests, and rebuilds `runtime/`. It requires no Valley source checkout. Keep the rebuilt runtime, locale files, dependency lock, and vendored tools with each release. Increment the package and manifest versions together.

Valley release maintainers explicitly import the compiled artifact into the application’s `plugins.lock.json`; building Valley does not build or read this repository. All privileged work uses declared SDK capabilities, authenticated IPC, and explicit grants. Disabling or unloading the plugin releases its subscriptions and resources.

## Workflow integration

Explicit Workflow blocks reuse this package’s published owner commands through the authenticated SDK command bridge. Configure the application window and required targets before running. Schemas and owner identities are pinned; contract changes require reloading the integration. Writes retain existing grants, revision checks, undo behavior and authoritative receipts. Preview and block insertion perform no commands.

## License

MIT — see [LICENSE](LICENSE). The drawing editor is the open-source [Excalidraw](https://github.com/excalidraw/excalidraw) library (MIT); this plugin is maintained separately from the Excalidraw project.
