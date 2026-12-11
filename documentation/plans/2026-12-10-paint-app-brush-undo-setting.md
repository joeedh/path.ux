# Paint app: brush settings undo by a user setting (F19)

Status: **being built** on `uxmodel-brush-undo`; see section 8. Date: 2026-12-10.

The owner decided finding U27 on 2026-12-10: whether a brush's settings can be undone is a user setting. This plan is fix F19 of [the fix list](2026-12-06-paint-app-fix-list.md). It follows [stage 4](2026-12-05-paint-app-stage-4.md), whose rules about the checker still hold here.

## 1. The fault today

- A drag of a falloff curve point leaves undo steps. A change of name, type, radius, spacing, strength or colour leaves none. The `[` and `]` keys leave none.
- Every brush property carries `.noUndo()` (paint/model/brush.ts:86-107), the falloff too. The falloff's steps come from the curve widget, which runs its own tools and asks nothing (J53).
- The rule `paint.brush-settings-undo-alike` reports it as `violated` in the kept review view.

## 2. What the user gets

- One switch, "Undo brush changes", off by default.
  - **Off:** no change to a brush's settings leaves an undo step, the falloff included.
  - **On:** a change leaves a step. This covers the seven settings in the panel and the `[` and `]` keys. Section 3.3 lists the parts of the curve editor that the library cannot yet make a step.
- The switch is a check box at the bottom of the brush panel (Properties, Tool tab, paint mode). The app has no preferences window, and one more control is cheaper to describe in the model than a new popup (J69). Where it sits can change in the look-and-layout pass.
- The switch belongs to the user, not to the picture:
  - New and Open leave it alone, and it is not in the saved file.
  - It is kept between runs.
  - Flipping it is no undo step.
- Choosing a brush, and the rest of the tool settings (`tools.mode`, `tools.strokeWidth` and the like), stay as they are: no undo step in either position.
- **History that mixes the two positions is left as it falls.**
  - Steps already on the stack stay when the switch goes off, and Ctrl+Z still undoes them. An edit made after that, with the switch off, is overwritten by such an undo and is not brought back by a redo.
  - A held `]` or `[` makes one step for each repeat.

## 3. Design

### 3.1 The setting

- A new class `UserSettings` in paint/core/settings.ts with one field, `brushUndo = false`.
- `PaintAppState` holds one, and the context exposes it as the datapath `settings.brushUndo`, a boolean with `.noUndo()`. Run `pnpm run gen:paths:paint` after it.
- **Kept between runs** in `localStorage` under the key `paint.settings`, as JSON.
  - Read once at start. Anything that is not an object with a boolean `brushUndo` gives the default.
  - Written when the value changes.
  - **The store is passed in.** `PaintAppState` takes it as an argument and keeps the setting in memory when given none. Only paint/app.ts passes the real `localStorage`. The unit tests run under happy-dom, where `localStorage` lasts for a whole test file, so a state that reached for it by itself would leak the switch from one test to the next.
  - Playwright gives each test a fresh context, so the browser tests start with the switch off.
  - NW.js and Electron have `localStorage` too. The builder checks one of them, or says it was not checked.
- The first user setting makes this mechanism. It is the app's, not the library's.

### 3.2 The widgets

- The seven brush properties lose `.noUndo()`. Whether a widget's write is a step is then the widget's own `useDataPathUndo`, which the library reads at every write (ui_base_datapath.ts:262-309).
- **The brush fields sit in their own container**, apart from the brush list and from the check box.
  - It is built with `setUndo(settings.brushUndo)`, and `Container.prop` copies that to each widget it builds (container_prop.ts:53).
  - It is **built again** when the switch flips and when `tools.activeBrush` changes. That covers an undo or a redo of `brush.add` and `brush.delete`.
  - Setting the flag again on built widgets does not work: a slider's inner slider and text box hold their own copies (ui.ts:829), and they are the ones that write.
  - The list and the check box are outside it, so a click on either does not destroy the control that is handling the click.
