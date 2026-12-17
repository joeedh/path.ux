# Owner decisions: J23, J24, J55, J65, J70 and read-only widgets

The owner decided these on 2026-12-15. Each was an open item in
[the stage 4 task list](ux-model-lint-tasklist-stage4.md).

- **J23:** the barrel gets one name, `toolActivity`, holding the tool-activity readers.
- **J24:** CLAUDE.md names `pnpm run test:tracked` as the check for a change to the tool system.
- **J55:** a refusal clears from the paint app's status line after 4 seconds.
- **J65:** a press outside a focused text box ends its edit. A valid value is committed, as Enter
  would. A refused or invalid one resets to the model's value, as J102 decided.
- **J70:** pan, zoom and layout stay out of `doc.unsaved`. This is recorded as intended.
- **Read-only properties:** every type gets its normal widget, disabled. Strings keep their label.

The owner approved each of the library changes, which other apps may notice: J23, J65 and
read-only widgets.

A fresh agent pressure-tested the plan against the code on 2026-12-15, and its findings are
folded in. The largest:

- J65's commit can make paint drop the press that caused it;
- J55's timer cannot be described by the UX model;
- J23 leaves two other deep imports in paint.

## Where the work happens

- Branch `owner-decisions`, in the sibling worktree `C:\dev\path.ux-owner-decisions`. Only stage 3
  is expected to touch the submodule (`isReadOnlyPath`, the curve tools). It gets a branch of the
  same name only if it does.
- Every Playwright run uses `PLAYWRIGHT_PORT=5071`. A dev server on 5050 serves the main
  checkout, and the config reuses it.
- Each item is its own commit, or a few, so each can be reviewed and reverted alone. Library
  fixes come before the app commits that depend on them.
- Each fix to the library is listed in section 9 of
  [the implementation plan](2026-12-04-paint-app-implementation.md).

## Stage 1. J24: name `test:tracked` in CLAUDE.md

Status: done.

- `pnpm run test:tracked` runs the whole vitest suite with tracking on
  (`vitest.tracked.config.ts`). It proves that tracking changes nothing a tool does. No one runs
  it unless they know about it, and the repo has no CI that runs tests.
- documentation/toolsystem.md (lines 330-335) already says to run it when `toolstack.ts`,
  `toolmacro.ts` or `toolop.ts` changes. The config leaves out `tests/toolActivity*.test.ts` and
  `toolMacroFaults_pinned`, which turn tracking on themselves.
- Add a line to the root CLAUDE.md, under Build: run it before a commit that changes
  `scripts/path-controller/toolsys/`, `scripts/path-controller/controller/pathwatch.ts`, or widget
  code that runs tools. Link the toolsystem.md section rather than repeat it, and widen that
  section to the same list, so the two cannot drift.
- Every later stage of this plan that touches those runs it.

## Stage 2. J23: one barrel name for the activity readers

Status: done.

- Verified:
  - the sorted export names of the built `dist/pathux.js`, against the same build at master,
    differ by one addition, `toolActivity`;
  - the esbuild metafile and `dist/pathux.js` hold one copy of `activity.ts`;
  - `tests/fixtures/barrel-surface.json` gains `toolActivity` and nothing else.

- The readers live in `scripts/path-controller/toolsys/activity.ts`. Paint reaches them by a deep
  import (`paint/uxmodel/page.ts:22`). Rule 10 of `paint/CLAUDE.md` calls that a library fault.
- An app running the prebuilt bundle cannot reach them at all. The bundle holds a private copy
  of the module.
- The public set, from documentation/toolsystem.md (Watching, Tool events, Settling):
  - functions: `setActivityTracking`, `onToolEvent`, `openTools`, `pendingCanRun`,
    `pendingPathWork`, `settleState`, `isSettled`, `whenSettled`, `onPathNotify`;
  - types: `ToolEvent`, `ToolListener`, `OpenTool`, `PathWork`, `SettleState`, `NotifyListener`,
    `ToolCall`, `ToolRouteKind`, `ToolRoute`, `ToolEnding`, `ToolStage`.
- Left out:
  - `toolEventCount`, which the doc does not describe;
  - `activityOn`, an `export let` only the hooks read;
  - the writers (`toolBegin`, `toolEnd`, `lockBegin`, `setToolRoute`, `notePathNotify` and the
    like).
