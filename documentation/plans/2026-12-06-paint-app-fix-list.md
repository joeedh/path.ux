# Paint app: the fix list (step 4.10)

The fixes that O8 of [stage 4](2026-12-05-paint-app-stage-4.md) asks for, from the [rules from the review](2026-12-06-paint-app-review-rules.md), step 4.4 and slice B. Revised after the pressure test and the coordinator's decisions of 2026-12-06. Date: 2026-12-06.

Sizes: S is under 20 lines, M under 100, L more. "Pins" are the `FAULT` tests that flip. Each group regenerates the four views in `tests/uxadapter/views/` (`paint.schema.txt`, `paint.findings.txt`, `paint.trace_findings.txt`, `paint.review_findings.txt`).

## Left out

- **About look**, which O8 leaves for a later pass whatever a rule says: U16, U17, U29 to U37 (U32 included), and U41 to U44 (U43 included). The pins of U32 and U43 stay.
- **No rule states a fix** for U8, U13, U15, U18, U19, U20, U22, U23, U26, U39, U40 or U45, so they are left as they are.
- **No rule states it**, left pinned for the owner: a zoom key on a canvas not yet drawn zooms about its corner (faults_pinned.spec.ts:242). The fix would be one line in `_viewCenter` (canvas_editor.ts:450-452).
- **Library faults, pinned and left to the owner:**
  - the screen's update pass that leaves the context on the last canvas;
  - the curve widget's two undo steps per drag;
  - the two macro faults;
  - the visibility toggle's missing `calcUndoMem`;
  - a `button-x` runs its `onclick` on a mouse click while it is disabled, for every button that does not follow `canRun` (F1);
  - `saveAppFile` sets and clears `saveRunning` with no notification (app_ops.ts:123-127);
  - a built number field writes each typed key after `realtime = false`, through two writers: the composite's handler, chosen in `init()` (ui_numsliders.ts:2029), and the inner textbox (ui_textbox.ts:72-74) until `updateTextBox` copies the outer `realtime` in. The smallest library change covers both: the handler tests `realtime` when called, and the inner textbox takes the outer value as `realtime` is set. Pinned in faults_pinned.spec.ts; F18 works around it with `typedOnEnter`;
  - a property copied as a tool's input carries the model's change callbacks (controller_ops.ts:148), and `DataPathSetOp.foldFrom` fires them with no `dataref` (controller_ops.ts:197). F27 makes the app's callback tolerate it;
  - an icon enum's button shows its item's name instead of the description it was given, because `checkenumImpl` (container_enum.ts) looks the description up by the key read as a number. A right fix uses the description only where one was given: `EnumProperty` fills every other one with a name made from the key (enum.ts:207), which would replace a name set by `.uiNames()`. Pinned in faults_pinned.spec.ts; F13 sets the text in the app.
- **Not a fault:** "a press on the active layer's row runs nothing" (faults_pinned.spec.ts:66). `_setActive` returns early on purpose (layer_list.ts:353-358), because `layer.set_active` on the active layer would push an undo step that does nothing. What the pin records is a gap of the model: the row family cannot declare its command. The pin should be renamed so that it no longer says FAULT, and it should keep asserting today's behaviour.

## The fixes

### Buttons follow their commands

**F1. `container.tool` disables its button from `canRun` (C5).** L. Fixes U1, U2, and the `controls-follow-commands` results on Clear, Duplicate, Delete Brush, Raise and Lower.

- **Which buttons follow.** Every `tool()` button whose class declares its own `canRun`. A class with none is never asked and no op is built for it. A call that passes its own `createCb` follows only with `followCanRun: true`, since that callback was written to run at a click.
- **The trigger.** The check hangs on the button's `update` through its `AfterAspect`, so `update.after` hooks keep working.
  - An enabled button asks again only when one of three things has changed since it last asked: `getPathNotifyGen()` (new, in a module the barrel does not reach), which moves on every `notifyPathChange`; `ToolStack.revision` (new), which moves on every push, fold, undo, redo, cancel, reset and load and when a modal tool starts or ends; and the toolstack on the context.
  - A button the follow holds disabled asks at every `update()`, so a write that notifies nobody (such as `saveRunning`) cannot leave it dead. While a late answer is out it is not asked again.
  - The pressure test was right that `canRunReads` cannot drive this: it is a debug proxy that returns object paths.
  - **What this misses:** only an enabled button whose command began to refuse after a raw write that notifies nobody. A click on it is refused as before. A `push()` or `length = 0` from outside the lock does not move `revision`.
