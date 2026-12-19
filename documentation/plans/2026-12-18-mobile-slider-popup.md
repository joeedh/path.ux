# Plan: number sliders on a phone open a floating panel

Builds [the approved design](2026-12-18-mobile-slider-popup-design.md). The design's owner
decisions (Q1 to Q13) are final, and this plan does not reopen them. Branch `slider-popup` in the
worktree `C:\dev\path.ux-slider-popup`, with `scripts/path-controller` on a branch of the same
name.

Status: **done on 2026-12-18.** All ten stages landed on `master` and were pushed.

## Ground rules for every stage

- Each stage is one commit, or a submodule commit plus the parent commit that names it.
- Every commit passes `pnpm run typecheck`, `pnpm run test`, `pnpm run test:tracked` and
  `pnpm run lint:check`. `pnpm run lint:prose` stays at 5 findings.
- Prettier runs only on the files a stage touched.
- A stage that adds a barrel name updates `tests/fixtures/barrel-surface.json` in the same commit,
  and only with a name this plan lists. The intended additions are `SliderTrigger`,
  `SliderPanel`, `SliderRuler`, `SliderTrack`, `SliderRulerOp` and `SliderTrackOp`. The constant
  is `cconst.sliderPopups`, a field on an object the barrel already exports.
- No source file grows past 35 KB.
- Each stage's status is written here when it lands.

## Decisions this plan makes

The design left these to the plan.

- **Where the touch presentation lives.** It lives in the widget that writes: `NumSlider` (the
  roller) and `NumSliderSimpleBase` (the bar). `SliderWithTextbox` in touch mode packs its inner
  slider alone, without the text box. The inner slider draws the trigger, and knows it stands for
  a slider with a text box because its `pathOwner` widget is a `SliderWithTextbox`. Every write
  then takes today's route: datapath, `mass_set_path`, `pathOwner`, `on_change`, `realtime` and the
  run id all stay as they are.
- **The session owner.** The widget whose undo generation and interactive bracket a session uses:
  the value widget itself, or the `VectorPanel` for a vector component. `beginUndoStep` and
  `undoBreakPoint` walk up from a child, so a component's writes fold under the vector's run.
- **No `mergeConsecutiveEdits` copy.** The panel's parts never write. Every write goes through the
  slider, which already resolves its own setting by the parent walk, so the popup needs no copy.
- **Revert on the plain data API.** Revert writes the opening value, which folds into the
  session's step and leaves a step that changes nothing. This matches a cancelled realtime drag
  today (2026-12-17-touch-cancel.md, Q2). A model with `endInteractive` takes the step back,
  because Revert ends the bracket as cancelled. Dropping the step by undoing it would leave the
  session in the redo branch, which is worse.
- **The ruler's mapping.** The value moves by `dx × step × 0.1 × slideSpeed`, raised to
  `expRate` unless the slider has `linear`, smoothed by `MovingAvg(8)` for touch and `MovingAvg(2)`
  otherwise (ui_numsliders.ts:759, :835-848). The desktop roller also drops every move that comes
  within 35 ms of the last one (:825-828), so its speed depends on the event rate. The ruler keeps
  every move, so the ticks stay 1:1 under the finger.
- **An undo or redo while a panel is open.** `ToolStack` gains a small listener list called at the
  start of `undo()` and `redo()`, before the history lock is taken. The panel listens while open
  and closes itself, which ends the bracket and breaks the run before the undo runs. This is the
  only path-controller change.
- **Paint's F19 (a value typed for a replaced document).** The panel dispatches two events on the
  outer slider widget (the one `prop()` returned): `slidertypedbegin` when its field takes the
  focus, and a cancelable `slidertypedcommit` (`detail: { value }`) before it writes a typed value.
  A cancelled commit is dropped. Paint's `typedOnEnter` listens to both and cancels a commit made
  after a replacement, as it does for the text box. These follow the root CLAUDE.md's move to DOM
  events.
- **The panel's field** is a plain `<input>` in the panel's shadow root, not `textbox-x`. The panel
  needs `inputmode`, the ± button, a flash without a write, and the commit rules in the design,
  and `TextBox` carries datapath and realtime behaviour the panel must not have.