- Build:
  1. A parent-repo module, `scripts/core/tool_activity.ts`, re-exports the readers and their
     types from the submodule. Nothing re-exports it with `export *`. Being in the parent, it
     needs no submodule commit, and it does not appear as `controller.toolActivity`.
  2. `scripts/pathux.ts` gains exactly one line: `export * as toolActivity from
"./core/tool_activity"`. Types are reached as `toolActivity.SettleState`.
  3. `paint/uxmodel/page.ts` imports `toolActivity` from `"path.ux"`, and its deep import of
     `activity.js` goes.
- Verify:
  - diff the sorted `Object.keys()` of the built `dist/pathux.js` against master; the only
    addition is `toolActivity`;
  - check that the bundle holds one copy of `activity.ts`, in the esbuild metafile or in
    `dist/pathux.js`. A vitest test importing `scripts/pathux.ts` exercises the source, not the
    bundle, so it does not prove this.
- Document it in documentation/toolsystem.md, replacing the private-copy paragraph (lines
  324-327).
- **Limits to record, not fix here:**
  - `paint/uxmodel/page.ts` keeps two deep imports: `scripts/uxadapter/input_tap.js`, and
    `toolsys/read_recorder.js` (`ReadRecorder`, `canRunReads`). The owner decided one name for
    the activity readers. Whether the read recorder joins `toolActivity` is a question for them.
  - `scripts/uxadapter/index.ts:30-31` re-exports `onToolEvent`, `setActivityTracking` and
    `ToolEvent` through the `path.ux/uxadapter` entry, which maps to source. An app that runs the
    prebuilt bundle and also imports the uxadapter still gets a second copy of `activity.ts`.
    J23 alone does not give such an app a working recorder.

## Stage 3. Read-only properties get a disabled widget

Status: done.

- **What was built.**
  - `propImpl` builds the usual widget and sets `disabled` when the property, or the property its
    path walks through, is read-only. Strings and REPORT props keep their label.
  - `isReadOnlyPath` also checks `rdef.enclosing`. It lives in the parent repo
    (`scripts/core/base/ui_base_datapath.ts`), not in the submodule as this plan first said.
  - The curve tools (`Curve1dBSplineOpBase` and its subclasses, `BSplineTransformOp`) refuse in
    `canRun` with "The curve is read-only" and write nothing in `exec` when the curve, or a
    property it lies under, is read-only. These are the only submodule change of the stage.
  - `CurveEditorBinding` gained `disabled()`. `BSplineCurveEditor` starts nothing on a press or a
    key while it is true.
  - `DropBox` did undo this stage: it wrote the client `disabled` on each resolve, so a read-only
    enum's dropdown came back enabled. It now writes `internalDisabled`, and a test pins it.
  - `ColorPickerButton` opened its picker on a press while disabled. It no longer does.
  - A disabled `ColorPickerButton` drew a grey hatched box in place of its colour. It now draws the
    colour and lays a veil and a hatch over it, from two new `colorpickerbutton` theme keys,
    `DisabledVeil` and `DisabledHatch`. A test records the canvas fills and checks that the
    colour is drawn under the veil.
- **Which widgets honour `disabled` in their input handlers.**
  - Honour it: `NumSlider` (press and drag), `NumSliderSimpleBase` (press and focus),
    `Button` and `OldButton` (so `DropBox`), `IconButton.click`, `IconCheck.click`,
    `ColorPickerButton` (from this stage), `BSplineCurveEditor` (from this stage).
  - Do not: `Check` (press, Enter and Space), the arrow keys of `NumSlider` and
    `NumSliderSimpleBase`, `IconCheck`'s mouse press, and `TextBox`, which still takes typing and
    commits it.
  - The param editors have no handlers of their own. They are built from the widgets above, which
    read `disabled` through `parentWidget`, so they inherit the curve widget's state.
  - For a read-only property this is safe without more fixes: every write the widgets above make
    goes through `setPathValue`, which refuses it and puts the model's value back (J102).
    `tests/readOnlyWidgets.test.ts` sends presses and keys to every element of each widget and
    checks that the model and the shown value are unchanged. Fixing the handlers themselves was
    left out of this stage; see Left open.
