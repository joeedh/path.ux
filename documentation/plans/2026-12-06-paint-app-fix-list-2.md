# Paint app: the fix list, part 2

The fixes of groups 6 to 8, split from [the fix list](2026-12-06-paint-app-fix-list.md) when it reached the size limit. Sizes, pins and the group order are as that file gives them.

### Unsaved work

**F23. An unsaved flag, and a question before New and Open (U38).** L. Lands after F3.

- **The flag.** `doc.unsaved` is set conservatively, so that asking once too often is possible and failing to ask is not.
  - `PaintToolStack` (F3) sets it whenever a tool runs that may change what a save would write: any op that is not `NO_UNDO`, a fold, an undo and a redo.
  - Open and New clear it. A Save clears it when nothing has changed since the save serialized the picture (J68, below).
  - It does not rest on the head op's identity, because a fold changes the head in place.
- **The commands.** The app adds its own `paint.new()` and `paint.open()`, and the File menu rows, Ctrl+O and any New key point at them. Each refuses nothing.
  - With `doc.unsaved` false, it queues the library's `app.new()` or `app.open()` without awaiting it, since the lock is not reentrant.
  - With `doc.unsaved` true, it opens the question and changes nothing else.
  - The library ops are not hooked. The pressure test was right that `app.new` calls `documentReplaced()` when a file is open, and that `openAppFile` records the picked path, so a hook inside either would forget or misname the file.
- **The question.** There is no confirm widget in the library. The question is a small popup (`screen.popup`) with two `tool()` buttons:
  - Discard runs `paint.discard_and_new()` or `paint.discard_and_open()`, which clears the flag and queues the library op;
  - Cancel closes the popup.
- **How the model describes it.** The plan was to declare the popup as a scope, `paint_question`, with two nodes, and not as a term. That was stopped, as described below.
  - The U38 rule moves to `at: { command: "paint.new()", before: eq(unsaved, true) }`, keeping everything except `lastRefusal`. On the fixed app it is decided as observed.
  - `doc.unsaved` is in every command's `writes`, through the same map that adds `lastRefusal`.
- **Pins:** U38.
- **Status: done** on `uxmodel-fix-unsaved`, except the parts stopped below. Save clearing the flag was done later, on `uxmodel-owner-hooks` (J68).
- **What a save writes, and what sets the flag.** The file holds the document, the tool settings and the screen (app_ops.ts:96-100). The fix list's flag, any op that is not `NO_UNDO`, missed the rows marked _wider_.

  | Part of the file                                        | What changes it                                                      | What sets the flag                                                       |
  | ------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
  | Layers, pixels, shapes, names, opacity, background      | commands, bound controls (a fold), undo, redo                        | the tool's exec, fold, undo or redo                                      |
  | The same, by a stroke or a shape drag                   | a modal tool, which edits from its handlers and never runs exec      | _wider_: the tool's modal start                                          |
  | Selection, active shape, active layer                   | `NO_UNDO` commands and picks (F16)                                   | the same, _wider_: any tool but the file commands                        |
  | Tool mode, shape tool                                   | `toolmode.*`, `NO_UNDO`                                              | the same                                                                 |
  | Brushes' settings, a new shape's fill, stroke and width | a `noUndo` control, which runs no tool (ui_base_datapath.ts:270-300) | _wider_: the settings differ from those the file was made or opened with |
  | Brushes added or deleted                                | `brush.add`, `brush.delete`                                          | the tool                                                                 |
  | A canvas's pan and zoom                                 | view commands and the wheel, which are tools                         | nothing: decided, the view is not protected                              |
  | The same, placed by the canvas on open or resize        | no tool                                                              | nothing: decided, the view is not protected                              |
  | The layout                                              | area drags and splits, which run no tool here                        | nothing: decided, the view is not protected                              |
  | A repair at load (F2)                                   | the load                                                             | the load, since the file lacks the repair                                |
  | Nothing                                                 | a refused command; an undo with nothing to undo                      | nothing: no exec runs                                                    |

- **The view is not protected**, though a save writes it: a view is not work, and a question that comes after only looking teaches the user to dismiss it. The view commands extend `ViewOp`, whose marker `changesOnlyTheView` the stack reads; `tests/paint/view_marker.test.ts` holds the marker to the tools whose declared writes are only view terms.

