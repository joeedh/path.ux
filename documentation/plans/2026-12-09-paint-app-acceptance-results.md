# Paint app stage 4: the acceptance checks carried out

- The results of the 15 checks in section 7 of [the checks](2026-12-05-paint-app-stage-4-checks.md), one section for each row.
- A check passes when the thing was done and its result written down, whichever way the result went.
- Tests named here are in `playwright/paint/` unless a path says otherwise. The new ones are in `uxmodel_acceptance.spec.ts`.
- A test with "planted" in its name changes the app inside the test page only, and its trace is left out of the views.

## 2. A brush kept across a mode switch

- **The slot rule holds on a trace that leaves the mode and comes back: done.**
  - Test: "row 2: a recorded leave and return holds the brush and the shape tool". The session picks the second brush, then presses V, E, B, V, B over the canvas.
  - Result: `paint.brush-kept-by-paint-mode` is `observed`, compared at 2 inputs. `paint.tool-kept-by-shape-mode` is `observed`, compared at 1 input, with 1 more that had nothing to compare with (the first V).
- **A test build that resets the slot on the switch makes it `violated`: done, for both slots.**
  - Test: "row 2, planted: a mode switch that resets the brush on entering its mode", and the same for the tool. The plant wraps `toolmode.set` in the page.
  - Result: `violated` at the first return in each (B for the brush, V for the tool). The second return compares with the reset value and holds.
- **Review 60's case: done, and it goes against the language.**
  - Test: "row 2, planted: the brush reset after an undo wrote it in shape mode (review 60)". The session runs New Brush, V, Ctrl+Z and B, with the brush reset planted.
  - Result: `unverified`, with no input compared. The undo's declared write of the owned slot ends the comparison, so the planted reset goes unseen. This is the gap that the review-rules document records for `own` (section 6).

## 6. A stroke that Escape cancels

- **The paint machine is decided by `machines-sound`: done before.** `tests/uxadapter/views/paint.findings.txt` holds `proved | house.machines-sound | canvas.paint`.
- **A recorded Escape is `observed` to restore the pixel hash: tried, and taken out again.**
  - The try added a host term, `activeLayer.pixelHash`. It read `rasterPixelHash` of the active raster layer's bytes at every read, and was declared written wherever `activeLayer.isEmpty` is: by the stroke, its dab and restore rows, `layer.clear`, and every command that changes the active layer.
  - The model took it with no problem. On the honest app a stroke cancelled by Escape was `observed` under `trace.restoring-rows`, and a session with undo, redo and a new layer gave no finding from the term.
  - The planted skip was `violated` at both Escapes, on the empty layer and on the painted one.
  - **The cost is why it came out.** The layer is 1024 × 768, which is 3,145,728 bytes. One read took about 32 ms, and the recorder read it 4 times an input (68 reads over 17 inputs, 2,178 ms in all). That is about 128 ms an input, against a limit of a few milliseconds.
  - Making pixels a term would need a hash kept up to date as pixels are written, which a restore must recompute rather than put back from a counter. Nothing of the kind was built.
- **With today's terms: done.** Tests: "row 6, a stroke Escape cancels" and "row 6, planted: a cancel that skips the pixel restore". Each session has an Escape on the empty layer, a kept stroke, and an Escape on the painted layer.
  - Honest app: `trace.restoring-rows` is `observed` at 2 inputs.
  - Planted skip: `violated` only at the first Escape, through `activeLayer.isEmpty`. The second Escape leaves its pixels and passes unseen, since the undo stack is put back and the layer's `revision` is no term.
- **Difference from the check's wording:** the pixel hash is no term, so the check holds only where a cancel empties a layer.

## 8. Paint mode and shape mode