- **Tests.** `tests/readOnlyWidgets.test.ts` covers number, simple slider, check, enum, flags,
  vector, colour and curve, the string label, the dropdown after a resolve, a write below a
  read-only curve, and the curve tools. `uxmodel_display_session.spec.ts` checks that paint's
  width and height fields are disabled and show 1024 and 768 (the plan said 1024 for both; the
  default height is 768).

- Today `scripts/core/utils/container_prop.ts` honours `PropFlags.READ_ONLY` only for strings,
  which get a label. Every other type gets a live widget, and `setPathValue` refuses its write
  afterwards. J102 made the widget re-read the model after a refusal.
- `setPathValue` and `setPathValueUndo` already refuse a read-only leaf and refresh the widget
  (`ui_base_datapath.ts:25-28, 95, 350-352`).
- **Choice: build the widget in `container_prop.ts` and disable it there.** The client `disabled`
  is set when the property is read-only. Strings keep `pathlabel`.
  - Hooking the path-watch delivery instead was weighed and rejected.
    - Every path-watched display would grey out: `pathlabel`, `Label`, REPORT props, progress
      bars.
    - The watcher delivers only when the value changes and re-reads `prop` only on a structure
      change (`pathwatch.ts:619, 632-646`), so the flag would not be followed anyway.
  - Nothing in the repo flips READ_ONLY at runtime: `readOnly()` runs at definition time. The flag
    is read once, when the widget is built.
  - A widget built directly (`container.slider(path)` and the like) is not covered. Its write is
    still refused.
- **The curve.** `Curve1DWidget`'s `set value` copies the curve (`ui_curvewidget.ts:166`), so that
  route is safe. The holes are elsewhere:
  - the curve's canvas editor (`bspline_editor.ts:129-180`) runs `curve1d.*` tools and
    `BSplineTransformOp` with a `dataPath`. They change the curve in place, and nothing checks
    READ_ONLY;
  - `bspline_editor.onPointerDown` is a raw canvas listener that never reads `disabled`;
  - the sub-controls write `<path>.active.deg` and the like (`curve_editor.ts:45`).
    `isReadOnlyPath` checks only the leaf, not `rdef.enclosing` (`controller_abstract.ts:86-95`),
    so a read-only curve's Degree slider is not refused today.
- Fixes for the curve:
  - `isReadOnlyPath` also checks the enclosing property. This is in the submodule, and it touches
    the tool path, so run `test:tracked`;
  - the curve tools refuse in `canRun`, and check again in `exec`, when the curve's path is
    read-only;
  - `bspline_editor` starts nothing when its widget is disabled.
- Record here which widgets honour `disabled` in their input handlers and which do not. The curve
  editors and the param editors do not.
- Already wrong, noted only: `dropbox.ts:286-294` writes the client `disabled` on resolve, which
  overwrites a consumer's value. Check that it does not undo this stage for enum dropdowns. Fix it
  if it does.
- Tests:
  - vitest (happy-dom) for each widget type `Container.prop` builds: number, slider, check, enum,
    flags, vector, color and curve. Each is disabled, shows the value, and changes nothing at a
    click or a key;
  - a read-only curve's sub-control write is refused, and a curve tool refuses;
  - a paint Playwright check that Properties' width and height fields (`properties_editor.ts:57-58`)
    are disabled and still show 1024. They are paint's only bound read-only fields.
- The paint UX model's views may change. Regenerate them at stage 7.

## Stage 4. J65: a press outside a focused text box ends its edit

Status: done.

- **The cause, from the probe.** A temporary spec logged `defaultPrevented`, the caller of each
  `preventDefault`, and the deep `document.activeElement` for three presses made with the
  opacity field focused.
  - Box select on empty canvas: the `pointerdown` is prevented by the pointer handler that
    `pushModalLight` adds to the screen (`ret.pointer.pointerdown`, `simple_events.ts:676-690`,
    with `autoStopPropagation`). `modalStart` calls `pushPointerModal(ctx.screen, pointerId)`
    while the press is still being dispatched, so the handler is added to the screen before the
    press bubbles up to it, and the press that started the tool is the first one it prevents. A
    prevented `pointerdown` suppresses the compatibility `mousedown`, and focus moves at
    `mousedown`, so the input keeps the focus. `setPointerCapture` did not throw; the fallback
    path was not involved.
  - Middle press (pan): the app's own `preventDefault` (`canvas_editor.ts`) and then the same
    pointer handler.
  - The label under the layer list: nothing prevented the press, and the focus left the box
    (`focusout`, then `document.activeElement` was `body`). F26's counter-evidence holds only for
    the raw rename `<input>`, which this probe did not cover. The cause is particular to presses
    that start a pointer-modal tool, not general.
