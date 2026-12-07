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
