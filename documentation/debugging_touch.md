# Debugging guide: touch

The entries of [debugging.md](debugging.md) about fingers, phones, popups and sheets. One entry per
symptom.

## A drag commits at the next tap after the browser cancels a touch

- **Symptom.** A touch drag on a slider, a screen border or a dock panel is taken over by the
  browser (a scroll, a system gesture). Nothing happens then, and the next tap anywhere commits
  the drag, or drops a dock panel, where the tap lands.
- **Cause.** In non-pointer mode `pushModalLight` bound a pointer event only when the handler set
  handled it, so a set without `on_pointercancel` never heard the cancel, and its modal stayed
  up. A `touchcancel` was mapped onto `mouseup`, so a set with `on_mouseup` treated the cancel as
  a release.
- **Fix.** `pushModalLight` binds `pointercancel` and `touchcancel` for every set in both modes,
  and in pointer mode a lost capture before the release. One cancel runs per modal, at the head
  of the stack first. It calls `on_pointercancel`, `on_touchcancel` or `on_cancel`, and pops a set
  with none (documentation/plans/2026-12-17-touch-cancel.md).
- **How to check.** `modalstack` from scripts/path-controller/util/simple_events.ts is empty once
  a drag ends. Dispatch a `pointercancel` on `window` in the console during a drag: the modal
  should end at once with the preview put back.

## A second finger reaches the wrong op, or an op hears another finger as its own

- **Symptom.** During a one-finger gesture a second finger moves the gesture, or a pinch never
  starts.
- **Cause.** Before D2 of the stage 5 plan a pointer-mode modal passed every pointer's events
  on the captured element to `on_pointer*`, whatever its id.
- **Where to look.** Only the modal's own pointer reaches `on_pointer*` now. Another pointer's
  press goes to `on_extrapointerdown` from a window listener in the capture phase
  (scripts/path-controller/util/extra_pointers.ts). An op that returns true there owns that
  pointer's moves and release through `on_extrapointer*`. Log `modalstack.at(-1)?.extra` to see
  the pointers a modal has claimed.

## A finger on a library button neither scrolls nor taps

- **Symptom.** On a phone (`isMobileUI()` on, touch input), a tap on a `button-x` does nothing, and
  a scroll that starts on any `Button` does not scroll its column. A tap on an `iconbutton-x`
  works.
- **Cause.** The button's press pushes a modal, and the modal's default touch handlers prevent
  the default of `touchstart` and `touchmove` on the window. A cancelled `touchstart` stops the
  browser from scrolling and from sending the click after the release. The button's release
  handler returned early under `isMobileUI()`, leaving the action to that click, which never came.
- **Fix (L7 of the touch shell plan).** A handler set with `letTouchScroll: true` leaves the
  browser its `touchstart` and `touchmove`, so a scroll starts and cancels the press through
  `pointercancel`. The button sets it, acts on a touch release itself in either shell, and drops
  the click the browser sends after that release.
- **How to check.** playwright/paint/phone_probes.spec.ts drags a finger up from a button in a
  scrolling column, and taps another. In the console, log `defaultPrevented` of a `touchmove`
  from a window listener in the bubble phase while a finger is down on a button.

## A scroll that starts on an icon button does not scroll

- **Symptom.** On a phone, a finger dragged up from an `iconbutton-x` in a scrolling column does
  not scroll it.
- **Cause.** `UIBase` re-sends a `touchstart` as a `mousedown` it makes itself, and that event's
  `preventDefault` is the touch's. The icon button pressed on that `mousedown` and cancelled it,
  and its modal cancelled the touches as well.
- **Fix (b9f8d21d).** The button presses on `pointerdown` with a `letTouchScroll` modal, as
  `Button` does, so a scroll cancels the press through `pointercancel`.
- **Trap.** Acting at the finger's `pointerup` broke the layer bar's menus: the menu opened under
  the finger, the modal had ended, and the `touchend` after it went uncancelled, so the browser's
  click landed on the menu. A finger now acts at its `touchend`, which the modal still holds and
  cancels. Log `pointerup`, `touchend` and `click` from window listeners in the capture phase to
  see which element each reaches.

## A tap on a menu row does nothing on a phone