- **The fix.** `ui_textbox.ts` adds one window capture `pointerdown` listener at load. At a
  primary press (button 0, `isPrimary`), when the deep focus is a `TextBox`'s input and the box
  is bound to a datapath, it blurs the box unless the press's `composedPath()` includes the
  box's owner. The owner is the outermost widget in the box's `parentWidget` chain bound to the
  same path (the `SliderWithTextbox`, for a number field). The blur handler then commits through
  `onend(true)` as Enter does, and an invalid value resets to the model's value.
  - A plain bound `TextBox` has no `onend`. Its blur handler parses the text itself, and for an
    invalid number it used to call `focus()` again, so the box kept the focus and took the next
    tool key. While the press-outside listener blurs a box it sets `_endingEdit`, and an invalid
    value then flashes red without taking the focus back. The box shows the model's value once
    the flash ends, because the flash re-delivers the path's value when it finishes (J102). An
    ordinary blur, such as Tab, still flashes and takes the focus back, as before.
- **Ordering choice: option 1.** The probe blurred the box in a window capture listener and read
  the toolstack in the next listener. At the blur `_lockQueue` was 1. In the next listener it was
  0, the opacity read 0.25, and the `DataPathSetOp` was on the stack. The commit runs only in
  microtasks: `DataPathSetOp` has no `canRun`, and `protect` awaits an already-settled
  `_lockTail`. The browser drains the microtask queue after each listener of a native event, so
  the commit has finished before the canvas's own handler runs, and `pressBlocked` finds the
  toolstack free. The box select then ran (the selection was cleared) with no refusal.
  - This holds only while the commit stays in microtasks, and only while nothing else holds the
    toolstack. If an earlier tool is still running, or an earlier commit is waiting on an async
    `canRun`, the commit queues behind it, and paint drops the press as F25. The same happens to
    a commit that awaits a timer itself. Nothing in paint commits that way today.
  - A press dispatched from script (`dispatchEvent`) gets no microtask checkpoint between
    listeners, so the commit has not finished when the next listener runs. A synthetic
    `PointerEvent` made without `isPrimary: true` is skipped by the rule altogether.
  - Only the Playwright test checks the ordering, with a real press. The vitest test awaits a
    tick after its synthetic press, so it does not test the ordering.
- **Exemptions as built.** A press on the box, or on its owner, keeps the edit. A press inside a
  colour picker popup is exempt only when the box's owner chain reaches the picker. No other
  popup is recognised as the box's own, because path.ux popups record no owner (`makePopup` sets
  the popup's `parentWidget` to the screen).
- **Scope.** The rule covers `TextBox` widgets bound to a datapath. An unbound `TextBox` (a menu's
  search box) and raw `<input>`s are left as they were.
