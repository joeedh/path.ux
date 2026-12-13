# Paint app stage 4: the acceptance checks carried out

- The results of the 15 checks in section 7 of [the checks](2026-12-05-paint-app-stage-4-checks.md), one section for each row.
- A check passes when the thing was done and its result written down, whichever way the result went.
- Tests named here are in `playwright/paint/` unless a path says otherwise. The new ones are in `uxmodel_acceptance.spec.ts`.
- A test with "planted" in its name changes the app inside the test page only, and its trace is left out of the views.

## 1. Menus built from data

- **Every menu row is in the schema with its command and arguments, read with no menu open: done before.** Test: `uxmodel_schema.spec.ts`, "the paint app's UX model holds what the app shows and its source says". The reader runs before any menu opens, and each menu's commands are compared.
- **The count matches one taken by opening each menu: done before.** Same test. The menu-row nodes equal the rows counted by opening each menu.

## 2. A brush kept across a mode switch

- **The slot rule holds on a trace that leaves the mode and comes back: done.**
  - Test: "row 2: a recorded leave and return holds the brush and the shape tool". The session picks the second brush, then presses V, E, B, V, B over the canvas.
  - Result: `paint.brush-kept-by-paint-mode` is `observed`, compared at 2 inputs. `paint.tool-kept-by-shape-mode` is `observed`, compared at 1 input, with 1 more that had nothing to compare with (the first V).
- **A test build that resets the slot on the switch makes it `violated`: done, for both slots.**
  - Test: "row 2, planted: a mode switch that resets the brush on entering its mode", and the same for the tool. The plant wraps `toolmode.set` in the page.
  - Result: `violated` at the first return in each (B for the brush, V for the tool). The second return compares with the reset value and holds.
- **Review 60's case: done, and it goes against the language.**
  - Test: "row 2, planted: the brush reset after an undo wrote it in shape mode (review 60)". The second brush is active before the session. The session runs New Brush, V, Ctrl+Z and B, with the brush reset planted. The undo puts the second brush back, and the test asserts that the return to paint mode then moves it to the first.
  - Result: `unverified`, with no input compared, though the brush changed. The undo's declared write of the owned slot ends the comparison, so the planted reset goes unseen. This is the gap that the review-rules document records for `own` (section 6).
  - Continuation: "row 2, planted: a later leave and return after review 60's case". The session starts from the first brush, with the reset planted, and runs New Brush, V, Ctrl+Z and B. It then clicks another brush's row and presses V and B with no undo between. Result: `violated` at that B. The gap covers only a return whose leave saw a declared write of the slot.

## 3. Raster and vector layers

- **One rule over raster layers and one over vector layers, each decided: done before.** Test: `uxmodel_snapshots.spec.ts`, "snapshots of the paint app, and the first run of slice A on them". Both are `proved`.
- **Deviation:** both rules are keyed on the host term `activeLayer.isVector`, not on the kinds. "No counterexample that is a layer of both kinds" holds only because `proved` has no counterexample.

## 4. Two canvases on one document

- **A snapshot holds zoom and pan for each canvas: done before.** The canvas instances declare zoom, panX, panY and spaceDown (`paint/uxmodel/declarations.ts`), and `tests/uxadapter/views/paint.schema.txt` lists them.
- **A trace of a view command names the canvas it changed, compared with the canvas whose pixels changed: done differently, not built.**
  - Test: `uxmodel_recorder.spec.ts`, "session (b): two canvases, a view command from the menu and from each canvas". Each record's instance and notifications are compared with what the test expects, and each canvas's zoom is read. Pixels are not compared.
  - A cheap way: hash each canvas element's pixels (`toDataURL`) before and after each view command in session (b), and compare the canvas whose hash moved with the record's instance. Not built.

## 5. Paste, whose `canRun` answers later

- **With a late clipboard, the snapshot's pending mark agrees with the row's `aria-disabled`: done before.** Test: `uxmodel_snapshots.spec.ts`, "snapshots of the paint app, and the first run of slice A on them". The row's attribute is read with no help from the adapter. It says "true" while the snapshot marks paste pending, and "false" once the menu's question settles.
- **A paste is not recorded settled before its shapes exist: done before.** Test: `uxmodel_recorder.spec.ts`, "session (c): a paste answered late, with another key at once". The paste is recorded unsettled, waiting on its answer.

## 6. A stroke that Escape cancels