- **Symptom.** Under `isMobileUI()`, a menu opens, but a tap on one of its rows closes it and runs
  nothing. A mouse click on the same row works.
- **Cause.** The menu wrangler's window `pointerdown` handler ended every menu whenever
  `screen.pickElement` found a widget under the press. `pickElement` sees the screen's areas,
  not the popup over them, so a press on the menu's own row counted as outside it.
- **Fix.** The handler leaves a press whose `composedPath()` holds a `Menu` to the row.
- **How to check.** Log `pointerdown` from a window capture listener: a `defaultPrevented` of
  true on the menu's own `SPAN` means the wrangler took it.

## A sheet loses its scroll when it shows again

- **Symptom.** A sheet scrolled down, closed and opened again is back at the top.
- **Cause.** Two things drop an element's scroll offsets: `display: none`, which the `hidden`
  attribute gives, and a move in the DOM, which `bringToFront` makes. Offsets set back between
  the two are lost at the second.
- **Fix.** `SheetState.hide()` records the offsets, and `show()` sets them back after
  `bringToFront`.

## A menu at the screen's right edge runs off it

- **Symptom.** A menu opened from a button near the right edge is partly off the screen.
- **Cause.** `clampPopup` measures the popup container, which stays 2 px wide: the menu inside it
  does not size it. So the clamp saw nothing to move.
- **Fix.** `clampPopup` measures the popup's contents, through shadow roots, and moves the popup
  by how far they run over.
- **Follow-up.** Counting every descendant moved the asset gallery's popup thousands of pixels up:
  its virtualized grid is far taller than the frame that clips it. The walk now stops at any
  element whose overflow is not `visible`, and so counts only what can be seen.

## A scroll that starts on a menu button scrolls, and opens the menu too

- **Symptom.** On a phone, a finger dragged up from a `DropBox` scrolls its column, and the menu
  opens under it as well.
- **Cause.** `ButtonEventBase` ran `_onpress` on `pointerdown`, and a `DropBox` opens its menu
  in `_onpress`. The press's `on_pointercancel` (L7) arrives once the browser takes the scroll,
  which is after the menu is open.
- **Fix.** A finger's press only arms the button. `_onpress` runs at the release, and a
  cancelled press clears the arm. A mouse still acts on the press. A subclass that waits for the
  release itself (`VectorPopupButton._touchPress`) reads `_pressOnRelease`.

## A grey bar stays across the screen after a sheet closes

- **Symptom.** On a phone, closing the Properties or Layers sheet leaves a horizontal grey bar
  where the sheet's top edge was.
- **Cause.** A sheet is a floating area, so it gets four screen borders of its own when it is
  placed. `regenBorders` skips hidden areas, but hiding a sheet does not regenerate the borders,
  so the ones made while it was open stay drawn.
- **Fix.** `ScreenBorder.setCSS` hides a border whose areas are all sheets, open or closed. The
  borders stay in the screen's mesh, since `checkAreaConstraint` and others read
  `sarea._borders`.
- **Unrelated flake.** "a closed sheet keeps its tab and its scroll" (phone_sheets.spec.ts) reads
  a restored scroll of 56 for 60, or finds no scroller, about one run in twenty under
  `--repeat-each`. It does so at HEAD without this fix, too.

## A widget's own style is undone by the next css pass

- **Symptom.** A `textbox-x` inside another widget's frame draws a grey box and a border of its
  own, although the frame set its input's `background` and `border` to nothing.
- **Cause.** `TextBox.setCSS` writes those from its theme class each time it runs, so styles set
  from outside last until its next pass.
- **Fix.** Give the text box its values with `overrideDefault("background-color", …)` and
  `overrideDefault("border-width", 0)`, which its own `setCSS` then reads.

## Back does nothing once after a reload

- **Symptom.** With `cconst.backCloses` on, the page is reloaded while a popup or sheet is open,
  and the first Back seems to do nothing.
- **Cause.** The entry the popup put in the page's history outlives the page. The new page has
  nothing open to match it.
- **What to know.** `history.state.pathuxBack` is how many entries the page is above. The next
  popup uses a left-over entry again, so they do not pile up.

