# Paint app: design of the desktop app

Status: **pressure-tested once, findings folded in.** Date: 2026-12-04.
This is section 4 of [the implementation plan](2026-12-04-paint-app-implementation.md), kept in its own file for size. Section numbers are shared between the two files, so "4.8" means the same thing in both. Tasks named L and T are in section 5 of the plan, and the record is its section 9.

### 4.1 Where state lives

| State                           | Where                            | Saved in the file    | On the undo stack |
| ------------------------------- | -------------------------------- | -------------------- | ----------------- |
| Layers, pixels, shapes, size    | `PaintDocument`                  | yes                  | yes               |
| Active layer, shape selection   | `PaintDocument`                  | yes                  | yes               |
| Tool mode, active tool, brushes | `ToolSettings`                   | yes                  | no                |
| Pan and zoom                    | each canvas editor instance      | yes, with the screen | no                |
| Render caches, hover, cursor    | the render layer and the editors | no                   | no                |

- **The tool mode is one value for the whole app,** held in `ToolSettings`. The Properties editor and every canvas have to agree on it, so it cannot belong to one canvas.
- **Tool settings and the view stay off the undo stack.** Undo after a stroke should take back the stroke and not the slider that was moved before it. Every datapath under `tools` and under `canvas` carries `.noUndo()`, or a bound widget pushes an undo entry for each change.
- **Selection is on the undo stack.** Undoing a delete then brings back the shapes and the selection together.
- **The document and the tool settings are the two objects the file holds.** Both are `DataModel` subclasses and both are reachable from the context: `ctx.doc` and `ctx.tools`. `ctx.canvas` is the canvas editor the library counts as current.

### 4.2 The document model

- **`PaintDocument`**: `width`, `height`, `background` (a colour), `layers` (bottom first), `activeLayer` (an id), `selection` (shape ids), `activeShape` (an id or -1), and an id counter. Ids are unique in the document and are never reused.
- **The size is fixed when a document is made.** A new document is 1024 × 768. The file format stores any size.
- **`Layer`** (abstract): `id`, `name`, `visible`, `locked`, `opacity`, and `revision`.
  - **`RasterLayer`**: `pixels`, a `Uint8ClampedArray` of `width × height × 4` bytes, RGBA with straight alpha. It has the document's size.
  - **`VectorLayer`**: `shapes`, in drawing order.
- **`Shape`** (abstract): `id`, `fill`, `stroke`, `strokeWidth`, `useFill`, `useStroke`. Each shape has `bounds()`, `hitTest(x, y, tolerance)` and `translate(dx, dy)`.
  - **`RectShape`**, **`EllipseShape`** and **`LineShape`**, each stored as two corner points.
  - `hitTest` works in document pixels. The caller passes a tolerance of 6 CSS pixels divided by the zoom.
- **Two setters.**
  - `doc.setActiveLayer(id)` is the only code that writes `activeLayer`. It clears the shape selection, because a selection holds shapes of the active layer only.
  - `doc.setSelection(ids, active)` is the only code that writes `selection` and `activeShape`.
- **Change marks.** `RasterLayer.markDirty(rect)` grows a dirty rectangle and raises the layer's `revision`. A vector layer raises its `revision` when a shape changes. `revision` is a read-only datapath, so a test or a widget can tell that a layer changed without comparing pixels. The render layer reads it, and the model knows nothing about rendering.
- **Datapaths are keyed by id.**
  - `doc.layers` and `doc.shapes` are lists whose key is the id, so `doc.layers[7].opacity` names one layer for as long as it lives. `doc.shapes` looks a shape up in every vector layer.
  - Each list's `getStruct` answers by class, so a raster layer and a vector layer each show their own fields.
  - **A widget that edits a layer or a shape binds to the id's path, and is rebuilt when the active item changes.** The library's undoable set op stores the path string and resolves it again when it undoes. A path through "the active layer" would then restore the value onto whichever layer is active at that moment.
  - A row of the layer list is a custom widget. It writes through the same route with `setPathValue`, and never by assignment.
- **An op that writes the model directly calls `api.notifyChange`** for what it changed, and with no argument when a list gained or lost an item. Only `api.setValue` notifies by itself.

### 4.3 Tool settings and brushes