- **The state.** A refusal sets `internalDisabled` and `refusalReason`. `disabled` is never set, so a consumer's own setting survives.
  - An answer that comes later: the button is disabled with no reason before the first answer, and keeps its last settled state during later checks. Every check moves a ticket, so an older late answer never lands over a newer one.
  - A `canRun` that throws is logged once, and the button is left enabled.
  - The button's own click handler drops a click while the button is disabled.
- **The op** is built anew at each check, by `api.createTool` from the full toolpath, or by the call's `createCb` when the call opted in.
- **Each kind of caller:**
  - **A plain `tool(path)` button**, and the xmlpage `<tool>` element, which calls it, get the default.
  - **`toolPanel`** passes its caller's `createCb` straight through. With none, its button follows and is asked about the tool defaults its fields edit now; with one, it does not follow.
  - **`dragbox`** forwards to `contents.tool`, so it behaves as a plain button.
- **The switch.** `Container.toolButtonsFollowCanRun` turns the behaviour off for a whole application; it is on by default and read when a button is built. The `followCanRun` option of a single `tool()` call overrides it. Both are documented in documentation/container.md.
- **Has to change with it:** specs that clicked a refused button to get its refusal (`uxmodel_review_sessions.spec.ts:118`, `layers.spec.ts:163`, `uxmodel_recorder_edges.spec.ts:139-150` and `uxmodel_snapshots.spec.ts:502`).
- The toolstack change is in the submodule. It is committed there first, on a branch of the same name, and the gitlink is bumped after; `pnpm run test:tracked` runs too.

**F2. A file with no layers or no brushes is repaired on load.** S.

- `readObjects` (appstate.ts:25-43) adds a default layer, or the default brushes, when a file has none, and repairs `tools.activeBrush`.
- `StepRadiusOp.canRun` and `exec` (brush_ops.ts:44-72) guard a missing brush.
- The next save writes the repair, so the load tells the user in one sentence, through the same notice as "File saved".
- Pins: the two load tests in tests/paint/faults_pinned.test.ts.
- `has-a-brush` is no longer broken by loading, so its `brokenByLoading` entry goes, and the two driven load states become checks of the repair.
- It needs nothing from F1 (`brush.step_radius` has no button), but it shares group 1.

### The status line

**F3. Every command attempt clears the refusal (U12).** M.

- **The seam.** `PaintAppState` replaces `this.toolstack` after `super()` with a `PaintToolStack` subclass. `ctx.toolstack` reads the field each time (simple/app.ts:107-108, 334), so no library change is needed.
  - The subclass overrides `execTool`, `execOrRedo`, `rerun`, `undo` and `redo` to clear `lastRefusal` and then call `super`.
  - Hotkeys, menu rows, buttons and `api.execTool` all reach `execTool`, as do the canvas presses.
  - A refusal is thrown inside `execTool` and reported after it, so a refused attempt shows its new reason.