- **The fields bind by id**: `tools.brushes[<id>].radius`, not `tools.brush.radius`.
  - A `DataPathSetOp` and the curve's tools keep a path and resolve it again at undo time. Through the active brush, an undo would land on whichever brush is active then, and choosing a brush is no undo step.
  - This is the rule the app already has for layers and shapes (paint/CLAUDE.md, Undo).
  - A value typed and not yet committed when the fields are rebuilt is written to the brush it was typed for or dropped. It never reaches another brush. A browser test shows which.
  - A change is notified by path string (pathwatch.ts:213-219). Whatever writes a brush setting outside a widget, such as the keys, notifies both spellings.
- **A brush never shares an object with an op or a widget.** The library assigns a colour or a curve by reference (controller_abstract.ts:495), so an undoable write would make the brush's colour the op's own stored value, and a later edit in place would change what a redo restores. `Brush` takes a colour and a falloff by copying them in. A test edits, edits again, and then undoes and redoes both.
- **One edit is one step** when the switch is on:
  - a slider drag is one step (ui_numsliders.ts:764);
  - a typed value is one step, written at Enter or blur. The number fields use `typedOnEnter`, and the name field its equal for a text box, because a realtime field writes each key as its own step (J63);
  - **steps fold where the library sets no break** (ui_base_datapath.ts:37): two picks in the type list, two renames, two clicks on a slider's arrows, and a hue drag after any other colour drag each fold into one step. Where the app can reach `undoBreakPoint()` on the widget through its public surface, it breaks after each commit. Where it cannot, the fold is pinned as a fault of the library and listed for the owner.
- With the switch off the same fields write directly, as today. Typed values then also wait for Enter, which is how `tools.strokeWidth` already behaves.

### 3.3 The falloff curve (library change)

- **Fault (J53):** the B-spline editor in scripts/path-controller/curve/curve1d_bspline.ts runs `curve1d.bspline_add_point`, `bspline_select_point`, `bspline_delete_point`, `bspline_load_template`, `reset_bspline` and `transform_bspline`. Each pushes an undo step whatever the property or its container says.
- **The signal.** The curve widget's own `useDataPathUndo` cannot be it: the widget sets it false in its constructor and again in `init()` (ui_curvewidget.ts:37, 218), after `Container.prop` has set it. The widget gains a field of its own that `Container.prop` sets from the same value (the container's flag, and the property having no `.noUndo()`), that `init()` leaves alone, and that is true by default.
- **The fix.** The widget hands that value to the editor, since `path-controller` cannot import UI classes. Where it is false, the editor builds each tool with `api.createTool`, sets `UndoFlags.NO_UNDO` on the instance and then runs it. The toolstack reads the instance's flag (toolstack.ts:413-420), for the modal transform too.
- **Who else sees a change:** only an app that binds a curve whose property has `.noUndo()`, or that sits under a container with `noUndo()`. Its curve tools stop leaving steps, which is what it asked for. Every other app is as before.
- **Escape must still restore a drag.** A cancelled tool with `NO_UNDO` is not undone by the stack (toolstack.ts:557-559), and `undoPre` runs only for a pushed step. Today Escape works only because the step is pushed and then undone. The transform tool takes its own copy when the drag starts and puts it back on a cancel, in both positions, with a test for each.
- **Not fixed here, pinned and listed for the owner.** These parts of the curve editor write the curve in place and can never be a step, because the widget hands the model its own object back and the undoable write then sees no change (ui_curvewidget.ts:57-61, ui_base_datapath.ts:31):
  - the "Degree" slider and the "Interpolating" check;
  - the curve type list, and the parameters of the other curve types;
  - the X and Delete keys over the curve, which remove a point with no tool;
  - the zoom buttons, and the range and clip controls.
  - With the switch on each of these changes the falloff and leaves no step. That is a true fault of the on position. A pinned test shows the rule of section 4 reporting it for one of them.
  - Making them steps means the curve widget writing by copy through an undoable tool. That changes what every app with a curve sees at Ctrl+Z, so it is the owner's decision.