- **A withdrawn gesture** (Escape, a cancelled pointer) puts back the flag it found, as it puts back what it painted. Otherwise the model's restoring rows would see it change.
  - It does so only if the stack counted no other mark while it ran (`PaintToolStack.marks`). Another tool's run, a fold or an undo during the gesture each count, so the flag stays set; a tool setting changed during it is not counted, but the flag reads the settings apart, so it stays set too.
  - Review 62 found the gap: a touch drag that moved a shape during a box select was forgotten when Escape ended the box select.
- **A change while the Open dialog is open** (review 62). The app's Open decides before the dialog, and the library loads after it.
  - As the app's Open queues the library's, it notes the count of marks and the settings (`PaintAppState.armOpen`). The note means that nothing has changed since the latest Open was let through.
  - A load with `fromFileOp`, which only the library's open dialog passes, is refused if the picture no longer matches the note: "The picture changed after Open was chosen, so nothing was opened." Nothing is replaced, and the next Open asks.
  - No load uses the note up, and nothing resets the count. A finished load moves the count itself, so with two dialogs open every load after a change is refused (re-review, C10), and a second dialog answered after the first loaded is refused too, which is once too cautious and loses nothing.
  - A dismissed dialog leaves the note in place. After it and an edit, a load from a dialog that the app's Open did not let through is refused; no route in the app makes one.
  - New has no such window: `app.new()` runs as soon as the lock frees, and nothing waits on the user in between.
- **`NOT_EDITS`** keeps only the tools that would otherwise mark a picture still to be kept: Save, Save As, Export, the library's Open, the app's New and Open, and the question's Cancel and Discard before Open, which may find the flag clear once a setting was put back (re-review, C8). Review 62 found four entries dead and they were removed: `app.new` and `paint.discard_and_new`, which mark a picture they replace, and `app.undo` and `app.redo`, refused with nothing to undo and otherwise marked by their step.
- **The sessions** (`playwright/paint/unsaved_question.spec.ts`) record how the question behaves:
  - Escape closes it. A press outside closes it and still reaches the canvas. A press on the canvas painted a stroke as it closed the question until F25 dropped it.
  - A second New or Open while the question is open leaves one question.
  - Ctrl+Z and the mode keys still run beneath it, as they do beneath an open menu, and Discard afterwards still replaces the document.
  - A zoom alone, then New, asks nothing. A stroke, a zoom, then New asks. A zoom, a stroke and its undo, then New asks, as any undo back to the file does.
  - Ctrl+O during a stroke is held by the stroke (stroke.ts `on_keydown`), so it asks nothing and opens nothing.
  - Ctrl+O during a save asks, and the save finishes beneath the question and clears the flag.
  - A stroke while the Save dialog is open keeps the flag set after the save, and New asks.
- **Undo after the question.** None of `paint.new`, `paint.open`, the two discards and Cancel is an undo step, so none is redone and none reads anything at redo. A confirmed New or Open empties the stack, so undo and redo after it are refused.
- **Save clears the flag (J68, done on `uxmodel-owner-hooks`).** The owner approved an `AppState.fileSaved(path)` hook, a no-op by default like `documentReplaced`. `saveOnce` calls it after each write, for Save and Save As, unless the document was replaced while the save ran.
  - The save serializes the picture before its dialog opens, and the toolstack stays free while the dialog is open, so a change can come between the snapshot and the write. The app's `saveFileSync` notes the marks and the settings when the library's save calls it (`fromFileOp`), and `fileSaved` clears the flag only if both are unchanged.
  - A gesture still running as the save serializes paints after its one mark, so no note is taken and the flag stays set.
  - A failed write and a dismissed dialog do not call the hook, so the flag stays set. tests/paint/unsaved_save.test.ts covers each case, and the race fails without the note.
  - The pinned FAULT "after a Save, New still asks" in `faults_pinned.spec.ts` is flipped: New after a Save asks nothing and starts a new picture. It moved with the J72 sessions to `file_hooks.spec.ts`.
  - A checker gap, not fixed here: when a script answers a held file dialog, the save or load that a declared finishes-later command started changes state after later inputs settled. `conformance.declared-change` then reports the change `violated`, as "changed outside any input", before the next input. That result would be wrong, so the two new sessions that hold a dialog end before any further input. The kept views are unchanged. Tracked as J82, and pinned in tests/uxmodel/settle/j82_late_write.test.ts and `uxmodel_j82_gap.spec.ts`.
  - The question keeps its text. The flag can still be set with nothing unsaved, after an undo back to the file or an edit undone while a save ran, so "may not be saved" stays true.
