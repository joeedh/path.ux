# Widget undo runs: one step per user action

Fixes J85, J86 and J98 of [the stage 4 task list](ux-model-lint-tasklist-stage4.md). Branch `uxmodel-undo-runs`.

## Status

- [x] Stage 1. This plan, pressure tested and committed. The review (a fresh agent, 2026-12-13) found the number field's text box writing a second time per key, the focus kept in the picker's box through a field drag, a commit that lands after the next press, popups out of reach of the per-widget switch, and a misplaced break in the plan for `NumSliderSimpleBase`. All are folded into the audit above.
- [ ] Stage 2. The library change and its vitest tests, in its own commit.
- [ ] Stage 3. The paint app's J85, J86 and J98 pins flipped into regression tests, and the three entries marked done in the task list.
- [ ] Stage 4. The UX model's kept views regenerated, and every changed line explained.
- [ ] Stage 5. Checks on every commit of the branch, and the paint Playwright suite at the tip.

## The policy (owner's decision)

- By default each discrete user action on a widget is its own undo step. The actions are a click, a click on a slider's arrow, an arrow key press, a typed value committed with Enter, Tab or blur, a paste, and the start of a drag.
- A continuous drag is one step, from its press to its release.
- An app that wants consecutive edits merged opts in, either app-wide or for one widget.
- J98: a colour typed into the colour picker's text box and committed is its own step. It does not fold into the drag before it.

## How a run works today

- A bound widget writes through `setPathValueUndo` (scripts/core/base/ui_base_datapath.ts). It builds a `DataPathSetOp` whose id is `<widget _id>:<widget pathUndoGen>`, and calls `toolstack.foldOrExec`.
- `foldOrExec` folds the new op into the head of the stack when both are the same class and their `foldKey()` matches. The key is mass-set path, data path, property type and that id.
- `UIBase.undoBreakPoint()` bumps `pathUndoGen` on the widget and on every parent widget. The next write then has a new key and starts a new step.
- So two writes through one widget fold unless something calls `undoBreakPoint` between them. Only a few places do: the end of a slider drag, the press on the colour picker's saturation field, a button press, and the rich text editor's own runs.

## The change

- `UIBase.beginUndoStep()` is a new method. A widget calls it when a discrete user action starts, before the action's first write. It calls `undoBreakPoint()` unless consecutive edits merge for that widget, in which case it does nothing.
- `UIBase.mergeConsecutiveEdits` is a new static, `false` by default. It is the app-wide switch, in the style of `UIBase.dataPathPolling`.
- `mergeConsecutiveEdits` is also a new instance accessor, the per-widget override. Setting it to `true` or `false` on a widget overrides the static for that widget and for every widget inside it. Reading it gives the resolved answer: the widget's own setting, then the nearest parent's, then the static. Setting it to `undefined` clears the override. Parents are walked as `getUseDataPathUndo` walks them. Unlike `useDataPathUndo`, the setting is not copied onto a child when it is added; it is only read through the walk.
- With the switch on, the new calls to `beginUndoStep` are skipped, and the break points that existed before stay unconditional. Widgets then behave as they did before this change, with two exceptions, both intended:
  - A slider's release break now runs after the drag's last write rather than before it, so a drag that writes at its release (or a `VectorPanel` axis drag) is one step where it used to leave two.
  - A number field (`SliderWithTextbox`) gives fewer steps than before, because its text box no longer writes each key beside the slider. That fix does not depend on the switch. Two typed values gave 4 steps before and give 1 now; a realtime edit ended by Escape gave 2 and gives 1.
- The resolution helper lives in scripts/core/base/ui_base_props.ts, which the `pathux` barrel does not `export *`. The new public API is the static, the accessor and the method, all members of `UIBase`. They add no name to the barrel; checked by diffing the sorted `Object.keys()` of the built dist/pathux.js against master.
- scripts/core/ui_base.ts is already over 35 KB (37.8 KB on master). This change adds only the member declarations there, with their doc comments, and puts the logic in ui_base_props.ts. Splitting ui_base.ts is outside this plan.

## The audit

Every widget under scripts/widgets, scripts/core and scripts/menu that writes through `setPathValue` (and so through `setPathValueUndo`). Each entry says what writes, when, and what this change adds.