- **`ToolSettings`**: `mode` (`PAINT` or `SHAPE`), `brushes`, `activeBrush`, `shapeTool` (`SELECT`, `RECT`, `ELLIPSE` or `LINE`), and the defaults for a new shape (`fill`, `stroke`, `strokeWidth`, `useFill`, `useStroke`).
- **Each mode keeps its own active tool.** Leaving paint mode and coming back finds the same brush active, and the same holds for the shape tool.
- **`Brush`**: `id`, `name`, `type` (`DRAW` or `BLUR`), `radius` in pixels (1 to 256), `spacing` as a fraction of the diameter (0.02 to 2, default 0.15), `strength` (0 to 1), `color`, and `falloff`, a `Curve1D`.
- `tools.brush` is the active brush, reached through a getter. Tool settings are not on the undo stack, so a path through the active item is safe here.
- A new file starts with one draw brush and one blur brush. `brush.add` and `brush.delete` change the list, and the last brush cannot be deleted.

### 4.4 The brush engine

Plain functions over a pixel array, in `paint/brush`.

- **Falloff.** The curve is read at `distance / radius`, 0 at the centre and 1 at the edge, and gives a weight from 0 to 1. The default curve falls smoothly from 1 to 0. A stroke samples the curve into a table of 256 values once, at its start.
- **Spacing.** Dabs are placed along the pointer's path every `spacing × 2 × radius` pixels. The first dab is at the press, and the distance left over at the end of one segment carries into the next.
- **A draw dab** composites the brush colour over each pixel with alpha `strength × weight × color alpha`, in straight alpha.
- **A blur dab** copies the dab's rectangle with a margin into a scratch buffer, blurs it with a separable box filter in premultiplied alpha, and writes back `mix(original, blurred, strength × weight)`. The filter's radius is `max(1, round(radius / 4))`.
- **Blur reads what the stroke has already written.** Each dab therefore works on the layer's own pixels, and there is no separate preview. Cancelling restores the pixels from the undo tiles.
- **Each dab returns the rectangle it changed.**
- **Speed.** Milestone 4 measures a blur stroke of radius 100 at the default spacing on a 1024 × 768 document. The target is 30 frames a second in Chromium on the development machine. If it is missed, the measurement is recorded in section 9, the owner is told, and the work goes on to milestone 5 while the owner decides.

### 4.5 Undo

Rules for every op that is on the undo stack:

- **An op holds ids, never references to layers or shapes still in the document.** It may keep an object it removed from the document, as `layer.delete` does, since that object is its undo data.
- **An op records the ids it acted on** when it runs, and its undo uses that record. It never reads the selection at undo time.
- **Every op that changes the document saves `activeLayer`, `selection` and `activeShape` beforehand** and restores them on undo. A shared base class does this.
- **An op that removes a layer or a shape keeps its place in the list,** and undo puts it back there.
- **Redo gives the same ids as the first run.** The library's redo runs `exec` again, and ids are never reused, so an op that makes a layer or a shape keeps the ids it made and uses them again. Later entries on the stack name those ids, in their inputs and in datapath strings.
- **`calcUndoMem` does not use its `ctx` argument.** The toolstack hands it a placeholder.

Raster undo:

- **Tiles of 64 × 64 pixels.** Before a dab writes into a tile for the first time in a stroke, the tile is copied. When the stroke ends, each copied tile is copied again in its new state.
- `undo` writes the first copies back. `redo` is overridden and writes the second copies back, so a redo never runs the brush again.
- `calcUndoMem` reports `tiles × 64 × 64 × 4 × 2` bytes.
- **The same tile store serves** `layer.clear` on a raster layer. `layer.delete` keeps the layer and reports its pixels' size.
- **The app turns the memory limit on:** `toolstack.enforceMemLimit = true`, with `memLimit` at 256 MB.

### 4.6 The stroke op

- `paint.stroke` is a modal ToolOp, and it is undoable itself. Its input `points` is a `FloatArrayProperty` of x and y pairs in document pixels. Its other inputs are a copy of the brush's settings taken at the press.
- **Every input is marked `ignoreLastValue()`.** Without it, an op takes the values the last stroke saved.
- **Modal use.**
  - The toolstack calls `undoPre`, which makes the empty tile store, and then `modalStart`.
  - `modalStart` places the first dab at the press and marks the layer dirty, so a click without movement leaves one dab.
  - Each `on_pointermove` adds points, runs the dabs and marks the layer dirty.
  - `on_pointerup` calls `modalEnd(false)`.
  - **The `modalEnd` override takes the second tile copies** when the stroke was not cancelled. It is the one place every ending passes through.