- **`foldOrExec` is not overridden.** A bound control's edit is not a command the status line speaks of. Whether the rule counts a control's edit as having run is question 1.
- **Why this fix:** the review also allows a message tied to the moment it happened, which the rule would still fail.
- **The declaration.** `paintDeclarations.availability` passes the merged table through one map, which adds `lastRefusal` to every entry that declares `writes`. An entry with no `writes`, such as `app.undo()`, is left as it is.
  - This is what keeps `command-writes`, `conformance.writes`, `trace.declared-writes` and `paint.quiet-press.away` from reporting the write (the reviewer's scratch fix).
- **Pins:** U12.
- **What F3 leaves:**
  - A refusal's text stays on the status line after a control edit that runs no command. For example, after a refusal and then a drag of the radius slider, the line still reads "Nothing to undo.". The trace records the drag with `ran=false`, so `paint.refusal-clears` is `unverified` there.
  - Every command now declares `lastRefusal`, so `paint.quiet-press.away` excuses a change to it at a gesture press.

**F4. Every reason ends with a period (U14).** S.

- "Nothing to undo" and "Nothing to redo" are library text (app_ops.ts:336, 363). The app's `showRefusal` (appstate.ts:68-71) adds a period to a reason that lacks one.
- Pins: U14.

### Keys

**F5. The tool keys work over every area (U9).** M.

- One function, `rebuildScreenKeys(screen, mode)`, owns the app's part of the screen keymap. It removes what it added before and adds again, so a load or a mode switch never stacks entries. It replaces `bindScreenKeys` (appstate.ts:117-134).
- It holds Ctrl+Shift+N, B, V and the active mode's tool keys: `[` and `]` in paint mode, and S, R, E and L in shape mode. It runs on load and on every change of `tools.mode`. B and V leave the canvas's own keymap.
- The screen keymap is tried after the area's own, so nothing changes over the canvas or Layers.
- **Focus:** `checkForTextBox` (FrameManager.ts:2752) stops every keymap, the screen's included, while a text field has the focus, and an editing textbox holds a modal. Tab, F5, Ctrl+R and a field's own keys are unaffected.
- **Pins:** U9 over Properties, U9 over the menu bar.
- Whether a `route` rule with a scope counts a screen-keymap route is question 2.
- **Status: done** on `uxmodel-fix-keys` (paint/core/screen_keys.ts). Beyond the list:
  - The tool keys left the mode keymaps too, for each mode's `toolKeys`. Left in both, the screen's copy would be a dead binding over the canvas and Layers, where the mode keymap takes the chord first.
  - A change of mode is caught by a path watcher on `tools.mode` with `debounce: "immediate"`. Every writer notifies: the two toolmode ops, the header's mode buttons through `api.setValue`, a load and a new file.
  - **For the model:** the screen keymap now binds different keys in different states. The adapter reads it across the states as one keymap. A binding that is there in only some states takes the condition that a new declaration, `screenKeysWhen`, names for its chord. The adapter checks that this condition holds in exactly those states. `KeyBinding` gained `when` for this, which `keyCandidates` joins to the keymap's condition. Only the order within one chord decides which binding takes a key, so the read fails only where two states order a pair of one chord's bindings differently (review 29).
  - **With a menu open** a screen key runs as it does with none, as the library's Ctrl+Z always did: B, V and the tool keys run, and an inert key runs nothing. Review 58 first made the tool keys run nothing there, and that was reversed, since the model cannot say a menu is open. The menu's own keys are taken by the wrangler first and are unchanged. A focused text field still takes every key. All of it is pinned in screen_keys.spec.ts with the Edit menu open in either mode.
  - **What F5 leaves:** with the pointer on the menu, the menu stays open after every screen key, including V and `]`, which review 58 saw close it; that was not reproduced. Enter runs the row under the pointer and closes the menu, Escape closes it, and Left and Right open the next menu.

**F6. Over Layers, the canvas keymap applies too (U11).** S.

- `LayersEditor.getKeyMaps` returns the mode keymap, then the keymap of the canvas in use (F8). Pins: U11. Lands after F8.
- **Status: done** on `uxmodel-fix-keys`. With no canvas open the context's canvas is a closed editor (F8), so Layers returns the canvas keymap only for a canvas in `ctx.canvases` that its area shows. `ctx.canvases` keeps a canvas whose area has switched to another editor, but `ctx.canvas` no longer names it (review 58). The canvas keymap is named `paint_canvas.keymap`, so the model reads one keymap wherever it is returned. A key over Layers runs a `CanvasHotKey`, which marks its canvas in use; that is already the canvas in use unless none was, when it is the fallback canvas.

**F7. A key that an app keymap binds never reaches the browser (U10).** M.

- `rebuildScreenKeys` ends with one entry for each chord that any app keymap binds and that the screen keymap does not. The entry runs nothing, so the key counts as taken and is prevented (FrameManager.ts:2758-2760). Lands after F5.
- **How the model describes it.** Today the adapter raises an issue for a hotkey whose action is a callback (build_keys.ts:122-128), and `uxmodel_schema.spec.ts:445` asserts that there are none.
  - The adapter gains a declaration `inertKeys` (a keymap id and a chord, with a reason).
  - A `KeyBinding` gains an `inert` flag, meaning "taken, runs nothing".
  - build_keys.ts consults the declaration instead of raising the issue.
  - This is a change needed only for description.
- **Pins:** U10, and `paint.bound-keys-held` over Layers.
- **Status: done** on `uxmodel-fix-keys`. Beyond the list:
  - The inert entries are the same in every mode: one for each chord that the canvas keymap, a mode keymap or a mode's tool keys bind, less the screen's keys for every mode. In paint mode the inert `[` sits behind the real one and is never reached. Leaving it out there would make the inert entries differ by mode, and they would need conditions of their own.
  - The browser's own keys that no app keymap binds (Tab, F5, Ctrl+R, F12, Ctrl+Shift+I) still reach the browser. This is pinned in screen_keys.spec.ts.
- **What F7 leaves:** the inert arrow keys are prevented over Properties and the menu bar, so the arrow keys no longer scroll those panels (review 58). No fix.
- **How each rule reads an inert binding** (tests/uxmodel/inertKeys.test.ts):
  - It is never a route: the adapter adds routes only for bindings that name a command. So `every-command-is-visible`, the hotkey `route` rules and `paint.bound-keys-held` never count it.
  - Every static rule reads it exactly as a binding that runs code of its own (review 28). A first version left it out of consistent chords and of borrowed keys, and gave a wrong `proved` for Select All on the diagram app.
  - The trace check alone knows that it runs nothing. A key it took, with no command run, is checked and agrees; one that ran a command is a fault.
  - A binding that is inert and names a command is a model problem.
  - So `house.no-dead-bindings` finds the inert `=`, `-`, Home and `1` dead over the canvas and over Layers, where the canvas's keymap takes them first. Those eight results are waived (`KEY_WAIVERS` in uxmodel_rules.ts): the entries are there for Properties and the menu bar.

**F8. Which canvas a command acts on.** M. Fixes the wrong canvas in the app; the library fault stays pinned.

- The app keeps `canvasInUse`. It is set by:
  - a press on a canvas;
  - a wheel event the canvas handled (`onViewWheel`);
  - a key that the canvas's own keymap took;
  - a view command, which records the canvas it acted on.
- A hover alone does not set it.
- **A key the canvas took.** The canvas cannot see a key that a keymap took, but a keymap may hold the app's own `HotKey` subclass (`KeyMap<CTX, HK>`). The canvas keymap's `CanvasHotKey` sets `canvasInUse` to its editor before it runs, so a key keeps acting on the canvas under the pointer.
- **The context.** `PaintContext.canvas` (context.ts:87-89) returns `canvasInUse` while that editor is open and its area shows it, and otherwise `findEditor`. A menu command then acts on the canvas last used.
- This is the recorder's own "in use" (in_use.ts: a press, a handled wheel, a key its own keymap took), so the two agree.
- **Has to change with it:**
  - the declarations of the `canvas.*` terms, which now read the canvas in use;
  - the pin at faults_pinned.spec.ts:345 splits: the library half (`C.activeArea` after an update pass) stays, and the zoom half flips;
  - the `edge-wrong-canvas` and `in-use-layers` sessions must come out with no undeclared write.
- **Status: done** on `uxmodel-fix-keys`. Beyond the list:
  - the mode keymap a canvas returns is a per-canvas copy of `CanvasHotKey`s, because in_use.ts counts any keymap an area returns, the mode's included;
  - the press is caught in the capture phase on the whole editor, header and status line included, as in_use.ts counts them.
- **Where the app and in_use.ts differ:** review 58 found a fourth difference, now gone. `ctx.canvas` kept a canvas whose area had switched to another editor, which in_use.ts never counts, so View > Zoom In zoomed a canvas off screen. It is pinned in canvas_in_use.spec.ts. Three remain:
  - With the canvas in use closed, or replaced by a load, the recorder names no canvas in use and the app falls back to `findEditor`.
  - A view command run with no canvas in use marks the fallback canvas in the app only.
  - A wheel event that something else in a canvas editor prevents, outside the view, marks the canvas in the recorder only.

### Names, menus and commands

**F10. Distinct menu labels and one hotkey text (U3 labels, U4, U5).** S.

- The menu template (paint/editors/menu.ts) gives labels with `|Label` and hotkey text with the `::` suffix, which wins over the tool's (menu_ops.ts:101-121).
  - Labels: "Move Layer Up", "Move Layer Down", "Zoom In", "Zoom Out".
  - Hotkey text: Undo, Redo, Save, Save As, Open and New Raster Layer, written as "Ctrl+Shift+Z", and Actual Size as "1".
- The header's undo and redo buttons get their description set after `tool()`, which returns the button, so no library change is needed.
- **Pins:** U3 (labels), U4, U5.

**F11. Per-button tooltips (U3 tooltips; step 4.9's shared tooltips and missing hotkey).** S.

- After `tool()`, the Layers editor sets each button's description:
  - Up and Down: "Move the active layer up" / "down";
  - Raster and Vector: "Add a raster layer (Ctrl+Shift+N)" / "Add a vector layer".
- The shape panel does the same for Raise and Lower.
- Pins: U3's tooltip half.

**F12. Raise and Lower get Edit menu rows (U6).** S. Pins: U6.

**F13. The mode and tool buttons name their hotkeys (U7).** S.

- The pressure test is right that `toolmode.set` and `toolmode.set_shape_tool` have no icon and one description per class. `tool()` cannot take an icon per call, so it would draw text buttons with shared tooltips.
- Turning them into `tool()` buttons is not worth it. The fix keeps the enum buttons and gives each enum item a description that names its key (toolsettings.ts:91-96), such as "Paint (B)".
- The library's icon buttons do not show an item's description (see the library faults). After `prop()` builds each strip, the app copies every item's description from the property onto its button (`describeIconEnum`, button_text.ts). The shape tools' strip is rebuilt with each mode switch, and the call is made each time.
- **Pins:** U7.
- **Recommended against:** step 4.4's "buttons that run no command". F14 waives it instead.

**F14. Waivers for `every-command-is-visible`.** S. Each waiver goes in the rule set with its reason:

- `toolmode.set` (×2) and `toolmode.set_shape_tool` (×4): the header's selector writes the same term, and the language cannot relate a selector to a command (slice A section 5).
- `brush.step_radius(dir=±1)`: the radius slider makes the same change in a general form.
- `shape.translate(dx=±1)` and `shape.translate(dy=±1)`: a drag and the coordinate fields make the same change.
- `paint.stroke`, `shape.add`, `shape.select` and `shape.translate`: a gesture on the canvas is their route, and the rule has no word for it.

**F15. Shape edits are refused in paint mode (U21).** S.

- `canRun` and `requires` change together, through a helper beside `editableSelection` (shape_common.ts:23-24) that adds `tools.mode = SHAPE`. It covers cut, copy, duplicate, delete, select_all and `shape.order(±1)`.
- **Why this fix:** the rule chose refusal; showing the selection in paint mode would still fail it. Conformance reports a change to `canRun` or to `requires` made alone.
- **Pins:** U21.

### Undo steps

**F16. Selecting is not an undo step (U24; step 4.4's Select All with everything selected).** S.

- `shape.select`, `select_all`, `select_none` and `layer.set_active` get `UndoFlags.NO_UNDO`, and `UNDO_STACK` leaves their declared writes.
- `DocOp` saves and restores the selection around every edit, so undoing an edit still puts its selection back.
- **What a user loses:** Ctrl+Z no longer gets back a selection lost by a stray click.
- **Pins:** U24, and tests/paint/faults_pinned.test.ts:68.
- **Status: done** on `uxmodel-fix-undo`. Beyond the list:
  - A redo runs the edit again, and the library leaves the redo in place after a `NO_UNDO` tool (toolstack.ts:499). So a redo after a selection change would act on the new selection. `DocOp` now puts back the selection it began with before a redo too, and `StrokeOp`'s own redo does the same.
  - A bound control's edit is a library op, not a `DocOp`. `PaintToolStack` teaches such a step, as it is run, to keep what it began with in its own `undoPre` and to put it back in its own `undo` and `redo`.
    - These are the step's own phases, which run under the stack's lock. The first version read the head before taking the lock, so two undos queued together both found the same step and the second step's selection was never put back (review 59). Two queued undos and two queued redos are now tested.
  - tests/paint/undo_selection.test.ts proves it for each kind of edit, with a selection and an active layer changed between the edit and its undo and again before the redo. It also pins that the redo survives those changes.
  - The four ops keep their `DocOp` base and keep nothing to undo from.

**F17. Clear Layer on an empty layer refuses (step 4.4).** S.

- `layer.clear`'s `canRun` refuses with "The layer is already empty.", which needs a new host term, `activeLayer.isEmpty`.
- Pins: tests/paint/faults_pinned.test.ts:55.
- **Status: done** on `uxmodel-fix-undo`.
  - Each layer kind answers `isEmpty`. A vector layer has no shapes. Every pixel of a raster layer has alpha 0.
  - The raster answer scans the pixels once and caches the result against the pixel array and `revision`. Every pixel write marks the layer dirty, which raises `revision`, and a load replaces the array, so either one causes a new scan. A button following `canRun` therefore asks for one comparison per update.
  - `SHAPES` writes the term, and so does a stroke: its press, a dab and Escape.
  - The requires states that leave an empty active layer no longer list `layer.clear()`. A new state, "a painted raster layer", lists it.
  - The snapshots spec checks the term and Clear Layer together, on an empty and a painted raster layer and on an empty vector layer and one with shapes.
  - The notification test clears a painted layer, since an empty one now refuses.

**F18. A typed value is one step (U25).** S, with a choice to make.

- The pressure test is right: the slider copies its `realtime` into its textbox on every update (ui_numsliders.ts:2083-2087), and `NO_REALTIME` on the property stops the drag preview.
- **The fix tried first:** set the `realtime="false"` attribute on the composite `numslider-textbox-x` before it builds. The inner slider reads its own attribute and stays live, while the textbox commits on Enter or blur (:2033-2039). This is untested.
- **If it does not hold:** one typed value as one step costs the drag preview, and the coordinator chooses.
- **Fields:** the shape's x1 to y2, the shape's stroke width, `tools.strokeWidth`, and the layer's opacity.
- **Pins:** U25.
- **Status: done** on `uxmodel-fix-undo`, in the app, as review 59 found it could be.
  - The attribute alone did not hold. `Container.prop` ends with `self._add(ret); ret.checkInit();` (container_prop.ts:504-505), so `init()` has already wired `textbox.on_change = apply_textbox` (ui_numsliders.ts:2029-2031) by the time the app can set `realtime`.
  - `typedOnEnter` in paint/editors/typed_number.ts sets `realtime` false on the field and on its inner textbox, and clears the textbox's `on_change`. It narrows the widget to `SliderWithTextbox`, which `path.ux` exports with `_textbox` public. It throws if the widget is none, or has no inner slider or end handler, so a change in the library fails loudly. It goes when the library change described under the library faults lands.
  - Review 60: a second typed value folded into the first, because the commit goes through the inner slider with the same id and undo generation. The helper wraps the textbox's end handler, the only hook around the commit, and calls the slider's `undoBreakPoint()` before and after it.
  - Seven fields use it: the shape's x1 to y2 and stroke width, `tools.strokeWidth`, and the layer's opacity.
  - Review 62: typing 0.5 into opacity and pressing Enter left 4 steps, on `master` and on the branch. The brush's radius, spacing and strength leave none, being no undo steps (U27). The document's size is read-only.
  - playwright/paint/typed_values.spec.ts pins, for each field:
    - typing then Enter writes once, at Enter, as one step;
    - a blur while typing does the same;
    - Escape while typing writes nothing and leaves no step;
    - a drag keeps the model on the slider at a middle move and at the release, as one step;
    - two typed values are two steps, undone one at a time;
    - a typed value next to a drag, before it or after it, makes two steps;
    - Tab writes the value as one step, and a value that is no number writes nothing.
    - `tools.strokeWidth` is `noUndo` and leaves no step in any of these cases.
  - `paint.typed-value-steps` places each step by the path the recorder names, then by the field a key is typed into, then by the focus. typed_value_steps.spec.ts records honest sessions with no finding, and fields made to misbehave in the page with one.
  - Pinned, not fixed (owner's decision): a click on the canvas takes no focus, so a typed value stays in its field unwritten, and the next key, such as B, is typed into it. Only a click that rebuilds the panel commits.
  - The library fault stays pinned in faults_pinned.spec.ts on an opacity field the test builds in the Layers editor's place. The pin first checks that the field has no helper, then sets `realtime` false on it and finds a typed key written before Enter. A flip need not mean both writers are fixed, so check the helper against the library before removing it.

**F19. Brush settings undo alike (U27): waits for the owner.** Neither option is built.

- **None undoable:** the library's curve widget honours `noUndo`. This is preferred by the pressure test and the coordinator, and it is a library change.
- **All undoable:**
  - remove `.noUndo()` from brush.ts:86-107;
  - bind the panel to `tools.brushes[<id>].*`, so an undo lands on the brush it changed;
  - make `[` and `]` undoable;
  - make the brush text fields not realtime;
  - update `BRUSH_SETTING` and `COLOR` in `uxmodel_rules_custom.ts`, so the rules still test something.

  Undo would then interleave brush changes with strokes.

**F20. Adding and deleting a brush are undoable (U28).** M.

- `brush.add` and `brush.delete` lose `NO_UNDO` (brush_ops.ts:84, 114). Each gains:
  - `undoPre`, which keeps the brush and its index;
  - `undo`, which removes or re-inserts the brush and restores `tools.activeBrush`;
  - `calcUndoMem`.
- The brush id generator is restored on undo, so a redo makes the same id. `UNDO_STACK` joins their declared writes.
- **Why this fix:** the rule chose undo; a question before the removal would still fail it.
- **Pins:** U28 (static and session).
- **Status: done** on `uxmodel-fix-undo`.
  - `undoPre` keeps the active brush and the id generator. `exec` keeps the deleted brush as a copy that no list holds, together with its index. The undo inserts a fresh copy of that, so the op never holds a brush in the list.
  - A redo reads nothing from the state it finds (review 59). Choosing a brush is no undo step, so the active brush may differ at redo time.
    - A redone delete deletes the id its first run deleted.
    - An add's undo keeps a copy of the brush it removes, with any settings the user changed since, which are `noUndo`. The redo puts a copy of that back at the same index with the same id.
    - Both keep what they first began with, so a later undo restores the active brush the step began with.
  - `calcUndoMem` is 32 bytes, plus the kept brush's name and falloff curve while a brush is kept: a delete's after its run, an add's after its undo.
  - tests/paint/brush_undo.test.ts proves each point the list asks for, and both of review 59's reproductions. tests/paint/undo_all.test.ts now compares the brushes, the active brush and the id generator, counts a brush in the list as live, and chooses another brush between every undo and redo.
  - The requires states changed with it. Undoing everything now undoes the brush delete, so the state after it offers `brush.delete()`. The next state redoes twice, the delete and then the vector layer, so it means what it meant before.
  - An undo or redo of a brush step now changes the brush list and the active brush in any mode. The rule `paint.brush-kept-by-paint-mode` read that as the mode switch losing the brush. The rule claimed too much, and its fix lands before this one ("slotRestored: a declared write outside the mode clears the mark").
  - The brush an undo puts back is a new object with the same id and settings. Anything that held the old object no longer finds it in the list.

**F21. New in the brush list copies the active brush (U46).** S.

- `brush.add` copies type, radius, spacing, strength, color and falloff from the active brush, and keeps making the new brush active.
- Pins: U46.
- **Status: done** on `uxmodel-fix-undo`.
  - The new brush takes the active brush's settings through `Brush.copyTo`, so its color and curve are copies of its own. It is named for its type and its place in the list, as before.
  - `brush.add` loses its `type` input, since the type is now copied. Nothing in the app passed one: the button, the toolpath and the model all use `brush.add()`.
  - The unit test sets every copied setting on the active Blur brush before New and compares each one.

**F27. A shape field's fold reaches the shape.** S. Found by review 60; no U number.

- **Fault, on `master` too:** a drag on a shape's number field applied only its first move. Each later frame threw `TypeError: Cannot read properties of undefined (reading 'changed')` from `DataPathSetOp.foldFrom`.
- **Cause:** the op's `prop` input is a copy of the property (controller_ops.ts:148), which carries the shape struct's `.on("change", changed)` callback (shape.ts). `foldFrom` sets the copy's value (controller_ops.ts:197), the callback fires with no `dataref`, and it throws before `exec` runs.
- **Fix:** the callback skips a missing `dataref`. The `exec` that follows writes through the api, and the real property's callback reaches the shape. No other `.on("change", …)` in `paint/` exists.
- **Pins:** playwright/paint/shape_fields.spec.ts drags each shape number field and holds the model to the slider at a middle move and at the release, with one undo step and no console error. It fails on `master`.
- **Status: done** on `uxmodel-fix-undo`.

### Groups 6 to 8

F23 to F26 are in [the second part of the fix list](2026-12-06-paint-app-fix-list-2.md).

## Groups

Each group is a branch from `master`, reviewed and landed before the next starts:

1. **Buttons:** F1, F2. Flips U1, U2 and the two load pins; `controls-follow-commands` leaves the views.
2. **Status line:** F3, F4. Flips U12 and U14. F3's clearing lands with its `writes` map.
3. **Keys and canvas:** F5, F7, F8, F6, in that order. Flips U9 twice, U10, U11, and the zoom half of fault :345.
4. **Names and menus:** F10 to F15. Flips U3, U4, U5, U6, U7 and U21; `every-command-is-visible` leaves the views through F14.
5. **Undo:** F16, F17, F18, F20, F21, F27. Flips U24, U25, U28, U46 and the two empty-step pins.
6. **Unsaved:** F23, after group 2. Flips U38.
7. **Gestures:** F24, F25. Flips faults :108, :150 and :201, and the recorder pins.
8. **The layer row:** F26. Flips fault :83.

F19 waits for the owner.

## Changes the app needs only so that it can be described

- The map that adds `lastRefusal`, and later `doc.unsaved`, to every command's `writes` (F3, F23).
- The host terms `activeLayer.isEmpty` (F17) and `gestureBusy` (F24, F25).
- The adapter's `screenKeysWhen` declaration and the `when` of a key binding, for a screen keymap that changes with the mode (F5).
- The adapter's `inertKeys` declaration and the `inert` flag on a key binding (F7).
- The question popup declared as a scope (F23).
- The waivers of F14.

## Recommended against

- Menu rows for the nudges and the radius steps (F14): four rows that nobody looks for.
- A non-undoable visibility toggle (F16): it changes the picture, and no rule asks for it.
- Tool buttons for the mode and the shape tool (F13): no icon, and shared tooltips.

## Questions the code did not answer

1. Does the trace mark a bound control's edit as a command that ran? If it does, `paint.refusal-clears` expects F3 to clear the refusal in `foldOrExec` too, and the controls' writes would then need `lastRefusal`.
2. Does a `route` rule with a `scope` count a route in the screen keymap (F5, F6)? **Yes.** `checkRoute` keeps a route whose scope `model.reaches` from the rule's scope (check_routes.ts:225). `reaches` is true when the route's scope or a scope above it is the rule's scope or has the kind `header` (model.ts:623), and the adapter adds the `screen` scope as a header (build.ts:364). The hotkey is then judged from the rule's scope through `keyOrder`, which puts the screen keymap after that scope's own chain (keys.ts:49-51). So the route counts wherever no earlier keymap of the scope always takes the chord. The rules stand as written.
3. Does the `realtime` attribute on the composite slider keep the drag live (F18)? **Yes, and alone it does not stop typing from writing each key.** See F18.
4. Should the recorder carry a pointer id, so that a second pointer's moves are not read as moves of the running gesture (F24)?