- **The paint machine is decided by `machines-sound`: done before.** `tests/uxadapter/views/paint.findings.txt` holds `proved | house.machines-sound | canvas.paint`.
- **A recorded Escape is `observed` to restore the pixel hash: tried, and taken out again.**
  - The try added a host term, `activeLayer.pixelHash`. It read `rasterPixelHash` of the active raster layer's bytes at every read, and was declared written wherever `activeLayer.isEmpty` is: by the stroke, its dab and restore rows, `layer.clear`, and every command that changes the active layer.
  - The model took it with no problem. On the honest app a stroke cancelled by Escape was `observed` under `trace.restoring-rows`, and a session with undo, redo and a new layer gave no finding from the term.
  - The planted skip was `violated` at both Escapes, on the empty layer and on the painted one.
  - It was taken out because the page's read measured 15 to 32 ms a call. The try read it 4 times an input (68 reads over 17 inputs, 2,178 ms in all); those figures are from the try, which is not on the branch.
  - Review 65 timed the same hash in node at 1.6 to 3.3 ms, the first call included, and a plain sum at 0.3 ms. Node reaches the page's figures only with its optimising compiler off. The page's 15 ms is how the page runs the hash, not what the hash costs, and why the page runs it so is not established.
- **With today's terms: done.** Tests: "row 6, a stroke Escape cancels" and "row 6, planted: a cancel that skips the pixel restore". Each session has an Escape on the empty layer, a kept stroke, and an Escape on the painted layer.
  - Honest app: `trace.restoring-rows` is `observed` at 2 inputs.
  - Planted skip: `violated` only at the first Escape, through `activeLayer.isEmpty`. The second Escape leaves its pixels and passes unseen, since the undo stack is put back and the layer's `revision` is no term.
- **Difference from the check's wording:** the pixel hash is no term, so the check holds only where a cancel empties a layer.
- **Finding:** a cancel that leaves a painted layer's pixels changed is seen by no rule today.

## 7. A stroke marks the canvas on the press

- **`quiet-press` reports the stroke's press: done before.** Test: `uxmodel_review_sessions.spec.ts`, "D2: a stroke's press breaks quiet-press, and a waiver cannot name it". Both presses are reported.
- **D2's two ways out tried and compared: done before.** Same test. A waiver excuses one input of one trace and is stale elsewhere, so the rule was narrowed instead, into `paint.quiet-press.start` and `paint.quiet-press.away`.

## 8. Paint mode and shape mode

- **Each mode key pressed in the other mode: done, and recorded differently from the check's wording.**
  - Tests: "row 8: the mode keys pressed in paint mode over the canvas", and the same for the layers and for shape mode, four sessions in all.
  - Each session presses every binding that has a `when`, in both modes, with the pointer over the canvas or over a row of the Layers list. That is the screen keymap's `[`, `]`, S, R, E and L, and the 11 keys of the shape mode's keymap, so every condition is pressed on both sides.
  - In the other mode the record says the screen keymap took each key, with no command, and nothing ran. That is the inert binding F5 and F7 added. In its own mode each key is taken by its binding and runs its command, or refuses it.
  - Test: "row 8, planted: a shape mode key that runs its command in paint mode". In paint mode the page's inert binding of Ctrl+V is made to run `shape.paste()`. The same check the four tests use then names that key alone: the screen keymap took it with `shape.paste()`, which refused.
  - Taking the inert bindings out of `screen_keys.ts`, the mutation first given here, fails in `readApp` before any row 8 assertion, so it showed nothing.
- **Difference from the check's wording:** the check says "taken by nothing". Since F5 and F7 an inert binding of the screen keymap takes the key, and the record names it.
- **Seen on the way:** one session of about 180 inputs ended with inputs past the hundredth recorded unsettled, each waiting on a screen update pass. The recorder closes an input at its 3-second limit, so these were inputs closed unsettled, not a hang. Their count was not kept. Review 64 ran one session of 408 keys, more than twice the length, and every input settled. The tests use four sessions of about 18 inputs each.

## 9. Hotkeys in an editor, the screen and `on_keydown`

- **Space is in the model through the `on_keydown` stage: done before.** `uxmodel_schema.spec.ts`, "the paint app's UX model holds what the app shows and its source says" asserts the canvas chain's handler is `paint_canvas.on_keydown`. `uxmodel_recorder.spec.ts`, "session (a): keys, menu rows, tool buttons, widget edits and a key's release" records Space taken by that handler. Its release is no input.
- **U9 and U11 reported by a rule: done before.** The rules `paint.tool-keys-over-*` and `paint.canvas-keys-over-layers` reported them, and F5 and F6 fixed them. The pins are now `uxmodel_review_sessions.spec.ts`, "U9: the tool keys work over Properties (F5)" (and the same over the other editors) and "U11: over Layers every canvas key runs its command (F6)".