- **Keys.** The op overrides `on_keydown`. Escape cancels, and every other key is ignored. The library's default would end the stroke on Enter or Space.
- **Cancel.** Escape and `on_pointercancel` call `modalEnd(true)`. The toolstack then queues `undo`, which restores the tiles, and removes the op. The undo is queued and not awaited, so a test awaits `toolstack.idle()` before it looks.
- **Other pointers.** The op ignores an event whose `pointerId` is not its own.
- **Pointer positions.** The op holds the canvas editor while it is modal, to turn a pointer position into document pixels, and drops it in `modalEnd`.
- **Non-modal use.** A test builds the op, sets `is_modal = false` on the instance and fills `points`. `exec` then runs the whole stroke and takes both tile copies. A toolpath string cannot carry an array, so the stroke is not run by name with points.
- **`canRun` refuses** when the active layer is not a raster layer, is hidden or is locked. Each case has its own reason.
- Tasks L8 and L9 repair three library faults this op meets: a cancel that drops the redo entries, a cached memory size that is taken before the stroke grows, and `FloatArrayProperty` losing its value when copied.

### 4.7 Tool modes

path.ux has no toolmode layer, so the app writes one in `paint/toolmodes`.

- **`ToolMode`** is a base class with a static definition (`name`, `uiname`, `icon`) and these members:
  - `keymap`, the mode's hotkeys.
  - `onPointerDown(event, editor, target)`, which decides which modal ToolOp to start.
  - `onHover(editor, target)` and `cursor(editor, target)`.
  - `drawOverlay(g, editor)`.
  - `buildHeader(row)` and `buildProperties(container)`, which build the mode's own controls.
- **A registry** holds the modes, and the `mode` enum is built from it. There is one instance of each mode for the app. A mode keeps no state about one editor.
- **`PaintMode`** starts `paint.stroke` on a press and draws the brush's outline at the pointer.
- **`ShapeMode`** reads `shapeTool`:
  - `SELECT`, press on a shape: start `shape.pick_drag`.
  - `SELECT`, press on empty canvas: start `shape.box_select`.
  - `RECT`, `ELLIPSE` and `LINE`: start `shape.create`.
- **A mode's controls exist only in that mode.** The canvas header and the Tool tab of the Properties editor are rebuilt when `tools.mode` changes.
- **The canvas editor owns one function, `pick(x, y)`,** that returns what is under a point: a shape and its id, or the canvas, or nothing. Hover and press both call it and hand the result to the mode.
- The mode base class and `PaintMode` are written in milestone 2, so milestone 5 adds a mode and does not move code.

### 4.8 Commands

Every row is a registered ToolOp. "Undo" says how the op undoes, or that it is not on the stack. Every op on the stack also restores the active layer and the selection, as 4.5 says.

| Toolpath                                         | What it does                                                                           | Undo                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- | -------------------------- |
| `app.new`, `app.open`                            | New file, open a file. Both empty the undo stack                                       | not on the stack           |
| `app.save`, `app.save_as`                        | Save to the known file, or ask for one                                                 | not on the stack           |
| `app.undo`, `app.redo`                           | Step the undo stack. Refused when there is nothing to step                             | not on the stack           |
| `paint.export_png`                               | Composite the visible layers and save a PNG                                            | not on the stack           |
| `layer.add(type)`                                | Add a raster or vector layer above the active one and make it active                   | removes it                 |
| `layer.delete`                                   | Delete the active layer. Refused for the last layer                                    | puts the layer back        |
| `layer.duplicate`                                | Copy the active layer above itself                                                     | removes the copy           |
| `layer.move(dir)`                                | Move the active layer up or down. Refused at the end of the list                       | moves it back              |
| `layer.set_active(id)`                           | Make a layer active                                                                    | restores the active layer  |
| `layer.clear`                                    | Empty the active layer                                                                 | tiles, or the shape list   |
| `paint.stroke`                                   | A brush stroke (modal)                                                                 | tiles                      |
| `brush.add`, `brush.delete`                      | Change the brush list                                                                  | not on the stack           |
| `brush.step_radius(dir)`                         | Make the active brush larger or smaller by a step                                      | not on the stack           |
| `toolmode.set(mode)`                             | Change the tool mode                                                                   | not on the stack           |
| `toolmode.set_shape_tool(tool)`                  | Change the shape tool                                                                  | not on the stack           |
| `shape.create`                                   | Drag out a new shape (modal preview), then runs `shape.add`                            | not on the stack           |
| `shape.add(type x1 y1 x2 y2)`                    | Add a shape to the active vector layer and select it                                   | removes it                 |
| `shape.pick_drag`                                | Press on a shape (modal preview), then runs `shape.select` or `shape.translate`        | not on the stack           |
| `shape.translate(ids dx dy)`                     | Move the named shapes, or the selection when no ids are given, and select them         | moves them back            |
| `shape.box_select`                               | Drag a rectangle (modal preview), then runs `shape.select`                             | not on the stack           |
| `shape.select(ids mode)`                         | Set, add to or toggle the selection. Makes the shapes' layer active first if it is not | restores the selection     |
| `shape.select_all`, `shape.select_none`          | Select every shape of the active layer, or none                                        | restores the selection     |
| `shape.delete`                                   | Delete the selected shapes                                                             | puts them back in place    |
| `shape.duplicate`                                | Copy the selected shapes, offset, and select the copies                                | removes the copies         |
| `shape.order(dir)`                               | Raise or lower the selected shapes by one place                                        | restores the order         |
| `shape.copy`, `shape.cut`                        | Put the selected shapes on the clipboard. Cut also deletes them                        | copy: none. cut: as delete |
| `shape.paste`                                    | Add the clipboard's shapes to the active vector layer and select them                  | removes them               |
| `view.pan`                                       | Drag the view (modal)                                                                  | not on the stack           |
| `view.zoom(dir)`, `view.fit`, `view.actual_size` | Change the zoom of one canvas                                                          | not on the stack           |

