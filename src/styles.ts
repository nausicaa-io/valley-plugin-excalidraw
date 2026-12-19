/**
 * The plugin's own chrome — the editor fill box and the ```excalidraw``` embed
 * frame. The heavy Excalidraw library stylesheet is injected separately, only when
 * an editor first mounts (see `ensureExcalidrawStyles` in island.ts), so note
 * embeds (static SVG) never pay for it. Colours use the app's real design tokens.
 */
const CSS = `
.excalidraw-editor { position: absolute; inset: 0; overflow: hidden; }
.excalidraw-editor .excalidraw { height: 100%; width: 100%; }
.excalidraw-presentation { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 10; display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 8px; background: rgba(255,255,255,.92); color: #1b1b1f; box-shadow: 0 1px 6px rgba(0,0,0,.18); opacity: .4; transition: opacity .15s ease; }
.excalidraw-editor:has(.theme--dark) .excalidraw-presentation { background: rgba(35,35,41,.92); color: #e3e3e8; }
.excalidraw-presentation:hover, .excalidraw-presentation:focus-within { opacity: 1; }
.excalidraw-presentation-mask { position: absolute; z-index: 5; pointer-events: none; box-shadow: 0 0 0 200vmax currentColor; }
.excalidraw-editor:has(.theme--dark) .excalidraw-presentation-mask { filter: invert(93%) hue-rotate(180deg); }
.excalidraw-presenting .excalidraw :is(.layer-ui__wrapper__footer-left, .layer-ui__wrapper__footer-right, .footer-center, .disable-zen-mode) { display: none !important; }
.excalidraw-presentation-button { appearance: none; border: 0; background: transparent; color: inherit; width: 32px; height: 32px; border-radius: 6px; display: grid; place-items: center; cursor: pointer; }
.excalidraw-presentation-button:hover { background: rgba(128,128,128,.18); }
.excalidraw-presentation-button:focus-visible { outline: 2px solid #6965db; outline-offset: 1px; }
.excalidraw-presentation-counter { min-width: 52px; text-align: center; font: 500 13px/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; }
.excalidraw-editor:fullscreen { background: #ffffff; }
.excalidraw-editor:fullscreen:has(.theme--dark) { background: #121212; }
.excalidraw-editor .excalidraw .main-menu-trigger { display: none; }
.excalidraw-editor .excalidraw { anchor-scope: --drawing-tools; }
.excalidraw-editor .excalidraw .FixedSideContainer_side_top { right: 10px; }
.excalidraw-editor .excalidraw .mobile-misc-tools-container {
  right: 0;
  border-right: 1px solid var(--sidebar-border-color);
  border-radius: var(--border-radius-lg);
  anchor-name: --drawing-tools;
  overflow: visible;
}
.excalidraw-editor .excalidraw:not(.excalidraw--mobile) .default-sidebar-trigger { anchor-name: --drawing-tools; }
.excalidraw-editor .excalidraw :is(.ToolIcon, .ToolIcon__icon, .default-sidebar-trigger) { border-radius: 2px !important; }
.excalidraw-editor .excalidraw .mobile-misc-tools-container :is(.ToolIcon, .default-sidebar-trigger) {
  width: 36px;
  height: 36px;
  box-sizing: border-box;
}
.excalidraw-editor .excalidraw .mobile-misc-tools-container .ToolIcon__icon { width: 100%; height: 100%; }
.excalidraw-editor .excalidraw .undo-redo-buttons,
.excalidraw-editor .excalidraw .App-toolbar-content > div:has(> [data-testid="button-undo"]) {
  position: fixed;
  position-anchor: --drawing-tools;
  top: calc(anchor(bottom) + 8px);
  right: anchor(right);
  bottom: auto;
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  background: var(--island-bg-color);
  border: 1px solid var(--sidebar-border-color);
  border-radius: var(--border-radius-lg);
  pointer-events: auto;
}
.excalidraw-editor .excalidraw .App-toolbar-content > div:has(> [data-testid="button-undo"]) {
  width: anchor-size(width);
  box-sizing: border-box;
  align-items: stretch;
}
.excalidraw-editor .excalidraw .App-bottom-bar > .Island:not(:has(.App-mobile-menu, .App-toolbar-content > .ToolIcon_type_button--show, .scroll-back-to-content)) {
  background: transparent;
  box-shadow: none;
}
.excalidraw-editor .excalidraw [data-testid="button-undo"],
.excalidraw-editor .excalidraw [data-testid="button-redo"] {
  width: 2rem;
  height: 2rem;
  border-radius: 2px !important;
}
.excalidraw-editor .excalidraw .undo-redo-buttons .ToolIcon__icon { width: 2rem; height: 2rem; }
.excalidraw-editor .excalidraw .App-toolbar-content [data-testid="button-undo"],
.excalidraw-editor .excalidraw .App-toolbar-content [data-testid="button-redo"],
.excalidraw-editor .excalidraw .App-toolbar-content [data-testid^="button-"] .ToolIcon__icon { width: 100%; }
.excalidraw-editor .excalidraw .App-toolbar-content :is([data-testid="button-undo"], [data-testid="button-redo"]) { height: 36px; }

.excalidraw-editor .excalidraw :is(.mobile-misc-tools-container, .undo-redo-buttons, .App-toolbar-content > div:has(> [data-testid="button-undo"])) :is(.ToolIcon, .default-sidebar-trigger) {
  position: relative;
  background: transparent !important;
  box-shadow: none;
}
.excalidraw-editor .excalidraw :is(.mobile-misc-tools-container, .undo-redo-buttons, .App-toolbar-content > div:has(> [data-testid="button-undo"])) :is(.ToolIcon, .default-sidebar-trigger)::before {
  content: '';
  position: absolute;
  inset: 3px;
  border-radius: 2px;
  background: transparent;
  opacity: 0;
  transform: scale(.88);
  transition: background-color 160ms ease, opacity 160ms ease, transform 180ms cubic-bezier(.2,.8,.2,1);
  pointer-events: none;
}
.excalidraw-editor .excalidraw :is(.mobile-misc-tools-container, .undo-redo-buttons, .App-toolbar-content > div:has(> [data-testid="button-undo"])) :is(.ToolIcon, .default-sidebar-trigger):is(:hover, :focus-visible, :has(:focus-visible)):not(:disabled):not(:has(input:disabled))::before {
  background: var(--button-hover-bg);
  opacity: 1;
  transform: scale(1);
}
.excalidraw-editor .excalidraw :is(.mobile-misc-tools-container, .undo-redo-buttons, .App-toolbar-content > div:has(> [data-testid="button-undo"])) :is(.ToolIcon:has(input:checked), .default-sidebar-trigger.active, .sidebar-trigger__label-element:has(input:checked) .default-sidebar-trigger)::before {
  background: var(--color-surface-primary-container);
  opacity: 1;
  transform: scale(1);
}
.excalidraw-editor .excalidraw :is(.mobile-misc-tools-container, .undo-redo-buttons, .App-toolbar-content > div:has(> [data-testid="button-undo"])) .ToolIcon__icon {
  position: relative;
  background: transparent !important;
  border-color: transparent !important;
}
.excalidraw-editor .excalidraw .mobile-misc-tools-container .default-sidebar-trigger svg { position: relative; }
.excalidraw-editor [data-drawing-tooltip] { position: relative; }
.excalidraw-editor [data-drawing-tooltip]::after {
  content: attr(data-drawing-tooltip);
  position: absolute;
  right: calc(100% + 8px);
  top: 50%;
  width: max-content;
  max-width: min(280px, calc(100vw - 76px));
  padding: 6px 9px;
  border-radius: 6px;
  background: var(--tooltip-bg, #262629);
  color: #fff;
  font: var(--small-font-size, 12px)/1.4 system-ui, sans-serif;
  text-align: left;
  box-shadow: 0 3px 12px rgb(0 0 0 / 18%);
  pointer-events: none;
  z-index: 20;
  opacity: 0;
  visibility: hidden;
  translate: 3px -50%;
  transition: opacity 140ms ease, translate 140ms ease, visibility 140ms;
}
.excalidraw-editor [data-drawing-tooltip]:is(:hover, :focus-visible, :has(:focus-visible))::after {
  opacity: 1;
  visibility: visible;
  translate: 0 -50%;
}
body:has(.excalidraw-editor .undo-redo-buttons:hover) .excalidraw-tooltip { display: none !important; }
body .excalidraw-tooltip {
  min-width: 0 !important;
  max-width: min(280px, calc(100vw - 24px)) !important;
  padding: 6px 9px;
  border-radius: 6px;
  background: var(--tooltip-bg, #262629);
  color: var(--tooltip-text, #fff);
  font: var(--small-font-size, 12px)/1.4 system-ui, sans-serif;
  text-align: left;
  box-shadow: 0 3px 12px rgb(0 0 0 / 18%);
}
body .excalidraw-tooltip--visible { animation: excalidraw-tooltip-in 140ms ease-out; }
@keyframes excalidraw-tooltip-in {
  from { opacity: 0; translate: 0 3px; }
  to { opacity: 1; translate: 0 0; }
}
@media (prefers-reduced-motion: reduce) {
  .excalidraw-editor .excalidraw .ToolIcon::before,
  .excalidraw-editor .excalidraw .default-sidebar-trigger::before { transition: none !important; }
  .excalidraw-editor [data-drawing-tooltip]::after { transition: none; }
  body .excalidraw-tooltip--visible { animation: none; }
}

.excalidraw-fence {
  position: relative;
  margin: 0;
  box-sizing: border-box;
  border: 1px solid var(--border-light, rgba(128,128,128,.2));
  border-radius: var(--radius, 8px);
  background: var(--container-color, #fff);
  overflow: hidden;
}
.excalidraw-fence-inner {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  box-sizing: border-box;
  cursor: pointer;
  outline: none;
}
.excalidraw-embed { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: var(--space-2, 8px); box-sizing: border-box; cursor: pointer; outline: none; }
.excalidraw-embed[data-align="left"] { justify-content: flex-start; }
.excalidraw-embed[data-align="right"] { justify-content: flex-end; }
.excalidraw-embed:hover, .excalidraw-embed:focus-visible { background: var(--hover-bg, rgba(128,128,128,.06)); }
.excalidraw-embed .excalidraw-fence-preview { width: 100%; height: 100%; }
.excalidraw-embed[data-align="left"] .excalidraw-fence-preview { justify-content: flex-start; }
.excalidraw-embed[data-align="right"] .excalidraw-fence-preview { justify-content: flex-end; }
.excalidraw-embed svg { display: block; max-width: 100%; height: 100%; }
.excalidraw .valley-error-actions { display: flex; justify-content: flex-end; margin-top: 16px; }
.excalidraw .valley-error-close { padding: 6px 14px; border-radius: var(--border-radius-lg, 8px); border: 1px solid var(--default-border-color, rgba(128,128,128,.3)); background: var(--island-bg-color, transparent); color: var(--text-primary-color, inherit); font: inherit; cursor: pointer; }
.excalidraw .valley-error-close:hover { background: var(--button-hover-bg, rgba(128,128,128,.12)); }
.excalidraw .valley-error-close:focus-visible { outline: 2px solid var(--color-primary, #6965db); outline-offset: 2px; }
.excalidraw-picker { display: flex; flex-direction: column; gap: var(--space-1, 4px); padding: var(--space-2, 8px); box-sizing: border-box; }
.excalidraw-picker-input { width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid var(--border-light, rgba(128,128,128,.25)); border-radius: var(--radius-sm, 4px); background: var(--input-bg, transparent); color: inherit; font: inherit; outline: none; }
.excalidraw-picker-input:focus { border-color: var(--accent-color, #6965db); }
.excalidraw-picker-list { max-height: 320px; overflow-y: auto; }
.excalidraw-picker-item { display: flex; align-items: baseline; gap: var(--space-2, 8px); padding: 5px 8px; border-radius: var(--radius-sm, 4px); cursor: pointer; }
.excalidraw-picker-item.is-active { background: var(--hover-bg, rgba(128,128,128,.12)); }
.excalidraw-picker-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.excalidraw-picker-folder, .excalidraw-picker-empty { color: var(--text-secondary, #888); font-size: var(--small-font-size, 12px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.excalidraw-picker-empty { padding: 5px 8px; }
.excalidraw-insert-form { display: flex; flex-direction: column; gap: var(--space-2, 8px); padding: var(--space-3, 12px); box-sizing: border-box; }
.excalidraw-insert-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.excalidraw-insert-form input:not([type=checkbox]), .excalidraw-insert-source { width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid var(--border-light, rgba(128,128,128,.25)); border-radius: var(--radius-sm, 4px); background: var(--input-bg, transparent); color: inherit; font: inherit; outline: none; }
.excalidraw-insert-form input:focus, .excalidraw-insert-source:focus { border-color: var(--accent-color, #6965db); }
.excalidraw-insert-source { min-height: 96px; resize: vertical; font-family: var(--mono-font, monospace); font-size: .92em; line-height: 1.45; tab-size: 2; }
.excalidraw-insert-preview { min-height: 48px; max-height: 220px; overflow: auto; display: flex; align-items: center; justify-content: center; padding: var(--space-2, 8px); border-radius: var(--radius-sm, 4px); background: #fff; }
.excalidraw-insert-preview img { max-width: 100%; max-height: 200px; object-fit: contain; }
.excalidraw-insert-error { color: var(--danger-tint-text, #c33); font-size: var(--small-font-size, 12px); white-space: pre-wrap; }
.excalidraw-insert-field { display: grid; grid-template-columns: 110px 1fr; align-items: center; gap: var(--space-2, 8px); }
.excalidraw-insert-segments { display: inline-flex; gap: 2px; padding: 2px; border-radius: var(--radius-sm, 4px); background: var(--hover-bg, rgba(128,128,128,.12)); justify-self: start; }
.excalidraw-insert-segments button { padding: 3px 10px; border: 0; border-radius: var(--radius-sm, 4px); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.excalidraw-insert-segments button.is-active { background: var(--accent-color, #6965db); color: var(--accent-button-text, #fff); }
.excalidraw-insert-check { display: flex; align-items: center; gap: var(--space-2, 8px); }
.excalidraw-insert-actions { display: flex; justify-content: flex-end; gap: var(--space-2, 8px); }
.excalidraw-insert-actions button { padding: 5px 12px; border-radius: var(--radius-sm, 4px); border: 1px solid var(--border-light, rgba(128,128,128,.25)); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.excalidraw-insert-actions .mod-cta { background: var(--accent-color, #6965db); border-color: transparent; color: var(--accent-button-text, #fff); }
.excalidraw-insert-actions button:disabled { opacity: .5; cursor: default; }
.excalidraw-fence-inner:hover { background: var(--hover-bg, rgba(128,128,128,.06)); }
.excalidraw-fence-preview { width: 100%; height: 100%; align-items: center; justify-content: center; }
.excalidraw-fence-preview:not([hidden]) { display: flex; }
.excalidraw-fence-inner svg { display: block; max-width: 100%; height: 100%; }
[data-drawing-theme] .excalidraw-fence-preview svg { border-radius: var(--radius-md, 6px); }
[data-drawing-theme="light"] .excalidraw-fence-preview svg { background: #ffffff; }
[data-drawing-theme="dark"] .excalidraw-fence-preview svg { background: #121212; }
.excalidraw-fence-hint { color: var(--text-secondary, #888); font-size: var(--small-font-size, 12px); }

.excalidraw-save-error { position:absolute;top:var(--space-3);left:var(--space-3);right:var(--space-3);z-index:1000;padding:var(--space-3);background:var(--container-color);color:var(--text-color);border:1px solid var(--border-color);border-radius:var(--radius); }
.excalidraw-save-error button { margin-left:var(--space-3); }
.excalidraw-notice { position:absolute;bottom:var(--space-3);left:50%;transform:translateX(-50%);max-width:min(560px,calc(100% - 2 * var(--space-3)));z-index:1000;display:flex;gap:var(--space-3);align-items:center;padding:var(--space-2) var(--space-3);background:var(--container-color);color:var(--text-color);border:1px solid var(--border-color);border-radius:var(--radius); }
.excalidraw-load-error { position:absolute;inset:var(--space-3);z-index:1000;display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-3);background:var(--container-color);color:var(--text-color);border:1px solid var(--border-color);border-radius:var(--radius);overflow:hidden; }
.excalidraw-load-error p { margin:0; }
.excalidraw-editor .excalidraw-valley-tools { display:flex; gap:var(--space-1); padding:var(--space-1); background:var(--island-bg-color, var(--bg-color)); border-radius:var(--radius-md); box-shadow:var(--shadow-island, 0 0 0 1px var(--border-color)); }
.excalidraw-editor .excalidraw-valley-tool { display:inline-flex; align-items:center; justify-content:center; width:2.25rem; height:2.25rem; padding:0; color:var(--icon-fill-color, var(--text-color)); background:transparent; border:0; border-radius:var(--radius-sm); cursor:pointer; }
.excalidraw-editor .excalidraw-valley-tool:hover { background:var(--button-hover-bg); }
.excalidraw-editor .excalidraw-valley-tool[aria-pressed="true"] { color:var(--color-on-primary-container, var(--text-color)); background:var(--color-primary-light, var(--hover-bg)); }
.excalidraw-editor.excalidraw-bucket-active .excalidraw__canvas.interactive, .excalidraw-bucket-active .excalidraw__canvas.interactive { cursor:crosshair !important; }
.excalidraw-text-link-hover .excalidraw__canvas.interactive { cursor:pointer !important; }
.excalidraw-realm-embed { width: 100%; height: 100%; overflow: hidden; background: Canvas; color: CanvasText; }
.excalidraw-text-link-tip { position:absolute; z-index:20; max-width:min(360px, calc(100% - 16px)); padding:6px 9px; border-radius:6px; background:var(--tooltip-bg, #262629); color:#fff; font:var(--small-font-size, 12px)/1.4 system-ui, sans-serif; overflow-wrap:anywhere; box-shadow:0 3px 12px rgb(0 0 0 / 18%); pointer-events:none; }
.excalidraw-link-preview { position:fixed; z-index:1001; width:min(380px, calc(100vw - 16px)); box-sizing:border-box; max-height:min(560px, calc(100vh - 16px)); display:flex; flex-direction:column; overflow:hidden; background:var(--container-color, var(--island-bg-color, Canvas)); color:var(--text-color, CanvasText); border:1px solid var(--border-color, rgba(127,127,127,.3)); border-radius:var(--radius-md, 8px); box-shadow:0 8px 28px rgba(0,0,0,.28); font:var(--small-font-size, 12px)/1.4 system-ui, sans-serif; }
.excalidraw-link-preview-head { flex:none; display:flex; flex-direction:column; gap:2px; padding:8px 10px; text-align:left; border:0; border-bottom:1px solid var(--border-color, rgba(127,127,127,.3)); background:transparent; color:inherit; font:inherit; }
.excalidraw-link-preview-open { cursor:pointer; }
.excalidraw-link-preview-open:hover { background:var(--hover-bg, rgba(127,127,127,.12)); }
.excalidraw-link-preview-title { font-weight:600; overflow-wrap:anywhere; }
.excalidraw-link-preview-note { opacity:.7; overflow-wrap:anywhere; }
.excalidraw-link-preview-body { position:relative; height:300px; overflow:hidden; }
.excalidraw-link-preview-links { display:flex; flex-direction:column; gap:2px; padding:6px 10px 8px; border-top:1px solid var(--border-color, rgba(127,127,127,.3)); max-height:160px; overflow:auto; }
.excalidraw-link-preview-links-head { flex:none; opacity:.7; padding-bottom:2px; }
.excalidraw-link-preview-links button { flex:none; text-align:left; padding:2px 4px; border:0; border-radius:4px; background:transparent; color:var(--link-color, inherit); font:inherit; cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.excalidraw-link-preview-links button:hover { background:var(--hover-bg, rgba(127,127,127,.12)); }
.excalidraw-load-error button, .excalidraw-notice button, .excalidraw-save-error button { padding:var(--space-1) var(--space-3);font:inherit;color:var(--text-color);background:var(--hover-bg);border:1px solid var(--border-color);border-radius:var(--radius-sm);cursor:pointer;flex:none; }
.excalidraw-load-error button:hover, .excalidraw-notice button:hover, .excalidraw-save-error button:hover { background:var(--button-hover-bg); }
.excalidraw-load-error-actions { display:flex;gap:var(--space-2);flex-wrap:wrap; }
.excalidraw-load-error-text { flex:1;min-height:0;overflow:auto;margin:0;padding:var(--space-2);font-family:var(--mono-font);font-size:var(--small-font-size);line-height:1.5;background:var(--input-bg);border-radius:var(--radius);white-space:pre; }
.excalidraw-load-error-mark { background:var(--danger-tint-bg); }
`

export function injectStyles(): () => void {
  const id = 'excalidraw-plugin-styles'
  let el = document.getElementById(id) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = id
    document.head.appendChild(el)
  }
  el.textContent = CSS
  return () => {
    if (document.getElementById(id) === el) el.remove()
  }
}