- **Stopped: the model cannot state the question.** Declarations have no field for a popup the app opens, so there is no `paint_question` scope. No tool sort fits a tool that only a popup or another command runs.
  - `app.new`, `app.open`, both discards and `paint.keep_unsaved` are therefore left unsorted, and the schema spec pins them as issues (`UNSORTED`).
  - Nothing in the model says that the question is open. While it is open, the screen's keys still run, and a press outside closes it.
- **Changed only so the app could be described.** The adapter gained `controlSideWrites`: terms that every writing control also changes. The paint declarations use it for `doc.unsaved`.

### Gestures

**F24 and F25. A press while something else holds the app starts nothing (steps 4.6 and 4.8).** M.

- **Status: done** on `uxmodel-fix-gestures`, except the parts stopped below. The press during an Open's load was done later, on `uxmodel-owner-hooks` (J72).
- **A fact, not the host term the list planned.** `pointer.blocked` is true while a gesture runs on any canvas, while the toolstack's lock is held or queued, while an Open's file is read or loaded (J72), or while the question before New or Open is up. One name fits all four: in each, something else holds the app.
  - A term would change at the start and end of every gesture. Every gesture command and every row that ends a gesture would then have to declare it written, and the pan's press and release have no handler to declare it.
  - The screen closes the question at a press outside it before the canvas hears the press. A term read before the press would then change during a press the machine ignores, which `trace.quiet-refusal` reads as a fault.
  - The probe reads a term when the report comes, which for a stroke is after the op started, so every stroke would fail its own guard.
  - `pointer.space` is the precedent: a fact that reads the app's state at the press.
  - The probe checks the fact apart from the canvas: it reads the toolstack, counts the library's `fileLoading` calls itself, and looks for the question's Discard button, before the canvas hears the press.
  - The two are written apart on purpose (review 63), since a probe that called `pressBlocked` could never disagree with it. The probe reports a disagreement only in sessions where it listens: the gesture specs and recorded sessions, not the app in use.
- **The guard, in one place.** `unlessBlocked` (gestures.ts) adds `pointer.blocked` false to every press row of both tables but `press.ignored`.
  - `house.press-covered` asks that some row take every press out of the start state, so a blocked press takes `press.ignored`.
  - `paint.quiet-press.start` then holds it to changing nothing but the status line, and it changes nothing at all.
- **The behaviour.** `CanvasEditor.pressBlocked` decides. `onViewPointerDown` drops the press, and the capture listener does not mark the canvas in use.
  - On a canvas whose gesture is open, the gesture's run holds the press, since no press row leaves its state. Otherwise the press takes `press.ignored`.
  - The question notes each press that comes while it is up, ahead of the screen (`DiscardQuestion.openAt`).
- **The boundary, as recorded.**

  | The press                                                                           | Dropped                                                                      |
  | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
  | A second pointer during a stroke, a shape draw, a shape move, a box select or a pan | yes, held by the open run                                                    |
  | On another canvas during a gesture                                                  | yes; the canvas in use and the selection stay                                |
  | While the lock is held or queued, such as an op slow to start                       | yes; nothing starts when the lock frees, and a locked layer shows no refusal |
  | On the canvas while the question is up                                              | yes; the screen closes the question, and nothing else changes                |
  | The next press after any of these, or a press after a gesture's release             | no                                                                           |
  | During a save, its dialog or its write                                              | no: the save holds no lock, and the stroke is kept and the flag stays set    |
  | While the Open dialog is up                                                         | no: the load is then refused by F23's note, and the stroke is kept           |
  | While an Open's file is read or loaded                                              | yes, and the file opens (J72)                                                |
  | A touch on the header's Undo during a stroke                                        | not a canvas press; nothing runs                                             |
  | A touch on the canvas during a live drag of a number slider                         | never reaches the canvas: the slider's modal takes it, and it ends the drag  |

- **The second pointer**, with a mouse and a touch and with two touches, in each of the five gestures: its press is held, and its moves and release reach no op, since the op's pointer modal takes its own pointer alone. Nothing changes, and the first gesture goes on. CDP cannot lift one of two touches, so there the second lifts with the first.
- **Question 4 answered: the trace needs no pointer id.** The recorder already keys each press by its pointer (`held`, recorder.ts). It does not use it for what follows: a held press's moves and release are recorded as "the machine holds the gesture, and noted nothing", so they are unverified under `trace.quiet-refusal` and `exclusive-gesture`. None is violated.
  - **Stopped: the change is the recorder's.** The smallest: when a machine holds a press, mark its pointer in `held`, and record that pointer's moves and release as held by the same machine.