- **Refusals.** A shape command is refused when the active layer is not a vector layer, is hidden or is locked. A command that needs a selection is refused when nothing is selected. Each refusal has its own reason.
- **How a refusal is shown.** A menu already disables a refused row and shows the reason on it. A hotkey and a tool button do not: the hotkey logs a warning and the button leaves a rejected promise. Task L6 gives the library one place that reports a refusal, and the canvas's status line shows the last one.
- **Modal previews.** `shape.create`, `shape.pick_drag` and `shape.box_select` carry `UndoFlags.NO_UNDO`. Each changes only a preview held by the canvas editor, runs one undoable command on release and then ends, so one gesture leaves one entry on the undo stack. Escape and a system cancel end it with the preview removed and nothing run.
- **`shape.pick_drag` decides between a click and a drag.**
  - If the pointer is released within 4 CSS pixels of the press, it runs `shape.select` for the shape under the press, with Shift to toggle.
  - If the pointer moves further, it previews a move. The moved shapes are the selection when the pressed shape is in it, and the pressed shape alone when it is not. On release it runs `shape.translate` with their ids, which also makes them the selection.
  - No editor watches the pointer between press and release. The op does.
- **An id list cannot be written in a toolpath string.** A gesture builds `shape.select` or `shape.translate` as an object and fills its inputs. The hotkeys and menu rows use the forms without ids.
- **View commands act on one canvas,** the one the context returns. A hotkey reaches the canvas under the pointer, and a row of the main menu reaches the canvas the pointer was over last. This is how the library resolves an editor, and section 9 records it as a limit.
- **Clipboard.** Copy writes the shapes to the system clipboard as text with a marker at its start, and keeps a copy inside the app. Shapes can then be copied from one window of the app to another.
  - `shape.paste` is refused when the clipboard holds no shapes. Its `canRun` asks the system clipboard, whose read is asynchronous, so it returns a promise.
  - Where the system clipboard cannot be read, the copy inside the app is used.
  - **Two costs are accepted.** The library gives up its ordering guarantee for an op with an asynchronous `canRun`, so a paste followed at once by an undo may run in the other order. And a menu that holds Paste asks the clipboard when it opens. Read documentation/plans/menu-item-disabling.md for how a menu treats the promise.
  - Pasted shapes get new ids, kept for redo as 4.5 says.
- **The DOM stays out of the ops.** `paint.export_png` calls a function in `paint/render`, and the clipboard commands call a small module in `paint/core`. A test replaces either with a stub.
- **`app.undo` and `app.redo`** are library ToolOps (task L5). Their `exec` queues the step and does not await it, because the toolstack's lock is not reentrant.
- **The app keeps one list of its own ops** and registers them from it. A test walks the same list.

### 4.9 Hotkeys

Three places hold keys, and the library asks them in this order: the keymaps of the area under the pointer, then the screen's keymap.