## 10. Shapes selected in two editors

- **`Selection` is claimed twice over one term: done before.** Test: `uxmodel_claims.spec.ts`, "…claims hold their bindings under the checker's static rules". Both claims bind `doc.selection`, and every binding is `proved`.
- **A selection made in the Layers list is recorded as the same change the canvas makes: done, and the change is the same.**
  - Test: "row 10: a shape selected in the Layers list and on the canvas is one change". Two sessions start from the same document. One clicks the shape's row in the Layers list; the other clicks the shape on the canvas with the select tool.
  - The change is the same in both: the command `shape.select`, the terms changed (`doc.selection`, `doc.activeShape` and `activeLayer.selectionAtTop`) with the same values, and the same paths notified. The notified paths are every path in both sessions, so their match proves little.
  - What took it differs. On the canvas the release is taken by `machine canvas.shape` and settles. In the Layers list a shape's row is no control of the model (it is in `undescribed`), so the click is no input. The trace holds only `other tool shape.select`, "started outside the dispatch of any input, by code", which had not settled when its record closed, as it was waiting on the command's answer.
  - Clicking the other shape's row fails the test.
- **Difference from the check's wording:** the two are the same change, but the Layers list's is recorded as a tool started by code, not as an input.

## 11. Brush settings bound to datapaths

- **Each bound widget is a control with its term: done before.** Test: `uxmodel_schema.spec.ts`, "the paint app's UX model holds what the app shows and its source says", which reads 15 writing nodes. Keyed members such as `doc.layers[n].opacity` are left out.
- **A slider drag is recorded as inputs that change only that term: done, with three differences from the wording.**
  - Tests: "row 11: a drag of the brush radius, a noUndo property, changes the radius alone", "row 11: a drag of a shape's x1, an undoable property, leaves one step", "row 11, planted: a radius drag that also writes the strength", and "row 11, planted: an x1 drag that also writes the brush radius".
  - A drag is one input, not several. The recorder holds a press on a control open until its release, so the drag is one `edit` input that the control takes.
  - Radius drag: it changes `tools.brush.radius` and `doc.unsaved`, which are what the model's node says it writes. `conformance.declared-change` is `observed`.
  - x1 drag: it changes `toolstack.cur` and `toolstack.length`, one undo step. A shape's x1 is a keyed member and no term, so the value itself is not in the record. Its node declares no writes, so `conformance.declared-change` is `unverified`: the two paths "changed, and the control … declares no writes, so nothing says what it may change".
  - Before review 64 this drag, and the review's planted one, read `observed`: the checker passed a control that declares no writes. It now leaves the doubt.
  - Planted x1 drag that also writes the radius: `unverified`, with `tools.brush.radius` among the paths named. It is not `violated`, because the node says nothing that the change contradicts.
  - Planted radius drag that also writes the strength: `violated`, naming `tools.brush.strength` against the control's declared writes.
  - Each session moves the pointer once before the drag. A drag that is the session's first input has no earlier state, and `declared-change` then says it compared nothing.
- **The falloff curve's drag: settled since [the curve editor plan](2026-12-13-curve-editor-datapath.md).**
  - Test: "row 11: a drag of the falloff curve is one input that settles, and changes what it declares".
  - The curve editor now starts its tools inside the press's dispatch, so the drag is one `edit` input taken by the falloff control. It changes `doc.unsaved` and `tools.brush.falloffText`, and `conformance.declared-change` is `observed`.
  - What follows is the record from before that plan.
  - The press is held, then the curve widget runs the library's `curve1d.bspline_add_point`, which the model does not declare. That tool is started by code outside any input, and the write comes through the falloff's debounce. The first two records do not settle.
  - `conformance.declared-change` is `unverified` three times, each asserted in full. Before input 2 and before input 3: "not compared, because the input before it … had not settled", waiting on the undeclared tool's timer and on the held press or the falloff's debounce. At input 2: `doc.unsaved` and three toolstack paths "changed in an input the language has no word for".

## 12. One command on a button, a menu row and a hotkey