- `NumSlider` (numslider-x; the roller slider and the inner slider of `NumSliderWithTextBox`), scripts/widgets/ui_numsliders.ts.
  - A click on an arrow writes once (`_on_click`). It never broke the run, so two clicks folded (J85). Adds `beginUndoStep` before the write.
  - Left, Right, Up and Down keys write once each, with no break. Adds `beginUndoStep`.
  - A drag writes on every move when realtime, or once at release. It broke at release and not at the press, so a drag folded into an arrow click or key press just before it. Adds `beginUndoStep` at `dragStart`.
  - The release break ran before `cancel()`, which makes the drag's last write and fires `on_change`. A non-realtime drag's one write, and a `VectorPanel`'s write of the whole vector from `on_change`, then landed in a step of their own, so a drag left two steps. The break now runs after `cancel()`, at a release and at a second press.
  - A press on an arrow writes once, and moving 13 px from it turns the press into a drag. That is one gesture, so `dragStart` takes no new step when it continues such a press.
  - A double click swaps in a text box, and a commit writes once. Adds `beginUndoStep` before the write.
  - A paste (`clipboardPaste`) writes once. Adds `beginUndoStep`.
- `NumSliderSimpleBase` (numslider-simple-base-x; the inner slider of `NumSliderSimple`), same file.
  - A press starts a drag and writes at the press. It broke at release only. Adds `beginUndoStep` in `_startModal`, inside its `if (!this.modal)` test. A second press during a drag reaches `_startModal` again and writes before the "Double call" return, so a call at the top of the method would split the drag. The release break ran before `end()`, which makes a non-realtime drag's one write, so such a drag left two steps; it now runs after.
  - Left and Right keys write once each, with no break. Adds `beginUndoStep`.
- `SliderWithTextbox` (`NumSliderSimple` and `NumSliderWithTextBox`), same file.
  - Its text box commits through the inner slider's `setValue`, so the inner slider is the writer, and the text box is its sibling. A break in the text box reaches its parents and never the slider. Adds listeners on the text box's input, once in the constructor since `rebuild()` runs many times. A `focus` calls `beginUndoStep` on the inner slider. A `pointerdown` does so only when the head of the undo stack is none of the runs the slider and its parents were in at the box's last key, so a click that moves the caret keeps one typed value one step. The parents count because some of them write for the field: a vector panel writes the vector from its axis field's callback, and a colour picker writes the colour from its HSV, RGB and CMYK fields. `continueKeyRunOnPress` in ui_base_datapath.ts holds this rule for both text boxes.
  - The text box was a second writer. `update()` copies the datapath onto it, and `updateTextBox()` copied the composite's `realtime` (true by default) onto it, so each key wrote twice: once through the text box with its own id, and once through the slider. The two ops alternate at the head of the stack and never fold, so a realtime session left about two steps per key. The paint app works around it in paint/editors/typed_number.ts. Fix: the text box is never realtime itself. The composite's own handler applies each key through the slider when the composite is realtime, read at each key, so `realtime` set after the build applies too (it used to be read once in `rebuild()`).
  - A value typed and not committed, then an arrow press on the slider: the press writes, and `updateTextBox` replaces the box's text with the slider's new value, so the typed value is discarded and the blur writes nothing new. This is as on master. Skipping `updateTextBox` while the box has the focus would keep the typed text, but the blur would then write it over the press, so it is left as it is.
  - A value typed after such a press (the press calls `preventDefault`, so the box keeps the focus) is committed at the blur. Adds `beginUndoStep` on the slider before the commit in `onend`, so the press and the typed value are two steps.
- `TextBox` (textbox-x), scripts/widgets/ui_textbox.ts.
  - Writes at commit (Enter, Tab, blur), or on each key when realtime. Nothing broke the run, so two committed values folded. Adds `beginUndoStep` when the input takes focus, so each editing session is one step. A paste into the box is part of the session it lands in.
  - A press on another control can keep the focus in the box: the colour picker's fields call `preventDefault` on `mousedown`. Typing in the picker's box, dragging a field, then clicking back into the box gives no new `focus`, and the typed colour would fold into the drag. Adds `beginUndoStep` at a `pointerdown` on the input as well, but only when the head of the undo stack is not one of the runs the box and its parents were in at its last key. A click that moves the caret in the middle of a session therefore keeps the session one step, and a press back in after another control wrote starts a new one.
  - A commit that writes once (not realtime) also calls `beginUndoStep` just before it, for the same reason as the number field above.
- `TextArea` (text-area-x), scripts/widgets/ui_textarea.ts.
  - Writes on each key (realtime), after an idle pause, and at blur. Nothing broke the run. Adds `beginUndoStep` at focus, so each focus session is one step.
- `RichTextArea` (rich-text-area-x), scripts/widgets/richtext/textarea.ts.
  - Writes after each change of its editing session. Its editor already calls `undoBreakPoint` at its own run boundaries (scripts/widgets/richtext/editor.ts), and the break reaches the text area as a parent. Left as it is.
- `Check` (check-x), scripts/widgets/ui_widgets.ts.
  - A press (or Enter or Space) toggles and writes once. Nothing broke the run, so two clicks folded into one step that changed nothing. Adds `beginUndoStep` before each toggle. The checks of `checkenum` are `Check` or `IconCheck` widgets, so they are covered too.