- **Follow-up, 2026-12-16: boxes that write through another widget.**
  - The first version needed the box to carry its own `datapath`. A NumSlider's swapped-in box and
    a vector panel's component box carry none, so the rule missed them, and the focus stayed.
    forgedcc-2 found this while testing PR #29.
  - The box and its owner are now found with `ownedPath` (`scripts/core/base/ui_base_model.ts`,
    from #29). It follows `pathOwner` to the widget that holds the path.
  - So a press on the vector panel that owns a component box keeps the edit, and a press elsewhere
    ends it.
  - Tests:
    - `tests/textboxPressOutside.test.ts` covers both kinds of box;
    - the press-outside tests in `tests/modelhook/text.test.ts` that #29 skipped for these boxes now
      run.
  - The same commit replaces the fixed 600 ms wait in `textboxPressOutside.test.ts` with
    `vi.waitFor`. The fixed wait failed on a busy machine.
- **F26: kept.** The layer rename box is a raw `<input>` (`layer_list.ts:302-347`), which the
  rule does not cover, so its window capture listener stays.
- **Tests.**
  - `faults_pinned.spec.ts`: the FAULT test is now two J65 tests. After a click on the canvas
    the opacity is 0.25, the focus has gone, the field shows the model's value, the selection
    was cleared by the press, B switches the mode, and one undo puts the opacity back. An invalid
    value ("x") resets the field and adds no step.
  - `tests/textboxPressOutside.test.ts` checks that a valid value commits and an invalid one
    resets. A press on the owning field keeps the edit, and so does a press with another button.
    A plain `container.textbox` on a number path, holding an invalid number, loses the focus at
    the press and shows the model's value after the flash.
  - The refused case uses an invalid value rather than a value a setter refuses, since paint has
    no bound field whose setter refuses a number.

- The fault: type into a number field and press on the canvas. The focus stays, nothing is
  written, and the next tool key is typed into the field, because `checkForTextBox` gives every
  key to a focused text box.
- It is pinned in `playwright/paint/faults_pinned.spec.ts:765`.
- **First find the cause.** Do not fix before it is known. A press on an element that cannot take
  focus would normally blur the input, so something stops that.
  - The pinned test clicks empty canvas in shape mode. That runs `BoxSelectOp` through
    `runGesture` (`shape_mode.ts:224`, `canvas_editor.ts:351`) with no `preventDefault` of the
    app's. `canvas_editor.ts:376, 388` are only the blocked press and the pan press.
  - Hypothesis: pointer capture. `execTool(..., e)` sets `_pointerId` (`toolstack.ts:586`).
    `modalStart` calls `pushPointerModal` (`toolop.ts:1008`), which runs `setPointerCapture`
    (`simple_events.ts:711`), and the compat `mousedown` is retargeted. If `setPointerCapture`
    throws, the fallback (`:717-747`) adds window capture `mousedown` handlers that call
    `preventDefault`, which blocks focus.
  - Counter-evidence: F26's test says a press on the label under the layer list, which starts no
    modal, takes no focus either (`faults_pinned.spec.ts:203-212`). The cause may be more general.
  - Probe: log `defaultPrevented` on `pointerdown` and `mousedown`, and `document.activeElement`,
    for a press on that label, on empty canvas with no gesture, and on a box select. Record the
    cause here.
- The fix is in the library, so every path.ux app gets it. The rule: a primary press anywhere
  outside the focused text box ends the edit, by blurring the box.
  - Blur already commits: the text box's blur handler (`ui_textbox.ts:120-138`) calls
    `onend(true)`, which paint's `typedOnEnter` hooks. Reusing it gives one undo step through the
    same path as Enter, with `realtime` honoured.
  - A refused or invalid value resets to the model's value, as J102 decided.
  - The focus leaves the box, so later keys reach the keymaps.
- **Exemptions.** A press does not end the edit when it lands on:
  - the box itself (moving the caret);
  - the widget that owns the box, such as its `SliderWithTextbox`;
  - a popup or menu that the focused widget opened, such as a color picker's.
  - Test this with `composedPath()` against the owning widget, not only the `<input>`.
- A press on another text box moves the edit there. The first box commits, as a blur does today.
- **The press must still do what it would have done.** A commit at the press can stop it.
  - A commit from a blur at `pointerdown` goes `setPathValueUndo` → `foldOrExec` → `protect`.
    That increments `_lockQueue` synchronously when `canRun` is synchronous
    (`toolstack.ts:222-231, 436-462`).
  - Paint's `pressBlocked` (`canvas_editor.ts:136-144`) then sees the lock queued and drops the
    canvas press as F25.
  - Call order does not fix the order either: `canRun` is awaited before the lock slot is claimed
    (`toolstack.ts:474-482`), so a commit with an async `canRun` can lose to a tool with a
    synchronous one.
  - Choose, in this order of preference, and record the choice:
    1. the commit finishes before the press's handler runs. Measure whether `DataPathSetOp`
       (which has no `canRun`) finishes synchronously or within the press's own task;
    2. the press waits for the commit instead of being refused for it. That changes F25, so the
       app's press must tell a commit caused by this same press from a real busy lock;
    3. accept the commit landing after the gesture starts. Two undo steps in the wrong order is a
       fault, so this needs the owner's word.
- **F26.** `layer_list.ts:312-347` works around the same fault for the layer rename box, with a
  window capture `pointerdown` that commits the rename. If the library rule covers that box,
  remove the workaround, since the app does not work around library faults. If the rule covers
  only `TextBox` widgets and not raw `<input>`s, say so here, and keep it.
- Turn the pinned FAULT test into a regression test:
  - after the click, the value is 0.25, the focus has gone, and the field shows the model's
    value;
  - B then switches to paint mode;
  - one undo step restores the opacity.
- Also test the refused case: a read-only field resets. After stage 3 a read-only field is
  disabled, so use a value the setter refuses, or a test property.
- Run `test:tracked` if the fix touches the tool path.
- The arrow-key scrolling entry in `todos.md` waits on J65. Note there that J65 is done, and leave
  the entry open.

## Stage 5. J55: the refusal clears after 4 seconds

Status: done.

- `PaintAppState.refusalTimeout` (4000 by default) is the delay. `showRefusal` starts the timer,
  a second refusal restarts it, and `clearRefusal` cancels it.
- New (`createNewFile`) and a load (`loadFileSync`, once the file has been checked) call
  `clearRefusal`, which also clears the text. A refusal about the old picture should not stay on
  the status line of the new one, and both normally come through a command attempt that clears
  it anyway.
- `paint/uxmodel/page.ts` sets the delay to `Infinity`. J103 is on the task list.
- Tests: `tests/paint/refusal_timeout.test.ts` (fake timers: shown at 3.9 s, gone at 4 s,
  restarted, cancelled by an attempt, a load and New, off at `Infinity`), and a Playwright check in
  `layers.spec.ts` that sets 200 ms and sees the status line clear.

- `showRefusal` (`paint/core/appstate.ts:162`) sets `lastRefusal`. `clearRefusal` clears it, and
  only `toolstack.onAttempt` calls that. A control edit that runs no command leaves a stale reason
  on the status line.
- Build:
  - the app state holds the delay, 4000 ms by default, and a test can set it. `Infinity` turns the
    timeout off;
  - `showRefusal` starts the timer, and the timer calls `clearRefusal`;
  - a second refusal restarts the timer;
  - `clearRefusal` cancels the timer;
  - a load or New that replaces the state cancels it too, so no timer outlives the state it reads.
- **The UX model has no way to declare a write made by a timer.**
  - A change between two inputs is a fault, "changed outside any input", unless `openBefore`
    holds (`trace.ts:270-280`). `finishesLater` is per command (J82).
  - So a recorded session with more than 4 s between a refusal and the next input would report
    `violated`, depending on timing.
  - For now the uxmodel page (`paint/uxmodel/page.ts`) sets the delay to `Infinity`. Recorded
    sessions then see what they see today.
  - Add a new item, J103, to the task list: the model cannot describe a timed write, and the
    paint app's refusal timeout is switched off while recording because of it.
- `settleState` does not count app timers, so the settle check does not wait on this one.
- Tests:
  - a vitest test with fake timers: shown, still there at 3.9 s, gone at 4 s, restarted by a
    second refusal, cancelled by an attempt, cancelled by a load;
  - a Playwright check sets a short delay, about 200 ms, through the app state, and sees the status
    line clear. Do not use `page.clock`: it fakes `setTimeout` and rAF for the whole page, which
    stalls the path-watch flush and the screen's update pass.
- These read `lastRefusal` after a refusal. Each must still pass, at the default delay and with
  real time:
  - `brush_typed_replace.spec.ts:277`, `layers.spec.ts:179`, `faults_pinned.spec.ts:300-315`;
  - `uxmodel_review_sessions.spec.ts` U12 (`:242`) and U14 (`:301`), and the rules in
    `uxmodel_rules.ts:134-185`;
  - `tests/paint/refusal_clears.test.ts`, `notification.test.ts`, `visible_state.test.ts`;
  - the kept views `tests/uxadapter/views/paint.*.txt` (notification, writes_unseen).
  - If a spec is slow enough to cross 4 s, have it set the delay to `Infinity` rather than race.

## Stage 6. J70: pan, zoom and layout stay out of `doc.unsaved`

Status: done.

- The comment on `unsaved` in `paint/model/document.ts` and the doc comment on
  `withAttemptWrites` in `paint/uxmodel/declarations.ts` (where `changesOnlyTheView` is read)
  record the decision. The `ViewOp` class's own doc comment already said the same.
- `files.spec.ts` has a J70 test: a middle-button pan, a wheel zoom and a drag of an inner area
  border leave `doc.unsaved` false, and a save, New and an open bring the views back. The border
  drag was cheap, so it is covered.

- `doc.unsaved` is `doc.edited || tools.changedSinceOpened()`. View ops and layout changes mark
  neither, but a save writes them. This is intended: looking at a picture is not work to be asked
  about, as in Blender.
- No UX model rule reports the gap. The only `doc.unsaved` rule is `paint.new-keeps-unsaved-work`
  (`uxmodel_rules.ts:95-160`). View ops are left out on purpose (`declarations.ts:340-351`,
  `ViewOp.changesOnlyTheView`). Paint has no user-facing docs on unsaved work.
- So the record is:
  - extend the existing comment on `unsaved` (`paint/model/document.ts:211-212`) to say that the
    view and the layout are left out on purpose, and why;
  - add a sentence to the `changesOnlyTheView` declaration in `declarations.ts`, pointing at J70.
- Add a test that a pan and a zoom leave `doc.unsaved` false, and that a save after them still
  writes the view.
  - An area resize is `AreaResizeTool`, a `ToolBase` started with `.start()`, and never on the
    toolstack (`FrameManager_ops.ts:32-58`), so it cannot mark the document. A Playwright drag of
    a border covers it, if cheap. Otherwise note it here and skip it.

## Stage 7. Records, checks, review

Status: in part. The task list, section 9 of the implementation plan, the kept views and the
paint suite at the tip are done. Typecheck, the unit tests, `test:tracked` and lint were run as
each stage was committed. The per-commit checks, the fresh-agent review and the landing are the
owner's.

- **Kept views.** They were regenerated once, on port 5071, after moving
  `paint/artifacts/uxmodel/traces` aside (no `playwright/paint/spec-traces` existed). The steps:
  - `pnpm run build`;
  - `UXMODEL_RECORD_SPECS=1` over `playwright/paint`;
  - `UPDATE_VIEWS=1` over `playwright/paint/uxmodel_`;
  - `UXMODEL_TRACE_RUN=1 UPDATE_VIEWS=1` over `uxmodel_trace_run.spec.ts`;
  - `UPDATE_VIEWS=1` over `tests/paint/notification.test.ts`.
- **The view diff.** Only `tests/uxadapter/views/paint.sizes.txt` changed, in two lines.
  - `paint_properties/prop:doc.width` and `prop:doc.height` measure 28 px on their shorter side
    where they measured 25. Stage 3 disabled the two fields. `updateDisable` copies the base
    theme's `disabled` record onto the disabled `numslider-x` as inline style, and that record
    carries a border, so the slider grows from 25 to 28 px high. The text box beside it stays
    25 px. No other kept view changed: the notification, writes-unseen, findings and trace views
    are the same, which is what stage 5 expected with the uxmodel page's delay at `Infinity`, and
    the J65 commit leaves no mark in them.
- **Other kept-view files.** Git lists the other `tests/uxadapter/views/paint.*.txt` files as
  modified after regeneration, but only their line endings differ (the regeneration writes LF),
  and they were not committed.

- Check off J23, J24, J55, J65 and J70, and the read-only item, in
  [the task list](ux-model-lint-tasklist-stage4.md). Each line names its commit or this plan.
- List the library fixes in section 9 of the implementation plan.
- Regenerate the paint UX model's kept views once, here, not at each stage. Stages 3, 4 and 5 may
  each change them. Use the steps in the stage 4 record, with port 5071. Read the whole diff and
  explain each change in this plan.
- Run every commit on the branch through the per-commit checks: `pnpm run typecheck`,
  `pnpm run test`, `pnpm run lint:check`, and the submodule's gitlink. Prose lint stays at 5
  findings.
- Run the paint Playwright suite at the tip.
- A fresh agent reviews the branch. Its findings are fixed or recorded here.
- Land by rebasing onto master and fast-forwarding. Rebuild the main checkout's bundle after
  landing. Ask the owner before pushing.

## Left open

- **J23: decided 2026-12-16.** The read recorder does not join `toolActivity`. `ReadRecorder`
  and `canRunReads` are exported from `path.ux/uxadapter`, and the input tap has its own entry,
  `path.ux/uxadapter/input_tap`, since it must load before path.ux. Paint has no deep import left.
- **J23.** The `path.ux/uxadapter` entry still re-exports `onToolEvent`, `setActivityTracking`
  and `ToolEvent` from source, so an app that runs the prebuilt bundle and imports the uxadapter
  still gets a second copy of `activity.ts`.
- **Read-only widgets.** `Check`, `IconCheck`'s mouse press, the arrow keys of the two slider
  classes, and `TextBox` act on input while disabled. For a read-only property the refusal in
  `setPathValue` undoes it, but a consumer who disables one of these for another reason still
  gets the input. Each is a one-line guard; they were left for a separate change.
- **Read-only widgets.** A widget built directly (`container.slider(path)` and the like) on a
  read-only property is not disabled. Its write is still refused.
- **Read-only widgets.** The label `FORCE_PROP_LABELS` adds beside the widget, and the `con.label`
  that `PUT_FLAG_CHECKS_IN_COLUMNS` adds for a flags property, are not disabled.
- **Read-only widgets.** A direct `api.setValue` on `curve.active.deg` is not refused. Only
  `setPathValue` checks the enclosing property; the api itself does not.
- **Read-only widgets.** `UXMeta.enabled`, applied when a widget's meta tag is deserialised,
  could set a read-only widget enabled again.
- **J65.** The rule covers `TextBox` widgets that edit a datapath, their own or their owner's
  (since 2026-12-16). An unbound `TextBox` and raw `<input>`s keep the old behaviour, so paint's
  F26 workaround for the layer rename box stays.
- **J65.** The press keeps its effect only because the commit finishes in microtasks. A commit
  whose `canRun` or `exec` awaits a timer would still hold the lock when the press arrives, and
  paint would drop the press as F25. Option 2 (the press waits for a commit it caused) would be
  needed then.
- **J65.** The press keeps its effect only while no earlier tool, and no earlier commit
  waiting on an async `canRun`, holds the toolstack. Otherwise the commit queues and paint drops
  the press as F25.
- **J65.** A touch or pen contact counts as a primary press. One that starts a scroll or a pinch
  now blurs the box, which also dismisses a soft keyboard.
- **J65.** A press on a panel's scrollbar is a press outside the box, so it commits the value and
  blurs the box.
- **J65.** An ordinary blur (Tab, or a press on an element that takes the focus) of a plain bound
  `TextBox` holding an invalid number still flashes and takes the focus back. Only the
  press-outside path lets it go.
- **J65.** A popup is exempt only when the focused box's owner chain reaches it, since path.ux
  popups record no owner.
- **Read-only widgets: decided 2026-12-16.** A disabled `numslider-x` took a border from the
  base theme's `disabled` record and grew 3 px on every side, which moved paint's width and
  height fields in the sizes view.
  - The owner's rule: a disabled widget keeps its layout size. A small difference in how it looks
    is allowed when there is a UX reason for it.
  - Cause: `updateDisable` wrote the record's `border-style: solid` into the element's css, but
    its `border-width: 1` is a bare number, which css drops, so the border took the default
    `medium` width of 3 px.
  - Fixed in a7b76086 (library) and ff4dd849 (paint theme):
    - `updateDisable` keeps a box-size key (border width and style, padding, margin, width,
      height) out of the element's css. It still reaches `getDefault`, so a widget drawn on a
      canvas can draw it.
    - A disabled `Label` keeps its own font and takes only the disabled colour. It used to switch
      to `DefaultText`.
    - Paint's disabled text uses a dimmed body font, at the enabled text's 13 px. It was the
      12 px `dimFont`, which narrowed a disabled button by 2 px and a slider by 1 px.
  - Paint now has no widget whose layout size changes when it is disabled, measured on every
    widget type in the default layout. The layer move-down button no longer shrinks to 19.31 px
    when disabled, so the model's one violated finding (`house.min-target`) is gone.