- **The three routes of Undo, Redo and New Raster Layer are in the schema: done before.** Test: `uxmodel_snapshots.spec.ts`, "snapshots of the paint app, and the first run of slice A on them". Each command has a button, a hotkey and a menu route.
- **An `enabled` rule compares the three controls on a snapshot: done for two, not built for the third.**
  - Same test. `house.controls-follow-commands` compares the button and the menu row with the command's answer, and is `observed` both where Undo and Redo refuse and where they run. A hotkey is no control, so it is not in the comparison.
  - New Raster Layer refuses in no snapshot, so only its running side is seen.
  - A cheap way: press each hotkey in the snapshot's state and compare the trace's refusal with the command's answer. A snapshot where New Raster Layer refuses would need a planted `canRun` in the test page. Not built.

## 13. Tools drawn only in their mode

- **The controls absent from a paint mode snapshot are the ones a comparison of the two built pages finds only in shape mode: done before.** Test: `uxmodel_snapshots.spec.ts`, "snapshots of the paint app, and the first run of slice A on them". They are equal both ways. The Document tab page is left out, as a page that is not open.

## 14. The canvas's own pointer listeners

- **The lint reports each raw listener: done before.** `pathux/no-raw-input-listeners` is on for `paint/`. The plan counted 19 listeners; today the lint reports 17.
  - Eight more carry a `// raw-listener:` reason and are not reported. Five are the app's: the canvas's press, its capture listener for the canvas in use, the question's press note, and the layer row's double-click and the rename's outside press from F26. Three are the gesture probe's.
- **Each is covered by a declared surface or listed as not covered: done.**
  - Test: `tests/paint/raw_listeners.test.ts`, "each raw listener under paint/ is listed, covered or with the reason it is not". It runs the rule over `paint/` and keys each report by file, enclosing method and event, so a listener added or removed without the list changing fails it. Adding one to the canvas fails the test.
  - Five are covered and twelve are not. The table follows.

| Listener (file, method, event)               | Covered by, or why not                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `canvas_editor.ts` `_watchSpace` keyup       | covered: the `handlers` declaration for Space                          |
| `canvas_view.ts` constructor pointermove     | not covered: the hover cursor (`house.surfaces-declared`)              |
| `canvas_view.ts` constructor pointerleave    | not covered: the hover's end (the same)                                |
| `canvas_view.ts` constructor wheel           | not covered: the wheel zoom (the same)                                 |
| `canvas_view.ts` constructor contextmenu     | not covered: it keeps the browser's menu away (the same)               |
| `layer_list.ts` `_makeShapeRow` pointerenter | not covered: a hover colour, no input of the model                     |
| `layer_list.ts` `_makeShapeRow` pointerleave | not covered: the hover colour's end                                    |
| `layer_list.ts` `_makeShapeRow` click        | not covered: undescribed `item:Shape/*`                                |
| `layer_list.ts` `_makeDisclosure` click      | not covered: undescribed `disclosure:Layer/*`                          |
| `layer_list.ts` `_makeDisclosure` dblclick   | not covered: it keeps a double-click from the rename                   |
| `layer_list.ts` `_makeRow` pointerenter      | not covered: a hover colour, no input of the model                     |
| `layer_list.ts` `_makeRow` pointerleave      | not covered: the hover colour's end                                    |
| `layer_list.ts` `_makeRow` click             | covered: the family `item:Layer/*`                                     |
| `layer_list.ts` `_makeToggle` click          | covered: the families `visible:Layer/*` and `locked:Layer/*`           |
| `layer_list.ts` `_makeToggle` dblclick       | not covered: it keeps a double-click from the rename                   |
| `layer_list.ts` `_makeNameEditor` keydown    | covered: the family `name:Layer/*`, whose field takes Enter and Escape |
| `layer_list.ts` `_makeNameEditor` click      | not covered: it keeps a click in the field from the row                |

## 15. Shapes as press targets

- **A shape's measured size is in a snapshot: done before.** Test: `uxmodel_snapshots.spec.ts`, "snapshots of the paint app, and the first run of slice A on them". `extras.shapeTargets` holds each shape's press target, the smallest about 12 pixels across.
- **`min-target` decided for it: not done.** The same test asserts that `house.min-target` says nothing about shapes, as a shape is not a node (language gap J16).
  - A cheap way: a paint rule in `uxmodel_rules_custom.ts` reading `extras.shapeTargets` against the profile's 20-pixel minimum. It would say `violated` at 12 pixels. Not built.