| Where         | Keys                                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Screen        | Ctrl+Z undo, Ctrl+Shift+Z redo, Ctrl+O open, Ctrl+S save, Ctrl+Shift+S save as, Ctrl+Shift+N new raster layer                                                |
| Canvas editor | B paint mode, V shape mode, `=` zoom in, `-` zoom out, Home fit, 1 actual size                                                                               |
| Paint mode    | `[` and `]` brush radius                                                                                                                                     |
| Shape mode    | S, R, E and L for the four shape tools, Ctrl+A select all, Alt+A select none, Delete, Ctrl+D duplicate, Ctrl+C, Ctrl+X, Ctrl+V, arrow keys move by one pixel |

- **Key names come from the `keymap` table** in scripts/path-controller/util/simple_events.ts. The table has `=` and no `+`, and the digit 1 is `Key1`. Modifiers must match exactly.
- **New has no hotkey.** Chromium does not let a page take Ctrl+N.
- `CanvasEditor.getKeyMaps()` returns the active mode's keymap and then its own. **`LayersEditor.getKeyMaps()` returns the active mode's keymap as well,** so Delete and Ctrl+A work with the pointer over either editor.
- **Every binding is a toolpath string,** with arguments where needed, such as `"toolmode.set(mode='SHAPE')"`. An enum by name and a negative integer both parse. A number with a decimal point may not, so no hotkey string holds one.
- **A menu row finds its hotkey by comparing strings.** Each toolpath string that both a keymap and a menu use is written once, as a constant, and used in both.
- **A menu row shows a hotkey only when a live keymap binds it.** In paint mode the shape mode's keymap is not live, so the Edit menu's shape rows show no key then. That is correct, since the key would do nothing.
- **Milestone 1 checks that a matched hotkey stops the browser's own action** for Ctrl+S, Ctrl+O, Ctrl+D and Ctrl+A. Milestone 5 checks Alt+A in all three runtimes.
- **Space held down pans.** The canvas editor's `on_keydown` and `on_keyup` track the Space key, and a press while it is held starts `view.pan`. The middle button starts `view.pan` as well, and the wheel zooms about the pointer.
  - An area receives no key-up today. Task L7 adds it.
  - `view.pan` overrides `on_keydown` and `on_keyup`. The library's default would end it on the first repeat of Space.

### 4.10 Editors

- **Main menu.** Built with `Editor.registerAppMenu` from menu templates. Every row is a toolpath.
  - File: New, Open, Save, Save As, Export PNG.
  - Edit: Undo, Redo, Cut, Copy, Paste, Duplicate, Delete.
  - Select: All, None.
  - Layer: New Raster Layer, New Vector Layer, Duplicate, Delete, Move Up, Move Down, Clear.
  - View: Zoom In, Zoom Out, Fit, Actual Size.
- **Canvas** (`paint/editors/canvas`).
  - The header holds an undo button and a redo button, the mode switch as an enum drawn as a strip of icon buttons, and then the active mode's controls.
  - The body is one widget that owns a `<canvas>` element, and a status line with the zoom, the pointer's position in the document, and the reason for the last refusal.
  - Each instance has its own pan and zoom, saved with the screen. `copy()` copies them.
  - The widget's pointerdown listener only calls `pick` and hands the press to the mode. Everything after the press belongs to a modal ToolOp.
- **Properties** (`paint/editors/properties`). Two tabs.
  - **The Tool tab** follows the mode.
    - Paint mode shows the brush list with add and delete, and the active brush's type, radius, spacing, strength, colour and falloff curve.
    - Shape mode shows the defaults for a new shape, and the numbers and style of the active shape.
  - **The Document tab** shows the size, which cannot be edited, and the background colour.
- **Layers** (`paint/editors/layers`).
  - One row for each layer, top layer first, with a visibility toggle, a lock toggle, an icon for the layer's type and the name. Double-click renames.
  - A vector layer's row opens to show one row for each of its shapes.
  - The active layer is marked. Every selected shape is marked, so this editor and the canvas show the same selection. A click on a shape's row runs `shape.select`, with Shift to toggle.
  - Buttons for the layer commands, and an opacity slider for the active layer.
  - **The list is a widget written for the app.** The library's `ListBox` marks one row and selects on any click inside a row, and `TreeView` marks none. A purpose-built widget is smaller than changing either. Whether it moves into the library is decided after the app works.