- **Also not fixed here:** one drag of a curve point leaves two steps (J49), and a click that only selects a point runs a tool, which marks the picture as edited.

### 3.4 The keys

- `brush.step_radius` gains `undoPre`, `undo` and `calcUndoMem`. It keeps the brush's id and the old radius, never the brush.
- Its tooldef loses `NO_UNDO`. The instance takes `NO_UNDO` when the switch is off.
  - `static invoke` is not enough: it runs only for a tool made from a toolpath string, and a tool made with `new` skips it.
  - The toolstack calls the tool's `historyPreflight(ctx, "exec")` just before it reads the undo flag (toolstack.ts:494-499), on every route. The builder sets the flag there if a tool may override it, and otherwise proposes the smallest library hook and stops for the coordinator.
  - A test runs the tool by hotkey, by string and by `new`, in each position.
- `UNDO_STACK` joins its declared writes.

### 3.5 Unsaved work

- A panel field with the switch off runs no tool, and `doc.unsaved` follows the tool settings' fingerprint, as today.
- With the switch on an edit runs a tool, and the tool marks the picture edited. Undoing it leaves the mark, as undoing a stroke does. New then asks, which is safe.
- The curve's tools run in both positions, so a falloff edit marks the picture edited in both.
- One test for each position.

### 3.6 Adding and deleting a brush

- `brush.add` and `brush.delete` keep copies of a brush (F20). The pressure test read these orders and found that they work as the ops are written. tests/paint/brush_undo.test.ts gains a case for each, with the switch on:
  - add, edit, undo twice, redo twice: the brush is back with the edit;
  - edit, delete, undo twice: the brush is back with the value from before the edit;
  - edit brush A, choose brush B, undo: A's value goes back and B's does not change.
- New and Open reset the undo stack (file.ts:88, 205), so no step outlives the brushes it names.
- tests/paint/undo_all.test.ts compares every brush's settings already. It gains a case for a setting edit and for `brush.step_radius` with the switch on.

## 4. The model

The model must describe the app truthfully in both positions. No rule may report `violated` on the honest app in either, and nothing that can no longer be decided may fall silent.

- **A term** `settings.brushUndo`, and a node for the check box that writes it. The adapter adds `doc.unsaved` to every writing node, the check box too, and node writes mean "may change", so that is harmless.
- **Terms for colour and falloff.** Neither has a term today, so no rule can see either change. Each gets a read-only datapath that gives the value as text, bound as a term. It is a change the app needs only so that it can be described. If a read proves too slow, the builder says so with figures, and edits of the two are reported `unverified` with that reason.
- **The brush fields' nodes change id**, since their paths now carry an id. The adapter calls a control on a keyed path unfit and gives it no writes (build_controls.ts:117-126).
  - The model declares their writes by hand, which overrides "unfit" (build_controls.ts:94-108): the field's own `tools.brush.*` term, `doc.unsaved`, and the undo stack's terms. The radius also writes `brushAtLargest` and `brushAtSmallest`. The panel shows the active brush only, so the `tools.brush.*` view is the right term.
  - The undo stack is declared for both positions, because the language has no writes that depend on a term. `conformance.declared-change` then cannot report a step left with the switch off. The custom rule below does. This is the first real case of J81.
  - **A hand-declared write for a node that does not exist fails silently** today. A test checks that every node named in `controlWrites` is built.
- **The custom rule** `paint.brush-settings-undo-alike` is restated over state, not over which control took an input.
  - At each settled input where one of the seven brush terms changed, `toolstack.cur` moved forward exactly when `settings.brushUndo` was true before the input.
  - It leaves out an input that ran undo or redo, one where `tools.activeBrush` changed, and one that ran a command other than `brush.step_radius`. Those change the terms for other reasons.
  - Judging by state is what makes it right for an edit that commits on another input than its press: a pick in a popup list, a colour chosen in the picker's popup (which the model cannot describe, J69), a value committed by Enter or by a blur. A press that only gives focus changes no term and is not judged.
  - An unsettled input where a brush term changed is `unverified` and named. Today's rule skips it without a word. A missing `toolstack.cur` is `unverified` too. Today it reads as "no step".
