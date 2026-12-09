# Paint app: the fix list, part 2

The fixes of groups 6 to 8, split from [the fix list](2026-12-06-paint-app-fix-list.md) when it reached the size limit. Sizes, pins and the group order are as that file gives them.

### Unsaved work

**F23. An unsaved flag, and a question before New and Open (U38).** L. Lands after F3.

- **The flag.** `doc.unsaved` is set conservatively, so that asking once too often is possible and failing to ask is not.
  - `PaintToolStack` (F3) sets it whenever a tool runs that may change what a save would write: any op that is not `NO_UNDO`, a fold, an undo and a redo.
  - Save, Open and New clear it.
  - It does not rest on the head op's identity, because a fold changes the head in place.
- **The commands.** The app adds its own `paint.new()` and `paint.open()`, and the File menu rows, Ctrl+O and any New key point at them. Each refuses nothing.
  - With `doc.unsaved` false, it queues the library's `app.new()` or `app.open()` without awaiting it, since the lock is not reentrant.
  - With `doc.unsaved` true, it opens the question and changes nothing else.
  - The library ops are not hooked. The pressure test was right that `app.new` calls `documentReplaced()` when a file is open, and that `openAppFile` records the picked path, so a hook inside either would forget or misname the file.
- **The question.** There is no confirm widget in the library. The question is a small popup (`screen.popup`) with two `tool()` buttons:
  - Discard runs `paint.discard_and_new()` or `paint.discard_and_open()`, which clears the flag and queues the library op;
  - Cancel closes the popup.
- **How the model describes it.** The model declares the popup as a scope, `paint_question`, with two nodes; it is not a term.
  - The U38 rule moves to `at: { command: "paint.new()", before: eq(unsaved, true) }`, keeping everything except `lastRefusal`. On the fixed app it is decided as observed.
  - The scope declaration is a change needed only for description.
- **Pins:** U38.
- **Status: in progress** on `uxmodel-fix-unsaved`.
- **What a save writes, and what sets the flag.** The file holds the document, the tool settings and the screen (app_ops.ts:96-100). The fix list's flag, any op that is not `NO_UNDO`, missed the rows marked _wider_.

  | Part of the file                                        | What changes it                                                      | What sets the flag                                                       |
  | ------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
  | Layers, pixels, shapes, names, opacity, background      | commands, strokes, bound controls (a fold), undo, redo               | the tool's exec, fold, undo or redo                                      |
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
