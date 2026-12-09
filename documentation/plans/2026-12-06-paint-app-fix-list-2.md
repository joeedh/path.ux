# Paint app: the fix list, part 2

The fixes of groups 6 to 8, split from [the fix list](2026-12-06-paint-app-fix-list.md) when it reached the size limit. Sizes, pins and the group order are as that file gives them.

### Unsaved work

**F23. An unsaved flag, and a question before New and Open (U38).** L. Lands after F3.

- **The flag.** `doc.unsaved` is set conservatively, so that asking once too often is possible and failing to ask is not.
  - `PaintToolStack` (F3) sets it whenever a tool runs that may change what a save would write: any op that is not `NO_UNDO`, a fold, an undo and a redo.
  - Open and New clear it. Save does not, as stopped below.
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
- **Status: done** on `uxmodel-fix-unsaved`, except the parts stopped below.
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
  - A load with `fromFileOp`, which only the library's open dialog passes, is refused if the picture no longer matches the note: "The picture changed while the file dialog was open, so nothing was opened." Nothing is replaced, and the next Open asks.
  - No load uses the note up, and nothing resets the count. A finished load moves the count itself, so with two dialogs open every load after a change is refused (re-review, C10), and a second dialog answered after the first loaded is refused too, which is once too cautious and loses nothing.
  - A dismissed dialog leaves the note in place. After it and an edit, a load from a dialog that the app's Open did not let through is refused; no route in the app makes one.
  - New has no such window: `app.new()` runs as soon as the lock frees, and nothing waits on the user in between.
- **`NOT_EDITS`** keeps only the tools that would otherwise mark a picture still to be kept: Save, Save As, Export, the library's Open, the app's New and Open, and the question's Cancel and Discard before Open, which may find the flag clear once a setting was put back (re-review, C8). Review 62 found four entries dead and they were removed: `app.new` and `paint.discard_and_new`, which mark a picture they replace, and `app.undo` and `app.redo`, refused with nothing to undo and otherwise marked by their step.
- **The sessions** (`playwright/paint/unsaved_question.spec.ts`) record how the question behaves:
  - Escape closes it. A press outside closes it and still reaches the canvas, so a press on the canvas paints a stroke as it closes the question. That is a fault F23 brings, pinned in `faults_pinned.spec.ts`; group 7's guard, which drops a press while something else holds the pointer, takes in the question.
  - A second New or Open while the question is open leaves one question.
  - Ctrl+Z and the mode keys still run beneath it, as they do beneath an open menu, and Discard afterwards still replaces the document.
  - A zoom alone, then New, asks nothing. A stroke, a zoom, then New asks. A zoom, a stroke and its undo, then New asks, as any undo back to the file does.
  - Ctrl+O during a stroke is held by the stroke (stroke.ts `on_keydown`), so it asks nothing and opens nothing.
  - Ctrl+O during a save asks, and the save finishes beneath the question.
- **Undo after the question.** None of `paint.new`, `paint.open`, the two discards and Cancel is an undo step, so none is redone and none reads anything at redo. A confirmed New or Open empties the stack, so undo and redo after it are refused.
- **Stopped: Save does not clear the flag; the library hook is the owner's decision.** The library does not export `saveAppFile`, and `app.save` does not await it, so the app cannot tell when a save has written. After a Save, New still asks, pinned as a FAULT in `faults_pinned.spec.ts`. The question's text is true in that case too: it asks about changes that may not be saved.
  - The smallest library change is an `AppState.fileSaved(path)` hook, a no-op by default like `documentReplaced`, which `saveOnce` calls after each successful write.
  - With the hook, the app notes what it wrote as the write starts, and clears the flag only if nothing has changed since then. The toolstack stays free while the save dialog is open, so an edit made during the dialog leaves the flag set.
- **Stopped: the model cannot state the question.** Declarations have no field for a popup the app opens, so there is no `paint_question` scope. No tool sort fits a tool that only a popup or another command runs.
  - `app.new`, `app.open`, both discards and `paint.keep_unsaved` are therefore left unsorted, and the schema spec pins them as issues (`UNSORTED`).
  - Nothing in the model says that the question is open. While it is open, the screen's keys still run, and a press outside closes it.
- **Changed only so the app could be described.** The adapter gained `controlSideWrites`: terms that every writing control also changes. The paint declarations use it for `doc.unsaved`.

### Gestures

**F24 and F25. A press during a gesture or a busy lock starts nothing (steps 4.6 and 4.8).** M.

- **The term.** One host term, `gestureBusy`, is true while `toolstack.modal_running` is set, or while the lock is held or queued (`locked`, `lockQueueLength`).
  - It is exposed on `PaintContext` as a read-only boolean, as `saveRunning` is.
  - machines.ts adds `{ term: "gestureBusy", is: false }` to the guard of every row with `on: "press"`, centrally (machines.ts:73-82), so every canvas's machine expects what the app does.
- **The behaviour.** `CanvasEditor.onViewPointerDown` drops the press when `gestureBusy` holds, on any canvas. This is the decision for the busy lock: the press is dropped and not queued.
- **What a user loses:** a click during a long operation must be repeated.
- **The trace after the fix.**
  - A second pointer's press matches no row (the guard is false), so the machine holds it and runs nothing.
  - Its raw moves still reach the recorder as `move` inputs of the running machine. They match `stroke.move` or the pick's move, whose handler filters by `pointerId` and changes nothing, so `handler-writes` holds.
  - A new edge spec, "a second pointer during a stroke", pins this reading.
- **Caveat:** `GestureRun.step` throws on a term guard, because it has no environment (gestures.ts:200-210). Press rows are taken by name (shape_gestures.ts:466), and the probe evaluates guards with one.
- **Pins:** faults_pinned.spec.ts:108, :150 and :201, and uxmodel_recorder_gestures.spec.ts:311 and :332.

### The layer row

**F26. The whole layer row takes the rename double-click (step 4.4's 17-pixel name).** S.

- layer_list.ts moves the double-click from the name's text to the row.
- Pins: faults_pinned.spec.ts:83.
- The 24-pixel targets of U43 are look, and are left out.