- **`brush.step_radius` is undoable or not by the setting**, and the adapter reads a command's undoability from its tooldef alone (commands.ts:43). No rule of the checker reads it for this command. The model leaves it unstated for this command, which the language allows, so that no kept view says something false in one position.
- **The adapter's side table** of write modes records a widget's flag when the controls are read. It describes the position the switch had then, and a note in the view says so.
- **Sessions:** the review session for U27 is recorded in both positions. The kept review view loses its `violated` line for U27 and gains an `observed` one. Every other change in a kept view is listed in the builder's report.
- **Whatever named the old ids must still match something.** A pattern that matches nothing reports nothing, which is a silence.
  - `BRUSH_SETTING` and `COLOR` (U32) in playwright/paint/uxmodel_rules_custom.ts. `BRUSH_SETTINGS` (U46) names terms and needs no change.
  - The presence list, the note on tools run by widgets and the hand-declared writes in paint/uxmodel/declarations.ts.
  - The `held` pattern of the U27 session.

## 5. Tests that change

- playwright/paint/uxmodel_review_sessions.spec.ts: "FAULT U27" becomes two tests, one for each position. The J49 pin turns the switch on first.
- playwright/paint/uxmodel_acceptance.spec.ts rows that drag the radius or the falloff.
- uxmodel_schema.spec.ts: `BRUSH_VIEW`, `WRITES`, `WRITE_MODES` and `DRIVERS`. Driving the check box changes the switch for the rest of that test's page, so it is driven last or put back.
- uxmodel_recorder.spec.ts (`key ]`), uxmodel_recorder_edges.spec.ts, uxmodel_read_unchanged.spec.ts, uxmodel_snapshots.spec.ts and layers.spec.ts, each of which names `tools.brush.radius` in a selector.
- uxmodel_writes.spec.ts and its kept view, where `brush.step_radius` gains the undo stack's terms.
- playwright/paint/typed_values.spec.ts gains the brush fields in both positions.
- tests/paint/stroke.test.ts ("stays off the undo stack"), brush_undo.test.ts, undo_all.test.ts, unsaved.test.ts, unsaved_open.test.ts and notification.test.ts, where each reads a brush path.
- New: a unit test of `UserSettings` (default, a round trip through the store, bad stored data), and a browser test that the switch survives a reload and that New and Open leave it alone.
- New in the library's suite: the curve tools with the flag off and on, and Escape during a point drag in each.

## 6. Not in this plan

- The parts of the curve editor listed in section 3.3, J49 and J63.
- A preferences window.
- Making the choice of a brush undoable.
- paint/CLAUDE.md says that datapaths under `tools` carry `.noUndo()`. After this change a brush's settings do not. The file is the owner's, so the coordinator asks before it changes.

## 7. The pressure test

A fresh agent read the draft against the code on 2026-12-10. What it changed:

- **The curve's signal was wrong.** The draft keyed the fix on the widget's `useDataPathUndo`, which is always false after the first update. The falloff would never have been a step, and every other app would have lost its curve undo.
- **A flip did not reach the writing widgets.** The draft set the flag again on built widgets. The fields are now rebuilt.
- **Escape would have stopped restoring a curve drag** with the switch off.
- **Most of the curve editor can never be a step** by a flag alone. The draft named two controls, and the code has seven routes. They are now out of scope and pinned.
- **The restated rule would have reported `violated` on an honest app**, for every edit that commits on another input than its press. It is now stated over state.
- **`static invoke` does not run on every route**, and the model would have called the keys undoable in both positions.
- **Steps fold** for several kinds of widget, so "one edit is one step" was not true as written.
- **The radius field's writes lacked** the two terms for the largest and smallest brush.
- Also added: copying a colour and a falloff into a brush, notifying both spellings of a path, the store passed in, the check for hand-declared writes, and the files of section 5 that the draft missed.

Not checked by the pressure test: any browser run, `localStorage` under NW.js or Electron, and whether a removed field still commits a typed value.

## 8. Order of work and status

