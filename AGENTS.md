# Excalidraw

Excalidraw is a whiteboard for `.excalidraw`, `.excalidraw.json` and editable `.excalidraw.svg` files, embeddable in notes.

## Decisions

- The hamburger trigger is hidden without removing the underlying menu implementation.
- The right tool strip sits 10px from the edge with Undo/Redo stacked directly beneath it, also in the narrow-pane Library/Lock/Hand strip, never in the bottom bar. Keep keyboard undo/redo and show their platform-specific shortcut hints.
- Right-strip hover is a rounded inset highlight with a short, smooth transition. Keep selected, disabled, keyboard-focus and reduced-motion states intact, and keep tooltip labels readable within the editor viewport.
- Active and hovered tool buttons use the same square highlight with 2px corners; narrow right-strip controls stay equally sized so active backgrounds never become pills or rectangles.
- Shortcut checks exercise the sandbox's host key routing, not only an isolated browser canvas: Command-Z and Shift-Command-Z must reach the drawing's own history through its `data-native-history` scope.