## A popup closes as soon as it opens, or Back leaves the page with one open

- **Where to look.** `history.go` and `history.back` finish later, with a `popstate`. A
  `pushState` made before that lands above an entry that is about to be left. `back_stack.ts`
  waits for its own `popstate` (`leaving`) and compares the counts again after it.
- **In a unit test.** happy-dom's history does not travel. tests/backStack.test.ts has a stand-in
  that moves after the call returns, as a browser's does.

## A press on a button with a marking menu also clicks it

- **Symptom.** A tap runs the button's action twice, or a drag to a slot opens the picker too.
- **Cause.** The browser sends `click` after the press whatever the press's modal op did with it.
- **Fix.** `MarkingMenu.attach` drops a click with a `detail` above 0. A key's click and
  `click()` have 0 and go through.

## A scrolled sheet comes back a few pixels off in a spec

- **Symptom.** A spec scrolls a sheet, closes and opens it, and reads 56 for 60.
- **Cause.** The Tool tab grows by about 20 px over its first frames, and the browser's scroll
  anchoring moves the offset with it. The restored offset is right for the final height.
- **Fix.** The spec waits until the scroller's `scrollHeight` stops changing before it scrolls.

## A page measured on a phone reports sizes no phone has, or no controls at all

- **Symptom.** A spec on `Mobile Chrome` measures controls in a page of its own. Every size is too
  small for the screen, or every control counts as scrolled out of view.
- **Cause, sizes.** The page has no viewport tag, so the browser lays it out 980 px wide and scales
  it down.
- **Cause, no controls.** paint's `body` has a height of 0 and `overflow: hidden`, and the browser
  gives that overflow to the viewport. Code that clips a control by each of its ancestors' boxes
  clips it by an empty one.
- **Fix.** Give the page the viewport tag of paint/index.html, and leave `body` and `html` out of
  the ancestors that clip. Let the spec fail when a press reaches no control, since a rule with
  nothing to measure is silent.

## Something hidden still counts as drawn

- **Symptom.** A count of drawn elements includes the borders of a closed sheet.
- **Cause.** The library hides those with `visibility: hidden`, and `checkVisibility()` looks at
  `display` alone unless it is given `{ visibilityProperty: true }`.
- **Fix.** `borderDrawn` in scripts/uxadapter/controls.ts asks the computed `visibility` too.

## A sheet is empty in its first frames

- **Symptom.** A recorded trace has none of a sheet's fields just after the sheet opened, and a
  person may see an empty panel flash.
- **Cause.** An editor builds its fields in `update()`, and a hidden sheet gets no update pass.
- **Fix.** Call the editor's `flushUpdate()` where the sheet is shown (`PhoneSheets.show`).
- **In a spec.** The rows of a list are built again in the pass after a tap changes the selection.
  A box measured before that pass belongs to a row that is gone, and `boundingBox()` gives null.
  Wait with `screenPasses` first.

## A finger on a menu's row reads no help

- **Symptom.** The help picker finds nothing on a row whose `title` is set.
- **Cause.** The picker asks the page for the element under the finger. That is a child of the
  row, which has no title, and the lookup goes down through shadow roots and never up to a parent.
- **Fix.** Let the row's children pass the finger through with `pointer-events: none`, as
  paint/editors/phone/sheets.ts does.

## Recording the paint specs logs "pop_ctx_area called in error"

- **Symptom.** A drag test of typed_values.spec.ts fails while the whole suite is recorded, with
  that line in the console, and passes when it runs alone.
- **What is known.** It was seen in three recording runs of stage 7, each with
  other programs building on the machine, on a different field each time, and in none of 52 runs
  alone. Its cause is not known.

## A list box in a settings column has a different width from one opening to the next

- **Symptom.** A `DropBox` with `fitToWidth` in a sheet comes out 256 px wide in one state and
  376 px in another, and widens the fields beside it.
- **Cause, as far as it is known.** The widget copies its measured width to its canvas. In a column
  that is as wide as its widest child, that canvas then holds the column at the width it first had.
- **Fix.** Do not set `fitToWidth` in such a column. paint's phone changes the look of the list in
  the theme instead (`dropTextBG_mobile`).