- **A press while an Open's file loads (J72, done on `uxmodel-owner-hooks`).** The owner approved an `AppState.fileLoading(loading)` hook. `openAppFile` calls it with true once it has a file, and with false in a `finally` after the read and the load, so a failed read or a refused file still ends it.
  - The paint app counts the calls, since two opens can overlap, and `pressBlocked` reads the count. The press takes `press.ignored`, and the file then opens. Before, the stroke made the load refuse.
  - Sessions in `file_hooks.spec.ts`: a click during a held read is ignored and the probe agrees, and after a refused file the next click strokes.
- **A press during a Save is still taken.** The save serialized the picture before the press could come, inside the Save command's run and under the lock, so the stroke cannot reach the file half done. The stroke only makes the file older than the picture, and the note above keeps the flag set. Dropping presses for the whole save would leave the canvas dead for as long as a dialog stays open, and protect nothing more.
- **Telling the user: the owner decided on nothing (J75).** No note is shown when a press is dropped, and none is built.
- **Not guarded: a wheel over the other canvas during a gesture** (review 63; older than F24). `onViewWheel` zooms that canvas and makes it the canvas in use while the stroke runs. The stroke ends as it would alone. Pinned as a FAULT in `faults_pinned.spec.ts` and on the task list.
- **A slider drag is no gesture the guard needs** (review 63). It sets no `modal_running`, but its `pushModal` takes every press while it runs, so a touch on the canvas ends the drag and starts nothing. The reviewer's stroke came from a press on the slider's text half, where no drag runs.
- **Planted: a stroke started after its release** (the `late` plant; no route in the app reaches it). The stroke holds the modal with no button down, so every canvas drops presses until that pointer is released again. The next click's press is ignored, and its move and release end the stroke. Pinned in `faults_pinned.spec.ts`, where it replaces the removed late-stroke pin.
- **What a user loses:** a click during a long operation or while a file loads, or one that closes the question, must be repeated, and a second finger cannot start a second gesture.
- **Pins flipped:** the three in `faults_pinned.spec.ts`, the question's, and the two recorder pins. New: the edge spec "a second pointer during a stroke" and two `faults_pinned` sessions, a press on another canvas and a click with the lock held.
- **Changed only so the app could be described:** the probe tracks the pointer that started each gesture. It gained a `keyed` plant, which replaces the lock in the test of a late report inside a key's dispatch.
- **The views** went from 20 `violated` lines in the review view and 9 in the trace view to 13 and 2.
  - Seven `conformance.machines` lines left each view: the second pointer during a stroke (a press, a move) and during a pick (a press, a release), the two late-stroke sessions' "other gesture" step, and B2's press and Escape.
  - None came. A `declared-change` line in `shapes.spec.ts` came in one recording and was the test's own: it set the brush from a script while the hover was settling. The test now picks the brush with a click on its row.

### The layer row

**F26. The whole layer row takes the rename double-click (step 4.4's 17-pixel name).** S.

- **Status: done.** `layer_list.ts` moves the double-click from the name's text to the row, so the target is the 28-pixel row and not the 17-pixel text.
- **The boundary, each pinned in `faults_pinned.spec.ts`:**
  - A double-click anywhere on the row renames, including the row's edge above the name.
  - A double-click on the visibility or lock button does not rename. Each click of a real double-click rebuilds the row, which alone stops it; the button stops a double-click that comes with no rebuild.
  - A single click makes a layer active and opens nothing.
  - A double-click on a row that is not active makes it active with its first click and then renames it. That is no undo step, as `layer.set_active` is NO_UNDO since F16.
  - A double-click inside the field keeps it open, since renaming the same layer again changes nothing.
  - Enter keeps the name and Escape drops it. A kept name is one undo step, and Undo puts the old name back.
- **Found and fixed: a press on the canvas left the rename open.** The canvas's `pointerdown` prevents the default, so the field kept focus and never blurred. The field now ends the rename at any press outside it, with a window capture listener that it removes when the rename ends. A click on the canvas and a click on the label under the list both keep the name.
- **The model.** The family `name:Layer/*` selects the row, `[data-layer-id]`, the same as the row's `item:Layer/*`. In `paint.sizes.txt` it goes from 17 to 28 pixels, and `house.min-target` no longer finds it.
  - During a rename the row stays, so the snapshot of a rename in progress keeps the layer's rename control.
- **The views** went from 13 `violated` lines in the review view and 2 in the trace view to 11 and 1. The lines that left were `house.min-target` for `name:Layer/*` in both views and `paint.target-size` for it in the review view. None came.
- The 24-pixel targets of U43 are look, and are left out.