- **Every editor writes `copy()`,** and saves what it needs with a `static STRUCT`.
- **Two canvases on one document** is a supported layout. A stroke in one appears in the other in the same frame.
- **The default layout** is built in one module, `paint/core/layout.ts`, called from the app's `makeScreen()` override: the menu bar on top, the canvas on the left at about three quarters of the width, and on the right the Properties editor above the Layers editor.
  - Split only after the screen's first `update()` has given the first area a size.
  - `splitArea` copies the whole area, so each new area arrives holding a canvas editor as well. The layout module removes the editors it did not ask for. If the library has no call that removes one editor from an area, adding it is library work.

### 4.11 Rendering

- **Canvas 2D.** The model's pixel arrays are the truth, because files, undo, blur and tests read them.
- **A cache canvas for each raster layer,** shared by every canvas editor and keyed by the layer's id. The cache copies a layer's dirty rectangle with `putImageData` when the layer's `revision` has moved, and clears the rectangle.
- **A view draws** a pattern for transparency, the background, each visible layer's cache with the layer's opacity, and each visible vector layer's shapes as paths, all under the view's transform. Then it draws the overlay: the selection, a preview and the mode's own drawing.
- **One `requestAnimationFrame` loop for the app** asks each live view to draw when a revision, the view or the overlay has changed.
- **Pixel ratio.** The backing store is the CSS size times the device pixel ratio. Smoothing is off when the zoom is above 1.
- **The view transform** is the library's `PanZoomTransform`.

### 4.12 Files

- **Format.** The library's `file.ts` layout with magic `PXPT`, extension `.pxpaint` and a version. Objects: the document and the tool settings. The screen layout is saved with them, so opening a file brings back its brushes and its layout.
- **Structs** are named with the prefix `paint.`. `layers` is `array(abstract(paint.Layer))`, `shapes` is `array(abstract(paint.Shape))`, and `pixels` is `arraybuffer(byte)`.
- **Load checks** that each raster layer's `pixels` has `width × height × 4` bytes, and refuses the file with a message if not.
- **After a load** the undo stack is emptied, the render caches are dropped and `api.notifyChange()` is called. Task L2 makes the library run `afterSTRUCT` and `on_fileload` on every load and forget editors of the screen it replaced.
- **`createNewFile` is written whole by the app.** The library's version does not work.
- **Save and Save As.** Save writes to the file the document came from or was last saved to, without a dialog. Save As always asks. Task L4 adds this to the library.
- **Export PNG** composites at the document's size, without the transparency pattern.
- **A file made by one runtime opens in the others.**

### 4.13 Look, theme and icons

- **Use the skill `frontend-design:frontend-design`** to set the visual direction: once at the start of milestone 1 for the app as a whole, again in milestone 3 for the Properties and Layers editors, and in milestone 6 for a last pass.
- **The direction is carried by path.ux's theme system.** `paint/core/theme.ts` holds `themeVars` and `theme` (documentation/theming.md). The app's own widgets read their colours and sizes with `getDefault`. There is no CSS framework.
- **Fonts** come from the system or are bundled in `paint/assets`. The app loads nothing from the network.
- **`paint/documentation/design.md`** records the direction in a page: the palette, the type, the spacing and the reasons.
- **Icons.** The app draws its own icons as SVG.
  - Try `IconManager.addCustomIcon` first (scripts/core/base/ui_icons.ts:287). It adds an icon by key and gives it a number from 1000 up.
  - If that does not serve icon buttons and enum strips at every size, compose one sheet at start-up from the library's default sheet and the app's tiles. The sheet stays 16 tiles wide, tiles 0 to 28 keep the library's meaning, and the app's tiles start at 32.
  - Milestone 1 settles which, and records it in section 9.
- **The tab widget.** The owner expects faults in its theming. Milestone 3 checks each state of a tab against the theme, fixes what it finds in the library, and lists each fault in section 9.

### 4.14 Folder layout

A guide, not a contract.

```text
paint/
  CLAUDE.md  package.json  tsconfig.json
  index.html  nwjs_app.html  electron_app.html  electron_app.cjs
  app.ts                 entry point, exports start()
  assets/                icons, fonts
  core/                  appstate, context, api_define, layout, theme, icons, clipboard
  model/                 document, layer, shape, toolsettings, brush
  brush/                 falloff, dabs, blur, tiles
  ops/                   one file for each group of commands, and the list of them
  toolmodes/             base, paint_mode, shape_mode
  render/                layer caches, the view's draw code, the frame loop, export
  editors/               canvas/, properties/, layers/, menu.ts
  documentation/         design.md
  artifacts/             ignored by git
```

- Unit tests live in `tests/paint/`, and Playwright specs in `playwright/paint/`.
- A source file that passes 35 KB is split.