Each step is one or more commits that pass typecheck, the unit tests and lint. A fresh agent reviews the branch before it lands.

- [x] 1. The library: the curve's tools follow the new field, and the transform restores on Escape, with tests.
  - The field is `Curve1DWidget.toolUndo`. The widget passes a getter to `makeGUI`, so the editor reads it at each run, and every tool goes through `BSplineCurve.runTool`.
  - Escape reaches the transform through `ToolOp.on_keydown`, which calls `modalEnd(true)` and not the op's `finish`. The copy is put back in `modalEnd`.
  - tests/curveToolUndo.test.ts. Each part was removed in turn and a test failed. The barrel's 619 names are unchanged.
- [x] 2. `UserSettings`, its store and its datapath, with tests.
  - paint/core/settings.ts and tests/paint/settings.test.ts. A store that throws keeps the setting for the run, with a warning.
- [x] 3. `Brush` copies a colour and a falloff in; the terms for both.
  - `color` and `falloff` are accessors over private objects that a set loads into. The read-only datapaths are `colorText` and `falloffText` on the brush struct; the model binds them in step 7.
- [x] 4. The panel: the fields' container, binding by id, the check box, typed values, breaks between steps.
  - paint/toolmodes/paint_mode.ts builds the fields again when the key `<brush id>:<switch>` changes. `textOnEnter` in paint/editors/typed_number.ts is the name field's helper.
  - **The plan was wrong about the type list.** Two picks do not fold, because a press on the list breaks the run itself (ui_button.ts:58). A break added for it was taken out, since the tests passed without it.
  - Two renames do fold without a break; `textOnEnter` breaks before and after each commit. The library's text box also writes at Escape unless `revertOnAbort` is set, so the helper sets it.
  - Pinned as library faults: two arrow clicks fold (J85), a hue drag folds into the colour drag before it (J86), and the Interpolating check changes the falloff with no step (J87).
  - **A typed value not yet committed is written to the brush it was typed for**, in each case tried: a click on another brush, a click on the switch, and a choice of brush made with the focus still in the field. playwright/paint/brush_undo.spec.ts holds all three.
  - `falloffText` leaves out each point's `startco`, which a press writes without changing the curve.
  - **`localStorage` under Electron:** the switch survived a reload and a restart. NW.js was not checked.
  - playwright/paint/typed_values.spec.ts runs its nine field tests on the three brush number fields in both positions.
- [x] 5. `brush.step_radius` undoable by the setting.
  - **A tool may set its instance flag in `historyPreflight(ctx, "exec")`.** Every push goes through the toolstack's `_execTool`, which calls it just before it reads the flag (toolstack.ts:494-498): `execTool`, `foldOrExec` when it does not fold, and both branches of `execOrRedo`. No library hook was needed. tests/paint/stroke.test.ts runs the tool by a hotkey, by a string and by `new`, in each position.
  - The op keeps the id of the brush its first run stepped and acts on it at undo and redo, and `canRun` reads that brush too. A redo is `undoPre` and `exec` again, so the first run's id is kept with `??=`.
  - The run and the undo notify `tools.brush.radius` and `tools.brushes[<id>].radius`.
- [x] 6. Brush add and delete, undo-all and unsaved work, in both positions.
  - tests/paint/brush_undo.test.ts holds the three orders of section 3.6, which pass with the ops as they are.
  - tests/paint/undo_all.test.ts edits the radius, the name, the colour and the falloff twice each, edits the brush in place, chooses another brush, then undoes and redoes both. Without the copying of section 3.2 the colour and falloff cases fail.
  - **`brush.step_radius` marks the picture edited in both positions**, since any tool run does, as it did before. tests/paint/unsaved.test.ts says so, with a case for a field edit with the switch on.
  - stroke.test.ts, unsaved_open.test.ts and notification.test.ts needed no change: the paths they read through `tools.brush` still resolve.
- [ ] 7. The model: the terms, the nodes' writes, the restated rule, the sessions and the kept views.
- [ ] 8. Review by a fresh agent, fixes, and landing.