- **Each mode key pressed in the other mode: done, and recorded differently from the check's wording.**
  - Tests: "row 8: the mode keys pressed in paint mode over the canvas", and the same for the layers and for shape mode, four sessions in all.
  - Each session presses every binding that has a `when`, in both modes, with the pointer over the canvas or over a row of the Layers list. That is the screen keymap's `[`, `]`, S, R, E and L, and the 11 keys of the shape mode's keymap, so every condition is pressed on both sides.
  - In the other mode the record says the screen keymap took each key, with no command, and nothing ran. That is the inert binding F5 and F7 added. In its own mode each key is taken by its binding and runs its command, or refuses it.
  - Taking the inert bindings out of `screen_keys.ts` fails all four tests.
- **Difference from the check's wording:** the check says "taken by nothing". Since F5 and F7 an inert binding of the screen keymap takes the key, and the record names it.
- **Seen on the way:** one session of about 180 inputs stalled at random inputs past the hundredth. The record waited on a screen update pass that began and never ended. Four sessions of about 18 inputs each settle every time. This was not looked into further.

## 10. Shapes selected in two editors

- **`Selection` is claimed twice over one term: done before.** Test: `uxmodel_claims.spec.ts`, "…claims hold their bindings under the checker's static rules". Both claims bind `doc.selection`, and every binding is `proved`.
- **A selection made in the Layers list is recorded as the same change the canvas makes: done, and the change is the same.**
  - Test: "row 10: a shape selected in the Layers list and on the canvas is one change". Two sessions start from the same document. One clicks the shape's row in the Layers list; the other clicks the shape on the canvas with the select tool.
  - The change is the same in both: the command `shape.select`, the terms changed (`doc.selection`, `doc.activeShape` and `activeLayer.selectionAtTop`) with the same values, and the same paths notified.
  - What took it differs. On the canvas the release is taken by `machine canvas.shape` and settles. In the Layers list a shape's row is no control of the model (it is in `undescribed`), so the click is no input. The trace holds only `other tool shape.select`, "started outside the dispatch of any input, by code", which had not settled when its record closed, as it was waiting on the command's answer.
  - Clicking the other shape's row fails the test.
- **Difference from the check's wording:** the two are the same change, but the Layers list's is recorded as a tool started by code, not as an input.

## 11. Brush settings bound to datapaths

- **Each bound widget is a control with its term: done before.** Test: `uxmodel_schema.spec.ts`, "the paint app's UX model holds what the app shows and its source says", which reads 15 writing nodes. Keyed members such as `doc.layers[n].opacity` are left out.
- **A slider drag is recorded as inputs that change only that term: done, with three differences from the wording.**
  - Tests: "row 11: a drag of the brush radius, a noUndo property, changes the radius alone", "row 11: a drag of a shape's x1, an undoable property, leaves one step", and "row 11, planted: a radius drag that also writes the strength".
  - A drag is one input, not several. The recorder holds a press on a control open until its release, so the drag is one `edit` input that the control takes.
  - Radius drag: it changes `tools.brush.radius` and `doc.unsaved`, which are what the model's node says it writes. `conformance.declared-change` is `observed`.
  - x1 drag: it changes `toolstack.cur` and `toolstack.length`, one undo step. A shape's x1 is a keyed member and no term, so the value itself is not in the record. `conformance.declared-change` is `observed`.
  - Planted radius drag that also writes the strength: `violated`, naming `tools.brush.strength` against the control's declared writes.
  - Each session moves the pointer once before the drag. A drag that is the session's first input has no earlier state, and `declared-change` then says it compared nothing.
- **The falloff curve's drag: recorded again, and still not settled.**
  - Test: "row 11: a drag of the falloff curve still does not settle".
  - The press is held, then the curve widget runs the library's `curve1d.bspline_add_point`, which the model does not declare. That tool is started by code outside any input, and the write comes through the falloff's debounce. The first two records do not settle.
  - `conformance.declared-change` is `unverified` three times. Two say "not compared, because the input before it had not settled", and one says the tool's change "came in an input the language has no word for".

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