- **Disabled help (Q10).** The trigger builds its text the way `helpText` does (description, then
  "Unavailable: reason" from the slider's `StdUXMeta`) and shows it with
  `ToolTip.show(text, screen, x, y, timeout, true)`. If importing `helpText` from
  `screen/tooltip_viewer.ts` into a widget module makes an import cycle, the trigger keeps a local
  copy of those few lines.
- **Q8 scope.** Only `NO_NUMSLIDER_TEXTBOX` changes. A simple slider built with that flag becomes
  `numslider-simple-base-x`. `cconst.useNumSliderTextboxes = false` still leaves simple sliders with
  their text box, since the owner approved the flag and not the constant.
- **A slider inside a popup (Q11)** is found by walking `parentWidget` for a `PopupContainer`. The
  walk runs at each `update()`, so a slider built before its popup attaches it still switches.
  "body" applies only when the walk or the constant turns the touch presentation on; on the
  desktop a slider in a popup stays inline (pressure test 1). The walk is skipped when the constant
  resolves false and no widget has set `sliderPopup` (a module counter), so the desktop pays nothing
  per update.
- **Closing ends a running drag first.** `close()` ends a running op with `modalEnd(false)` (its
  writes stand), then ends the bracket and breaks the run. While an op runs the outside-press
  listener ignores every pointer, so a second finger cannot close the panel under the drag
  (pressure test 2).
- **Notifications** to the trigger and the panel come from `setValue` and `updateFromPath`, not
  from `_redraw`, which returns early for good once its canvas is hidden (pressure test 5).
- **Q4** clears `FORCE_PROP_LABELS` and sets `NO_PROP_LABELS` on the slider, since `prop()` ORs its
  packflag back after `addPropLabel` returns (pressure test 3). It is decided at build time, so
  setting `sliderPopup` after a build does not move a label strip.
- **`realtime`** is read from the inner slider, not the outer widget, as the desktop drag does.
- **Typed-value events**: `slidertypedbegin` fires at the field's focus and again at its first
  input, matching paint's text box (pressure test 19). A commit after Escape is a no-op, and a
  session commits at most once.
- **Fast taps**: when a pointer lifts before the op's `modalStart`, the panel remembers it and the
  op ends at once inside `modalStart`, so no pointer-less global modal is left holding the app.
- **Oversized files.** `scripts/core/ui.ts` (42 KB) and `scripts/core/ui_base.ts` (39 KB) are
  already over 35 KB. This plan adds only thin accessors to `ui_base.ts` and puts the walk in
  `ui_base_props.ts`, and Q4's decision in a helper. Splitting those two files is a separate
  refactor for the owner to schedule.

## Files

- `scripts/widgets/numslider/` (new): the split of `ui_numsliders.ts` and the touch parts.
  - `shared.ts`: helpers the slider modules share (`loadNumConstraints`, the canvas observer,
    `hasProvenLayout`, `endRemovedDrag`, `updateSliderFromDom`). Never `export *`-ed.
  - `roller.ts` (`NumSlider`), `simple.ts` (`NumSliderSimpleBase`), `textbox.ts`
    (`SliderWithTextbox`, `NumSliderSimple`, `NumSliderWithTextBox`, `NumSliderTypes`).
  - `touch_mode.ts`: `sliderPresentation(widget)` ("inline", "trigger" or "body"), the
    `sliderPopups` resolver, and the `SliderTarget` adapter the panel and ops read and write
    through. Never `export *`-ed.
  - `trigger.ts` (`SliderTrigger`, `numslider-trigger-x`).
  - `panel.ts` (`SliderPanel`, `slider-panel-x`), `panel_place.ts` (pure placement maths),
    `panel_parts.ts` (value row, step buttons, Fine chip, switcher) if `panel.ts` nears 35 KB.
    `panel_place.ts` and `panel_parts.ts` are never `export *`-ed.
  - The barrel gains the six values above and **no types**: option types, host interfaces and
    test seams live in modules that are never re-exported (pressure test 9).
  - `bodies.ts` (`SliderRuler`, `slider-ruler-x`; `SliderTrack`, `slider-track-x`).
  - `ops.ts` (`SliderRulerOp`, `SliderTrackOp`).
- `scripts/widgets/ui_numsliders.ts`: becomes the public module, `export *` from the class modules
  and the four new widget and op modules, plus `sliderDomAttributes` and `SliderDefaults`.
- `scripts/core/utils/container_prop.ts`: Q8.
- `scripts/core/ui.ts`: `addPropLabel` packs a trigger slider bare in the touch shell (Q4).
- `scripts/core/ui_base.ts`, `scripts/core/base/ui_base_init.ts`, `ui_base_props.ts`: the
  `sliderPopup` property and its parent walk, next to `mergeConsecutiveEdits`.
- `scripts/core/base/ui_base_datapath.ts`: export `isReadOnlyPath` (not on the barrel route).
- `scripts/config/const.ts`: `sliderPopups: boolean | "auto"`, default `"auto"`.
- `scripts/screen/FrameManager_popup.ts`: `PopupContainer` options for a swallowed outside press
  and an Escape hook.
- `scripts/widgets/ui_widgets2.ts`: `VectorPanel` touch layout, `VectorPopupButton` on release.
- `scripts/core/theme.ts`: the `numslider_touch` record.
- `scripts/path-controller/toolsys/toolstack.ts`: history listeners.
- `paint/core/theme.ts`: `numslider_touch` and the vars `inset`, `touchValueFont`,
  `touchTitleFont`. `paint/editors/typed_number.ts`: the F19 listeners.
- Tests: `tests/sliderPopup/*.test.ts`, `playwright/paint/slider_popup.spec.ts` (added to the
  Mobile Chrome project's `testMatch`).
- Docs: `documentation/container.md` § Sliders, `theming.md`, `toolsystem.md`, and section 9 of
  `documentation/plans/2026-12-04-paint-app-implementation.md`.

## Stage 1: split `ui_numsliders.ts`

Status: done.

- Move the classes into `scripts/widgets/numslider/` as listed above, with no change of
  behaviour. `ui_numsliders.ts` keeps exactly today's exports.
- Imports elsewhere of `../widgets/ui_numsliders` keep working unchanged.
- Tests: the full unit suite; `barrelSurface.test.ts` unchanged; a sorted `Object.keys()` diff of
  `dist/pathux.js` against a build from `master`.

## Stage 2: `NO_NUMSLIDER_TEXTBOX` applies to simple sliders (Q8)

Status: done.

- `sliderImpl` (container_prop.ts:480-497) builds `numslider-simple-base-x` for a simple slider
  with the flag. `NumSliderTypes` gains `NumSliderSimpleBase`.
- `NumSliderSimpleBase` has to stand alone on the desktop: check its width, its `name`, its
  `decimalPlaces` setter and `_redraw` from `sliderImpl`, and fix what a bare one lacks. It ignores
  an unresolved path today (:1408-1410); give it `ValueButtonBase`'s `internalDisabled` handling.
- **Behaviour**: a desktop simple slider built with the flag loses its text box. Approved as Q8.
- Tests (unit): the element built for each of the four style and text box cases; a bare simple
  slider writes its datapath and makes one undo step per drag, like the one inside
  `numslider-simple-x`.
- Docs: container.md's slider table.

## Stage 3: library hooks the panel needs

Status: done. Two commits: the submodule, then the parent.

- **path-controller**: `ToolStack.addHistoryListener(fn): () => void`, called with `"undo"` or
  `"redo"` at the start of `undo()` and `redo()`, before `protect`. A listener that throws is
  reported and skipped. Unit test in the submodule's tests if it has them, otherwise in
  `tests/sliderPopup/history.test.ts`.
- **PopupContainer** (FrameManager_popup.ts):
  - `swallowOutsidePress(passThrough?: (path: EventTarget[]) => boolean)`: listens on `window` in
    the capture phase. A pointerdown outside the popup closes it. Unless `passThrough` accepts the
    event's composed path, the press also stops there: `stopPropagation`, `preventDefault`, and the
    same pointer's `pointerup` and `click` are swallowed too, so a release-acting control never
    sees half a press.
  - `ignoreOutsidePress?: () => boolean`, read first, so a drag that leaves the panel does not
    close it at its release.
  - `escapeCloses?: () => boolean`, read before Escape closes the topmost popup. The panel answers
    false during a drag or a typed edit, whose own Escape handling then runs alone.
  - Existing popups do not set these, so nothing else changes.
- **`isReadOnlyPath`** exported from ui_base_datapath.ts, which the barrel does not reach.
- Tests (unit): a swallowed press reaches no listener below the popup; a pass-through press closes
  and reaches its target; a drag's release outside does not close; Escape with the hook false does
  not close; the history listener runs before the undo.

## Stage 4: the target, the bodies and the drag ops

Status: done. The theme record gives `PressedBG`, `DisabledBG` and `DisabledText` keys in place of the design's `pressed` and `disabled` sub-records, since the trigger and panel draw with CSS, not `getDefault`'s sub-record lookup.

- **`SliderTarget`** (touch_mode.ts) reads a value widget: value, range, `uiRange`, step (with
  `isInt` making it at least 1, and `stepIsRelative` working it out from the current value),
  `decimalPlaces`, units, `editAsBaseUnit`, radix, `expRate`, `slideSpeed`, `linear`, `realtime`,
  `sliderDisplayExp`, `disabled`, read-only, the name, and the style (roller or simple). It
  writes with `setValue(value, fire, write, check, round)` on the value widget, and holds the
  session owner.
- **`SliderRuler`** (`slider-ruler-x`): a 56 px inset strip drawn with CSS gradients (minor ticks
  every `RulerTickSpacing`, every `RulerMajorEvery`-th longer), a needle with a triangle, faded
  ends, and a hatched stop past a hard limit. `offset` slides the ticks; the stop shows when the
  value sits at a finite end.
- **`SliderTrack`** (`slider-track-x`): a 6 px bar with fill, a 28 px thumb, the eight division
  ticks under `sliderDisplayExp`, and the "›" mark when the value lies past `uiRange`.
- **`SliderRulerOp`** and **`SliderTrackOp`**: `is_modal`, `UndoFlags.NO_UNDO`, registered as
  `PanZoomPanOp` is (ui_panzoom.ts:358-426), toolpaths `numslider.ruler` and `numslider.track`.
  - Built with the panel and the press event, and started with
    `ctx.toolstack.execTool(ctx, op, event)`.
  - `on_pointermove`: works out the value, has the panel show it, and with `realtime` on writes
    it through the target (`fire` true). The ruler uses the mapping above. The track moves the
    thumb to the finger at the press; with Fine on it moves relative to where it was, at a tenth
    of the rate.
  - `on_pointerup`: with `realtime` off, the one write; then `modalEnd(false)`.
  - The ops talk to a narrow `SliderDragHost` interface (`target`, `fine`, `show(value)`,
    `dragEnded()`) declared in touch_mode.ts, so stage 4 compiles before the panel exists.
  - `on_pointercancel` and Escape: write the press value with `round` false, then
    `modalEnd(true)`. Enter and Space finish as a release does.
  - `modalEnd` clears the panel and target pointers.
  - A second finger goes to `on_extrapointerdown`, which the ops do not define.
- Theme: the body keys of `numslider_touch` land in core/theme.ts with this stage.
- Paint: add `numslider.ruler` and `numslider.track` to `toolSorts` in
  paint/uxmodel/declarations.ts (next to `panzoom.pan`) and to `NOT_EDITS` in
  paint/core/toolstack.ts, or a no-op drag marks the picture edited and the uxmodel schema spec
  gains an issue (pressure test 7).
- Tests (unit, `tests/sliderPopup/ops.test.ts`): the ruler's value after a drag with and without
  `linear`, Fine, a hard stop; the track's value at a press, under `sliderDisplayExp`, with Fine;
  a cancel restores the press value; `realtime` off writes once at the release; each op ends with
  the modal stack empty and nothing pushed on the undo stack.

## Stage 5: the panel

Status: done.

- **`SliderPanel`** (`slider-panel-x`) shows one `SliderTarget`, or several with a switcher:
  - header: name, Revert ("Revert to 12", shown once the value differs from the opening one), Done;
  - value row: the value at 24 px and its unit at 17 px, in a field or as text with a keyboard
    button; a ± button beside a field whose range goes below zero;
  - body: ruler or track between two 44 px step buttons;
  - footer: the Fine chip and the range caption ("1 to 500 px", "0 or more", "No limit", "At the
    minimum, 0.01", "Past the slider's range (0 to 1)"), or the refusal while disabled.
  - A simple slider with no finite visible range gets the ruler.
- **Opening** (`SliderPanel.open(target, anchor)`):
  - closes any other open panel (one module-level slot);
  - makes a popup with `screen.popup(anchor, x, y, false, 0)`, calls `swallowOutsidePress` with a
    pass-through for a press on another `SliderTrigger`, and sets the Escape and drag hooks;
  - places the panel (below; else above; else pinned 8 px over the viewport's bottom edge;
    centred across and kept 8 px inside), against `window.visualViewport`, falling back to
    `innerWidth` / `innerHeight`, and again on its resize and scroll;
  - `owner.beginUndoStep()`, then `owner.beginPathInteractive()`;
  - subscribes to the history listener; moves focus to the panel root.
- **Writes** go through the target with `fire` true. The panel never calls `beginUndoStep` or
  `undoBreakPoint` mid-session.
- **Step buttons**: press shows pressed, release over it steps once, cancel or release off writes
  nothing, no repeat; disabled at a hard limit; labelled with the step if it fits in five
  characters, else "−" and "+".
- **Typing** (Q5, Q7): a tap on the field or the keyboard button focuses the field and selects its
  text. Enter, the keyboard's Done key, the panel's Done and a blur commit; Escape puts the text
  back and leaves the field. Parsing follows `swapWithTextbox` (units through `units.parseValue`,
  radix 2 as `0b…`, radix 16 as `…h`). A bad value flashes and keeps the focus. A value past the
  hard range is clamped and the field shows the clamped value. `inputmode` is `numeric` for radix
  2, `text` for radix 16, `decimal` otherwise.
- **Typing layout**: while the field has focus, the body and the Fine chip hide, the caption reads
  "<range>. Enter or Done applies it.", and the panel rests 8 px above the visual viewport's bottom
  edge.
- **Changes from elsewhere**: the value widget's `_redraw` (reached by `updateFromPath` and
  `setValue`) tells the panel, which shows the new value unless a drag or a typed edit runs.
- **Closing** commits: `owner.endPathInteractive(false)`, then `owner.undoBreakPoint()`, then the
  popup ends and focus returns to the trigger. It is reached by Done, an outside press, Escape
  with nothing running, another panel opening, a history move, the trigger leaving the document,
  and the path no longer resolving (the latter also disables the trigger).
- **Revert** writes the opening value (`round` false), ends the bracket as cancelled, breaks the
  run, and closes.
- **Disabled while open**: controls draw disabled and the footer shows the refusal.
- **Accessibility and meta**: `role="dialog"` named by the slider; labels on the step buttons
  ("Decrease by 1"); `aria-pressed` on Fine; Tab cycles inside; the root carries the slider's
  `title` and a copy of its `StdUXMeta`, so `pickDescribed` explains its parts as the slider.
- **No animation** on open or close, and the ruler does not coast.
- Theme: the panel keys of `numslider_touch`.
- Tests (unit, `tests/sliderPopup/panel.test.ts`, the panel opened directly on a stub popup
  host): one step per session for steps plus drags plus a typed value; Revert; a cancel mid-drag
  keeps earlier actions; Escape layering (drag, then edit, then panel); a bad typed value; the
  clamp; a history move closes first; a removed slider closes; an unresolved path closes; disabled
  while open; the cancelable `slidertypedcommit`. Placement (`tests/sliderPopup/place.test.ts`):
  below, above, pinned, horizontal clamp, a keyboard-shrunk `visualViewport`.

## Stage 6: the trigger, and the sliders turn into it

Status: done. The walk lives in ui_base_props.ts with a count of widgets that ever set `sliderPopup`: with popups off app-wide and the count at zero, a slider skips the walk.

- **`cconst.sliderPopups`** (`"auto"` follows `isMobileUI()`), and **`UIBase.sliderPopup`**
  (`true`, `false`, `undefined`) with the parent walk `mergeConsecutiveEdits` uses
  (ui_base_props.ts:33-44).
- **`sliderPresentation(widget)`**: "body" when a `PopupContainer` is an ancestor (stage 7 draws
  it), else "trigger" when the walk or the constant says so, else "inline".
- **`SliderTrigger`** (`numslider-trigger-x`): 44 px; the name (left, ellipsized) and the value
  (right, tabular, never ellipsized, unit as `pathNumberText` writes it); a value chip when a text
  box stands behind it; the ruler glyph for a roller; the 3 px range bar for a simple slider.
  States: pressed, open (2 px border), disabled, read-only.
  - Press and release, for every pointer type: the press captures the pointer and draws pressed;
    a release over it opens the panel; a release off, a `pointercancel` or a lost capture draws it
    released. `touch-action` is left alone.
  - Disabled: no pressed state; a release shows the help and the refusal above the finger (Q10).
  - Read-only (`isReadOnlyPath`): no fill, border or glyph; a press does nothing.
  - Keys: Enter or Space opens; the arrow keys step without opening, as the desktop does.
  - `role="slider"` with `aria-valuenow`, `-valuemin`, `-valuemax`, `-valuetext`,
    `aria-haspopup="dialog"`, `aria-expanded`. It carries the slider's `StdUXMeta`.
- **`NumSlider`** and **`NumSliderSimpleBase`** in trigger mode hide their canvas, hold a trigger
  in their shadow root, size to the full width at `TriggerHeight`, and skip their own pointer and
  key handlers. Each `update()` checks the presentation and switches when it changes.
  - `setCSS`, `updateWidth` and `updateSize` are gated by the presentation, since each writes the
    host's size on every redraw or update (pressure test 4).
  - The guard is the first statement of every host listener (capture `pointerdown`, `keydown`,
    `dblclick`, `focusin`), and the host's `tabIndex` is -1, so the trigger is the one tab stop.
- **`SliderWithTextbox`** in trigger mode packs only its inner slider, keeping the inner slider's
  `on_change` forwarding that `VectorPanel`, the colour picker and `sliderImpl`'s callback rely on;
  `rebuild()` runs again when the presentation changes. `typedOnEnter` still finds `_textbox` and
  `numslider`.
- **Q4**: `addPropLabel` packs a slider bare, with `FORCE_PROP_LABELS` cleared, when the slider will
  draw as a trigger, so the name sits in the trigger.
- **Paint**: the trigger and panel values of `numslider_touch` and the three new vars; the F19
  listeners in `typed_number.ts`.
- Tests:
  - Unit (`tests/sliderPopup/trigger.test.ts`): the press-then-release rule with release over,
    release off, cancel and lost capture; disabled release raises the tip and opens nothing;
    read-only ignores a press; keys; `sliderPopup` on a container reaches its sliders, `false`
    keeps one inline, `true` turns one on the desktop; Q4.
  - Mobile Chrome (`playwright/paint/slider_popup.spec.ts`): Radius opens on a tap, the ruler drag
    changes the brush, + steps, typing 40 and Enter writes 40, Done closes, one undo takes the whole
    session back, a press on the canvas while open closes without painting, a press on another
    trigger opens that one, a scroll that starts on a trigger opens nothing.
  - Desktop: the whole chromium project, which pins today's sliders.

## Stage 7: sliders inside popups draw as bodies (Q11)

Status: done. Unit tests only: paint's colour picker has no number slider for the Mobile Chrome check.

- A value widget in "body" mode holds an inline `SliderPanel` without header, footer or popup:
  value row, body and step buttons at touch sizes. Each drag, step and typed value is its own undo
  step there, as on the desktop: in body mode the panel calls `slider.beginUndoStep()` before each
  drag, step and commit and `undoBreakPoint()` after, and brackets each drag on its own.
- Tests: unit, a slider in a `PopupContainer` builds a body and a drag makes one step; Mobile
  Chrome, the brush colour picker opens with body sliders that drag.

## Stage 8: vectors

Status: done, unit tests only, since paint shows no vector. Two changes from the text above:

- `VectorPopupButton` builds its hidden `vector-panel-x` at its first `update()` in trigger mode, not at
  the first press. The hidden panel's first value schedules a rebuild, and a panel opened before it
  landed was closed by its sliders leaving the document.
- A panel of several values is titled with the vector's name, and its Revert reads "Revert", as
  mockup 06 shows.

- `VectorPanel` in trigger mode packs its component sliders three to a row as compact triggers
  ("X 0.0"). Any of them opens one panel for the vector, with a segmented switcher, on the
  component tapped, and an "All" segment when `hasUniformSlider` (its target is the uniform slider,
  built hidden). The session owner is the `VectorPanel`.
- `VectorPopupButton` in trigger mode follows the press-then-release rule and opens that panel
  from a hidden `vector-panel-x` it holds, in place of its own popup. Its `update()` drives the
  hidden panel's `update()`, or the panel's path watcher never builds.
- Tests: unit, a switch keeps the session and the Fine setting, and the session is one step across
  components; Mobile Chrome, if paint shows a vector, otherwise unit only.

## Stage 9: look, screenshots and docs

Status: done. Screenshots at Pixel 5 are `built-01-triggers.png` to `built-07-disabled-tap.png`.
Against the mockups:

- Paint's phone shell at this commit puts the Tool tab in a narrow column at the right, not the
  bottom sheet the mockups draw, so the triggers run past the screen's edge and their values are
  cut off. The desktop sliders there were cut off the same way (`current-phone.png`).
- The panels match the mockups' layout, sizes and greys. Radius has no unit in paint, so no "px".
- Paint's Tool tab has no simple slider, so `built-04` shows Strength, a roller; the track is
  checked by unit tests only.
- Paint has no vector property; `built-06` is an unbound `vector-panel-x` put into the Tool tab.
- A step label longer than three characters ("+0.05") is set at 15 px so it fits the 44 px button.
- The disabled tip reads "Unavailable: it cannot be changed now" where the slider gives no reason.

- Visual pass with the `frontend-design` skill against the mockups; Pixel 5 screenshots of the
  real panels into `paint/artifacts/slider-design/built-*.png` (git-ignored), compared with the
  mockups, and the differences recorded here.
- Docs: container.md § Sliders (the four cases, the touch presentation, `sliderPopup`,
  `cconst.sliderPopups`, the two DOM events), theming.md (`numslider_touch`), toolsystem.md (the
  two ops), and section 9 of the paint implementation plan for each library fault found.

## Stage 10: record

Status: done.

- Commits (submodule b2c7085, `addHistoryListener`): ea83d433 plan; 69f02cad split; ef20bbc5 the
  bare simple slider's unresolved path, a library fault in its own commit; 74a9e24e Q8; 533180b5
  hooks; b4d71fcb bodies and ops; 4abf5d19 panel; 892f9f15 trigger; cf281718 bodies in popups;
  afb504af vectors; 4c49f952 look and docs.
- Every commit passes typecheck, eslint and the unit suite. At the tip: 4188 unit tests pass (1
  skipped), `test:tracked` 4025, `lint:prose` 5 findings; Playwright chromium and Mobile Chrome 638
  pass, 3 skipped, and 8 fail that failed before this work (six in richtext/forms, one in
  richtext/markdown, theme_vars).
- Deviations: the theme's pressed and disabled keys (stage 4), the hidden vector panel's build time
  and the vector title (stage 8), and the screenshot notes (stage 9).
- Waiting: paint's phone shell clips the Tool tab, so trigger values sit off the screen; ui.ts and
  ui_base.ts were over 35 KB before this work and are left to the owner to split.

- What landed, commit hashes, test counts, deviations from the design, and what waits.

## Risks

- **A drag starts late.** `execTool` awaits `canRun` and the history lock, and a slider write
  holds that lock while it folds, so moves before `modalStart` are lost. `PanZoomPanOp` lives with
  the same gap. The ops measure from the press, not the first move, so the finger and the ticks
  stay aligned.
- **Listener order at the window.** The swallowing listener is registered when the panel opens,
  after the app's own capture listeners on `window`, if any. Paint's canvas listens on its own
  elements, so a capture listener on `window` stops the press first. The Playwright test pins it.
- **`PopupContainer.end()` returns early under `screen._popup_safe`.** The session ends on its own
  path, independent of the popup's teardown.
- **`visualViewport` may lack events** (a polyfill); listeners are guarded as
  keyboard_viewport.ts:111-113 does.
- **happy-dom has no layout or `visualViewport`.** Placement is a pure function tested with
  numbers, and the panel tests stub the popup host.
- **The trigger and the desktop share classes.** Every touch branch is guarded by the
  presentation, and the chromium Playwright project plus the unit suite pin the desktop.
- **`test:tracked`** reports any op that never ends. Each op test asserts an empty modal stack.
- **Q8 desktop change** may surprise an app that sets the flag on simple sliders. It is approved,
  and container.md records it.

## Pressure test

Run on 2026-12-18 by a fresh-context agent (opus) against the source. Every finding was accepted.

| #   | Finding                                                                       | What the plan does now                                            |
| --- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | "body" before the touch check would redraw every desktop popup slider         | "body" only in touch mode; desktop test                           |
| 2   | Closing during a drag left the op running; second fingers could close or undo | close ends the op first; outside presses ignored while an op runs |
| 3   | `prop()` ORs `FORCE_PROP_LABELS` back after `addPropLabel`                    | Q4 sets `NO_PROP_LABELS`                                          |
| 4   | `setCSS` / `updateSize` resize the host every update                          | gated by the presentation                                         |
| 5   | `_redraw` returns early once the canvas is hidden                             | notify from `setValue` and `updateFromPath`                       |
| 6   | simple sliders ignore an unresolved path                                      | stage 2 adds the disabling                                        |
| 7   | new ops add a uxmodel issue and mark paint edited                             | `toolSorts` and `NOT_EDITS` in stage 4                            |
| 8   | ui.ts and ui_base.ts are already over 35 KB                                   | thin accessors only; split left to the owner                      |
| 9   | the barrel fixture checks types                                               | no new types; seams in unexported modules                         |
| 10  | stage 4's ops need the stage 5 panel                                          | `SliderDragHost` interface                                        |
| 11  | body mode contradicts the session rule                                        | per-action steps in body mode, stated                             |
| 12  | a hidden vector panel is never updated                                        | the button drives its update                                      |
| 13  | trigger-mode rebuild must keep `on_change` forwarding                         | stated in stage 6                                                 |
| 14  | host listeners run before the trigger's                                       | guards first, `tabIndex` -1                                       |
| 15  | a fast tap before `modalStart` strands a global modal                         | the op ends at once                                               |
| 16  | `visualViewport` may lack events                                              | guarded                                                           |
| 17  | `setValue`'s fourth argument differs per class                                | the target adapts                                                 |
| 18  | `realtime` set on the outer widget                                            | read from the inner slider                                        |
| 19  | paint resets F19 at the first key too                                         | begin event at focus and first input                              |
| 20  | history listener behind the activity branch                                   | called before it (done in stage 3)                                |
| 21  | Escape then blur would commit                                                 | commit is a no-op after an abort                                  |
| 22  | Q4 is decided at build time                                                   | documented                                                        |
| 23  | `PopupContainer.end()` can return early                                       | the session ends independently                                    |
| 24  | the walk costs every update on the desktop                                    | short-circuit counter                                             |

The agent confirmed the Escape routing: a pointer modal's capture `keydown` stops propagation
when the op defines `on_keydown`, so the popup's bubble listener never sees Escape during a drag.