- `IconCheck` (iconcheck-x), same file.
  - A press writes once (`_on_press`). Adds `beginUndoStep`.
- `ValueButtonBase`, same file.
  - Writes from its `value` setter, which only code calls. `NumSlider` is its one subclass and overrides the setter. No user action reaches it, so no change.
  - `IconCheck`'s Enter and Space go through `click()`, which toggles `checked` and writes nothing (an existing fault, left alone).
- `DropBox` (dropbox-x; `listenum` and the enum form of `prop`), scripts/menu/dropbox.ts.
  - A pick in its menu writes once. Adds `beginUndoStep` before the write.
- `VectorPanel` (vector widgets), scripts/widgets/ui_widgets2.ts.
  - Writes the whole vector from its axis sliders' `on_change`, and from the uniform slider. The sliders are its children, so their `beginUndoStep` reaches the panel through `undoBreakPoint`'s walk up the parents. No change of its own.
  - An axis drag left two steps, even when realtime: the slider's release break ran before `cancel()` fired `on_change`, and the panel's write from it started a new step. Fixed in `NumSlider` (above).
- `ColorPicker` (colorpicker-x), scripts/widgets/ui_colorpicker2.ts. Every field writes through the picker's own `_setDataPath`, so the picker is the writer.
  - The hue field writes at its press and on each move. It never broke, so a hue drag folded into the drag before it (J86). Adds `beginUndoStep` at the press, and before each Left or Right key.
  - The saturation and value field already breaks at its press (mousedown and touchstart). That stays unconditional. Adds `beginUndoStep` before each arrow key.
  - The HSV, RGB and CMYK sliders are `NumSlider` or `NumSliderWithTextBox` children of the picker, so their breaks reach it.
  - The text box (`cssText`) writes on each key that makes a valid colour, and again at blur. Nothing broke, so a typed colour folded into the drag before it (J98). The `TextBox` change covers it: the break at focus reaches the picker as a parent.
  - A paste (`colorClipboardPaste`, shared by the picker, its two fields and the button) writes once. Adds `beginUndoStep`.
- `ColorPickerButton`, same file.
  - Writes from `setValue` and `setRGBA`, which a paste or code calls. The popup it opens holds its own picker, which writes for itself. The paste is covered by `colorClipboardPaste`.
  - A popup's parent is the screen, so a per-widget `mergeConsecutiveEdits` on the button (or on a container around it) never reaches the popup's picker. The button copies `useDataPathUndo` onto the popup by hand; it now copies `mergeConsecutiveEdits` beside it. `VectorPopupButton` (ui_widgets2.ts) gets the same.
- `ListBox` writes through `execTool`, which never folds, so it needs no break.
- Out of scope: scripts/widgets/ui_curvewidget.ts and scripts/path-controller/curve/, which another session is rebuilding. The read-only guard in `setPathValue` and `setPathValueUndo` (J97) is not touched.

## What other apps see

- More undo steps by default. Repeated clicks, key presses and committed text values on one widget used to fold into one step. Each is now a step of its own. The owner has approved this.
- An app that wants the old folding sets `UIBase.mergeConsecutiveEdits = true` once at start-up, or sets `mergeConsecutiveEdits = true` on a widget or a container of widgets.
- `undoBreakPoint` is unchanged, and an app's own calls to it keep working.

## Tests

- tests/widgetUndoRuns.test.ts (vitest, happy-dom). Mounts each widget on a real `DataAPI` and `ToolStack`, drives the user action, and counts the steps on the stack.
  - Two arrow clicks on a `NumSlider` are two steps. Two arrow keys are two steps. A drag after an arrow click is a step of its own.
  - A `NumSliderSimpleBase` drag after a key press is a step of its own.
  - Two clicks on a `Check` and two on an `IconCheck` are two steps each.
  - Two picks in a `DropBox` are two steps.
  - Two committed values in a `TextBox` are two steps, and a realtime session is one.
  - Two committed values in a `NumSliderWithTextBox`'s text box are two steps.
  - A hue drag after a saturation drag in the colour picker is two steps, and so is a colour typed into its text box after a drag.
  - The switch: with `UIBase.mergeConsecutiveEdits` on, two arrow clicks are one step again. A widget's own `false` overrides the switch, and a container's `true` reaches the widgets inside it.
- Each test is checked against a mutation: the matching `beginUndoStep` call removed, or the method made to do nothing. The results go in the status section.
- playwright/paint/brush_undo.spec.ts: the FAULT pins J85, J86 and J98 become regression tests that expect two steps, and undo walks back one at a time.

## Results

Filled in as the stages land.
