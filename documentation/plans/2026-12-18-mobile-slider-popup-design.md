# Number sliders on a phone: a button that opens a floating panel

Status: **design, approved by the owner on 2026-12-18.** A later agent plans and builds it.

The owner asked for it on 2026-12-18:

> we need a better mobile slider solution. we could have sliders be buttons that pop up a little
> floating panel with the slider. it would respect the various rollar vs simple slider options and
> also sliders with textboxs vs sliders without.

## What happens on a phone today

Measured in paint at `?mobile=1` on Playwright's Pixel 5 (393 × 727), and read from the source.

- `slider()` builds one of three elements (container_prop.ts:480-497): the roller `numslider-x`,
  the roller with a text box `numslider-textbox-x`, and the bounded bar `numslider-simple-x`.
- A simple slider always gets a text box. Both branches of the `extraTextBox` test build
  `numslider-simple-x` (container_prop.ts:485-497), and `NumSliderSimple` extends
  `SliderWithTextbox` (ui_numsliders.ts:2379). `NO_NUMSLIDER_TEXTBOX` changes only the roller.
- In paint's Properties pane, Radius, Spacing and Strength are rollers 22 px high. Their text boxes
  sit past the screen's right edge, and the right arrow is clipped
  (paint/artifacts/slider-design/current-phone.png). The simple slider's thumb is 22 px across
  (current-phone-simple.png).
- A press on a roller starts its drag at once (ui_numsliders.ts:438-463). A press on a simple
  slider sets the value under the finger at once (:1601-1610, :1464-1466). A finger that means to
  scroll the pane changes a value instead.
- A roller's arrow writes its step on the press (:477-485), where the owner's rule says release
  acts.
- Fine adjustment needs Shift (:830-832, :1575-1577). Typing into a roller without a text box needs
  a double click (:497-514). A phone has neither.
- Undo:
  - Each discrete action is its own step: a drag, each arrow click, each typed value
    (tests/widgetUndoRuns.test.ts:182-253, 420-457).
  - Writes fold into one step while the writing widget's run id, `${_id}:${pathUndoGen}`, stays
    the same (ui_base_datapath.ts:32-34; toolstack.ts:443-461).
  - `beginUndoStep` moves the generation unless `mergeConsecutiveEdits` is on (ui_base.ts:943-947).
- Slider drags are widget modals through `pushModal` (ui_numsliders.ts:909-915, :1549-1555), not
  modal ToolOps. A cancel restores them (2026-12-17-touch-cancel.md, the inventory table).
- Popups:
  - `PopupContainer` closes on a press outside and on Escape (FrameManager_popup.ts:141-237).
  - `clampPopup` keeps a popup inside `screen.size` (:52-84). While a field has focus the touch
    shell holds `screen.size` at its height from before the keyboard (keyboard_viewport.ts:85-93),
    so that clamp cannot see the keyboard.
- Two widgets already float sliders from a button:
  - `VectorPopupButton` opens on the press, through `Button`'s `_onpress` (ui_widgets2.ts:54-82;
    ui_button.ts:113-115). It copies `mergeConsecutiveEdits` to the popup, whose parent is the
    screen (ui_widgets2.ts:64-65).
  - `ColorPickerButton` opens a picker with HSV, RGB and CMYK tabs of sliders
    (ui_colorpicker2.ts:1125-1218, :1577).
- Stage 5 set the touch sizes reused here: a 44 px tab (`TabMinHeight_mobile`,
  paint/core/theme.ts:336), 15 px touch type (`touchHelpFont`, :47), and an 8 px screen margin
  (`touchEdge`, core/theme.ts:741).
- `body` has `touch-action: none` (simple/app.ts:699). A pane that overflows still scrolls under a
  finger, and the browser then sends `pointercancel` to whatever the finger pressed.

## The design in brief

- In the touch shell, each number slider draws as a **trigger**: one 44 px button showing its name
  and value. Nothing changes the value from the trigger.
- A press shows the trigger pressed. A release over it opens a **panel** anchored to it. A scroll
  or a cancel puts the trigger back with nothing opened.
- The panel holds the name, the value, a body for dragging, step buttons, a Fine toggle, Revert and
  Done. The body follows the slider's style:
  - A roller gets a **ruler**, an endless strip of ticks that slides under the finger.
  - A simple slider gets a **track**, a bounded bar with a large thumb.
- With a text box, the panel shows the value in a field. Without one, it shows plain text and a
  keyboard button, which stands in for the desktop's double click.
- Every write goes through the original slider widget, so datapath, `mass_set_path`, `pathOwner`,
  `on_change`, `realtime` and the undo fold work as on the desktop.
- One panel session makes one undo step. Drags in the panel run as modal ToolOps.
- The panel moves above the on-screen keyboard while its field has focus.
- The desktop does not change unless an app opts in.

The look follows paint/documentation/design.md: pure greys, value steps instead of lines, and a
shadow only on what floats, as on menus. The ruler gets the design's one flourish, and everything
else stays quiet.

## Mockups

Static HTML in paint/artifacts/slider-design/ (git-ignored), shot with Playwright's Pixel 5 at
393 × 727. The theme values are paint's. The app bar, canvas and tabs around the sliders are
placeholders until stage 6 lays out the touch shell. A grey disc marks a finger.

- [01-triggers.png](../../paint/artifacts/slider-design/01-triggers.png): collapsed triggers for a
  roller with and without a text box, a simple slider, an integer, a disabled and a read-only
  slider, and a vector.
- [02-roller-panel.png](../../paint/artifacts/slider-design/02-roller-panel.png): a roller with a
  text box, open below its trigger, with + held.
- [03-roller-notextbox-limit.png](../../paint/artifacts/slider-design/03-roller-notextbox-limit.png):
  a roller without a text box, dragged to its minimum, with the hatched stop and the keyboard
  button.
- [04-simple-panel.png](../../paint/artifacts/slider-design/04-simple-panel.png): a simple slider
  opened above its trigger for lack of room below, with Fine on and the canvas following.
- [05-keyboard.png](../../paint/artifacts/slider-design/05-keyboard.png): the typing layout resting
  on the keyboard, with a ± button.
- [06-vector-panel.png](../../paint/artifacts/slider-design/06-vector-panel.png): one panel for a
  vector, with a switcher between components.
- [07-disabled-tap.png](../../paint/artifacts/slider-design/07-disabled-tap.png): a disabled
  trigger released, with its reason shown above the finger.
- current-phone.png and current-phone-simple.png show today's sliders.

## The trigger

- **Size.** 44 px high, as wide as its container allows, with 12 px side padding.
- **Layout.** The name sits on the left in 15 px `ink` and ellipsizes. The value sits on the right
  in 15 px at weight 600 with tabular figures, and never ellipsizes.
- **Colours.** A trigger is pressed like a button, so it takes `control` with an `edge` border, as
  paint's buttons do.
- **Per style**, told apart without new colour:
  - A roller ends in a small ruler glyph in `inkDim`, the motif of its panel's body.
  - A simple slider carries a 3 px bar along its bottom edge, filled in `selected` up to the
    value's place in its visible range over a `chromeDark` track. A roller has no bounds to draw.
  - With a text box, the value sits in a `field` chip with an `edge` border, which reads as
    something to type into. Without one, the value is plain text.
  - An integer shows no decimals. A unit follows the number, as `pathNumberText` writes it.
- **States.**
  - Pressed: the `pressed` fill.
  - Open: a 2 px `selected` border while its panel is up, the mark paint's checked icon check uses
    (paint/core/theme.ts:195-207). It ties the panel to its trigger without an arrow.
  - Disabled: the `chrome` fill, `inkDim` text, no glyph, and an `edge` fill bar.
  - Read-only: no fill, border or glyph. Nothing happens on a press.
- **Name.** Shown unless a property label sits beside the slider, as `_genLabel` decides today
  (ui_numsliders.ts:1027-1033). Q4 asks whether to fold `prop()`'s label into the trigger.
- **Press and release**, for every pointer type:
  - A press draws the trigger pressed and changes nothing.
  - A release over it opens the panel, and a release off it does nothing. The trigger captures the
    pointer at the press, as `Check` does since touch-cancel stage 3.
  - A `pointercancel` (the pane began to scroll) or a lost capture draws it released.
  - The trigger leaves `touch-action` alone, so a finger that starts on it still scrolls the pane.
  - It cannot use `Button`'s `_onpress`, which fires on the press (ui_button.ts:113-115).
- **Keys.** Enter or Space opens a focused trigger. The arrow keys step it without opening, as the
  desktop sliders do (ui_numsliders.ts:419-436, :1567-1591).

## The panel

- **Contents, top to bottom:**
  - A header with the name in 15 px weight 600, Revert, and Done.
  - The value row: the value at 24 px in a field or as plain text, plus the keyboard button or the
    ± button where a case needs one.
  - The body (a ruler or a track) with a step button at each end.
  - A footer with the Fine toggle and the range in 13 px `inkDim` ("1 to 500 px", "0 or more",
    "No limit").
- **Revert** appears once the value differs from the value at opening, and names that value
  ("Revert to 12").
- **Size.** The smaller of 360 px and the visual viewport's width less 8 px a side: 377 px on a
  393 px phone. About 230 px high.
- **Placement**, against `window.visualViewport`:
  - Below the trigger with a 4 px gap, if it fits above the viewport's bottom edge less 8 px.
  - Otherwise above the trigger, if it fits (mockup 04).
  - Otherwise pinned 8 px above the viewport's bottom edge, over the trigger. The header repeats
    the value.
  - Across, centred on the trigger and kept 8 px inside both edges.
  - Placed again on a `visualViewport` resize or scroll and on rotation. It cannot use
    `clampPopup`, which reads `screen.size` (FrameManager_popup.ts:58-75).
- **Look.** `field` with an `edge` border, 3 px corners, and paint's menu shadow
  (paint/core/theme.ts:237), which design.md:43 keeps for things that float above the work.
- **No dimming behind it.** A person adjusting opacity or a brush watches the canvas while they
  drag, and a grey wash would change the colours they judge.
- **One at a time.** Opening a panel closes any other.
- **Built on `PopupContainer`** through `Screen.popup`, so the pick order, Escape to the topmost
  popup (FrameManager_popup.ts:239-247) and `ZIndexes.popup` apply. It adds its own placement and
  the outside-press rule below.

## The panel's body, per style

### Roller: the ruler

- A white strip 56 px high between two 44 px step buttons. Minor ticks sit 12 px apart in
  `inkDim`, and every fifth is longer and in `ink`. A 2 px `ink` needle with a small triangle marks
  the centre. The ends fade, so the strip reads as endless.
- A drag slides the ticks 1:1 under the finger and changes the value by NumSlider's own mapping:
  step × 0.1 × `slideSpeed` per pixel, raised to `expRate` unless the slider has `linear`
  (ui_numsliders.ts:835-848), smoothed by `MovingAvg(8)` for touch (:759). The ruler and the inline
  roller feel the same.
- The ticks carry no numbers, since under `expRate` the mapping is not linear.
- At a hard limit the ticks stop, a hatched region shows past the limit (mockup 03), the caption
  reads "At the minimum, 0.01", and the step button pointing past the limit disables.
- A tap with no movement does nothing.
- Why a ruler: a roller suits values with no useful travel (container.md:138-140). A bar across 1
  to 500 would make a pixel worth many units, so the ruler moves the value from where it was.

### Simple slider: the track

- A 6 px bar filled in `selected` over `chromeDark`, and a 28 px white thumb in a 2 px `ink` ring.
  The hit area is the whole 44 px row between the step buttons.
- The track spans `uiRange` if the slider has one, and `range` otherwise, as `_getButtonPos` does
  (ui_numsliders.ts:1767-1785).
- A press moves the thumb to the finger and then follows it. No scroll can start inside the panel,
  so the press-then-release rule has nothing to protect here. A cancel restores the value from the
  press.
- With `sliderDisplayExp`, the thumb follows that power and the eight division ticks show under the
  bar, as on the desktop (:1670-1688, :1775-1777).

## Every case

### Style and text box

| Style  | Text box | Trigger                    | Value row in the panel           | Body  |
| ------ | -------- | -------------------------- | -------------------------------- | ----- |
| Roller | yes      | value in a field chip      | a field                          | ruler |
| Roller | no       | value as plain text        | plain text and a keyboard button | ruler |
| Simple | yes      | chip and the range bar     | a field                          | track |
| Simple | no       | plain value, the range bar | plain text and a keyboard button | track |

- Simple without a text box cannot be built today. The row covers it in case Q8 makes
  `NO_NUMSLIDER_TEXTBOX` apply to simple sliders.
- The keyboard never opens by itself, since it would cover the body when the person meant to drag.
  A tap on the field raises it, and so does the keyboard button.

### Numbers

- **Integer.** The step is at least 1 (ui_numsliders.ts:599-601). No decimals are shown.
- **Float.** `decimalPlaces` places. Step buttons move by `shownStep` rounded by `writePlaces`, as
  the arrows do (:484). A drag writes the rounded value, as `setValue` does (:647-657).
- **`stepIsRelative`.** The step is worked out from the value at each press, as `VectorPanel` does
  (ui_widgets2.ts:277-279).
- **Units.** The number shows at 24 px and the unit after it at 17 px `inkDim`. The field accepts a
  typed unit through `units.parseValue` (ui_numsliders.ts:388-390). With `editAsBaseUnit` it shows
  the base unit.
- **Radix.** Radix 2 or 16 shows and takes "0b101" or "1Fh", as `swapWithTextbox` writes it
  (:357-361). The field's `inputmode` is `numeric` for radix 2, `text` for radix 16 (hex needs
  letters), and `decimal` otherwise, as stage 5.6 set.
- **Below zero.** Android's decimal pad may have no minus key, so a slider whose range goes below
  zero gets a ± button beside its field (mockup 05). It flips the sign of the field's text, and
  nothing is written until the edit commits.

### Ranges

- **Hard range, both ends finite.** The ruler stops at each end and the step buttons disable there.
  The track spans the range.
- **Soft range** (`uiRange` inside a wider `range`). The track spans `uiRange`, and a typed value
  may go past it up to the hard range. A value past it pins the thumb at the end beside a "›" mark,
  and the caption reads "Past the slider's range (0 to 1)". The ruler ignores `uiRange`, as the
  roller does today, since only the simple slider reads it (ui_numsliders.ts:1755, :1771).
- **One end open.** The ruler stops at the closed end. The caption reads "0 or more".
- **Unbounded** (NumSlider's default ±1e17, :215). The caption reads "No limit". A simple slider
  with no finite visible range gets the ruler, since a bar across 2e17 cannot be dragged.

### Disabled, read-only and unresolved

- **Disabled.**
  - A press draws nothing pressed, and a release opens no panel.
  - A release shows the name and the refusal above the finger, through the help picker's touch
    placement (`ToolTip.show` with `touch`, ui_widgets2.ts:630-691) (mockup 07, Q10).
  - A slider disabled while its panel is open keeps the panel. Its controls draw disabled, and the
    footer shows the refusal in place of the range.
- **Read-only.** The trigger shows the value, and a press does nothing. `isReadOnlyPath` decides
  (ui_base_datapath.ts:106).
- **Unresolved.** The panel closes when the path stops resolving (`info.resolved` false), and the
  trigger disables.

### Live update and commit

- **`realtime` on** (the default, ui_base.ts:314-339). A drag writes and fires `on_change` on each
  move. The canvas follows the finger.
- **`realtime` off** (`NO_REALTIME`). A drag moves the body and the value row, and writes once at
  the release.
- **Step buttons** write once per release.
- **Typing** writes once, at Enter, Done or blur, never per key (Q7).
- `on_change` keeps its contract (container.md:189-194).

### Widgets holding several sliders

- **Vector panel** (`vector-panel-x`).
  - Each component draws a compact trigger ("X 0.0"), three to a row (mockup 01).
  - Any of them opens one panel for the whole vector, titled with its name, with a segmented
    switcher holding each component and its value (mockup 06). It starts on the component tapped.
  - Switching keeps the panel, the Fine setting and the session. The axes all write through the
    vector panel's own path (ui_widgets2.ts:281-300), so their writes already fold under one run
    id.
  - `hasUniformSlider` adds a fourth segment, "All", for the uniform value (ui_widgets2.ts:305-333).
  - `VectorPanel` forces rollers (ui_widgets2.ts:156), so a vector gets the ruler.
- **`VectorPopupButton`** opens that vector panel on release in the touch shell, in place of its
  own popup.
- **Colour picker.** The picker already floats (ui_colorpicker2.ts:1577), and a slider inside an
  open popup does not open a second one. It draws inline as a panel body (the value row, the body
  and the step buttons) at touch sizes. The picker's own phone layout needs a separate design.
- **The rule.** A slider with a `PopupContainer` among its ancestors draws inline as a panel body.
  Every other slider in the touch shell draws as a trigger.

## Interaction inside the panel

- **Fine** is a toggle chip in the footer, 36 px high with a 44 px hit area. While on, a drag moves
  the value at a tenth of the rate, as Shift does on the desktop. On the track the thumb then
  stops jumping to the finger and moves relative to where it was. The setting lasts for the
  session.
- **Step buttons** are 44 px square, labelled with the step if it fits in five characters ("−1",
  "+0.1"), and "−" or "+" otherwise.
  - A press draws one pressed, and a release over it steps once. A cancel or a release off it
    writes nothing.
  - A held button does not repeat (Q6). At a hard limit the button disables.
- **Typing.**
  - A tap on the field or the keyboard button focuses the field and selects its text.
  - Enter, the keyboard's Done key, the panel's Done and a blur all commit.
  - A value that does not parse flashes the field and keeps the keyboard up, as the Android check
    found paint's fields do (2026-12-17-paint-app-stage-5.md:461-462).
  - A value past the hard range is clamped, and the field then shows the clamped value.
- **Changes from elsewhere.** The panel watches the slider's path. An undo or another view updates
  the value row and the body at once, unless a drag or a typed edit is in progress.

## Closing, cancelling and Escape

- **Done** commits a typed edit and closes. It follows the press-then-release rule.
- **A press outside the panel** closes it and goes no further, so a tap on the canvas paints no
  dot. A press on another slider's trigger closes this panel and also counts as a press on that
  trigger, so moving between sliders takes one tap each (Q2).
- **Escape** on a hardware keyboard ends the innermost thing running:
  - During a drag it cancels the drag and restores the value from its press.
  - During a typed edit it puts the field's text back and leaves the field.
  - Otherwise it closes the panel and keeps the values, as a press outside does.
- **Revert** writes the value from the opening and closes (see Undo).
- **A system cancel** on the trigger or a step button draws it released with nothing done. During a
  drag it restores the value from the drag's press and keeps the panel open, per the touch-cancel
  rule (2026-12-17-touch-cancel.md:18-19).
- **Android's Back button** sends the page no key event. This design leaves it alone (Q3).
- **The slider is removed** while open, say by a rebuild. The panel closes, and a drag in progress
  keeps what it wrote, as a removed slider's drag does today (ui_numsliders.ts:141-147,
  :1055-1065).
- **An undo or redo** started while a panel is open closes the panel first, so the undo takes the
  session's step whole.

## Undo

**One panel session makes one undo step**, however many drags, steps and typed values it holds, on
one component or several. Q1 asks the owner to confirm.

- The reason: a person nudges a value with three taps on + and a short drag, and four undo steps
  for one change they see is noise on a phone, where undo costs a reach to a button.
- How the existing fold gives it:
  - At opening the panel calls `beginUndoStep()` on the slider (on the vector panel for a vector),
    so the session never folds into the action before it.
  - Inside the session the panel writes through `slider.setValue`, and never calls
    `beginUndoStep` or `undoBreakPoint`. Every write carries one run id, and `foldOrExec` folds it
    into the head (toolstack.ts:443-461).
  - At closing the panel calls `undoBreakPoint()`.
  - The popup's parent is the screen, so the panel copies the slider's `mergeConsecutiveEdits`, as
    `VectorPopupButton` does (ui_widgets2.ts:64-65).
- **The interactive bracket spans the session.** `beginPathInteractive` runs at opening and
  `endPathInteractive` at closing (ui_base_datapath.ts:166-219), so a model with
  `beginInteractive` sees one interaction. The drags inside open no brackets of their own, since a
  second `beginPathInteractive` would end the first (:170-172).
- **Revert** writes the opening value and ends the bracket as cancelled. A model that reverts takes
  the step back, as for a cancelled drag (touch-cancel Q2). On the plain data API a step that
  changes nothing stays, as a cancelled realtime drag's does today
  (2026-12-17-touch-cancel.md:236-239). The plan decides whether to drop it while it is still the
  head (`headRunId`, ui_base_datapath.ts:41-58).
- **A cancelled drag** writes the value from its press. Earlier actions in the session stand.
- **`NO_UNDO` paths** write with no step, as today.
- **Paint.** `typedOnEnter` (paint/editors/typed_number.ts:47-74) makes the inline text box commit
  once and drop a value typed for a replaced document (F19). The panel's field commits once
  already. For F19 the plan checks that a replacement removes the slider or unresolves its path
  (either closes the panel), or gives paint a hook on the commit.

## Drags are modal ToolOps

The root CLAUDE.md requires a drag to be a modal ToolOp. The desktop sliders predate the rule and
stay as they are (Q13). The panel's drags follow it.

- Two library ops, `SliderRulerOp` and `SliderTrackOp`, both `is_modal` and `UndoFlags.NO_UNDO`,
  registered the way `PanZoomPanOp` is (ui_panzoom.ts:362-364, :426).
- The panel starts one from the press with `ctx.toolstack.execTool(ctx, op, event)`, so the op owns
  the pointer in pointer mode.
- The op holds the panel and the slider while it runs, and clears both in `modalEnd`, as
  toolsys.ts asks.
- `on_pointermove` works out the value and has the panel show it. With `realtime` on, the panel
  also writes it through the slider, and those writes fold into the session's step. The op itself
  never enters the undo stack.
- `on_pointerup` makes the one write when `realtime` is off, then calls `modalEnd(false)`.
- `on_pointercancel` and Escape write the value from the press and call `modalEnd(true)`.
- A second finger goes to `on_extrapointerdown` (stage 5.4). The ops do not claim it.
- The trigger and the step buttons handle presses, not drags, so they need no op.

## The on-screen keyboard

Mockup 05.

- A field raises the keyboard, and the panel switches to its **typing layout**. The body and the
  Fine chip hide. The header, the value row and a one-line caption ("−180 to 180°. Enter or Done
  applies it.") stay, about 175 px in all, which fits above the keyboard in portrait and on most
  phones in landscape.
- The panel rests 8 px above the visual viewport's bottom edge, on top of the keyboard, and moves
  with each `visualViewport` resize. It covers the trigger if it must.
- The panel reads `window.visualViewport` directly, never `screen.size`, which the touch shell
  holds while a field has focus (keyboard_viewport.ts:85-93). `scrollAboveKeyboard`
  (keyboard_viewport.ts:58-69) scrolls a field inside its scrolling parent, and a fixed panel has
  none.
- When the field loses focus the keyboard closes, and the panel returns to its full layout and its
  anchored place.
- iOS ignores `interactive-widget` (stage 5, D4), but the panel follows `visualViewport`, so its
  placement holds there too. The iPhone project waits for D7.

## Theme keys

One new style class, `numslider_touch`, with `parentStyle: "button"`, so an app that sets nothing
gets button-like colours. Each key is new unless marked existing. Sizes are CSS pixels. Each entry
gives the library default, then paint's value.

### The trigger

- `TriggerHeight` 44; 44. `TriggerPadding` 12; 12.
- `TriggerNameText` (CSSFont) sans-serif 15; `touchHelpFont`.
- `TriggerValueText` (CSSFont) sans-serif 15 bold; new var `touchValueFont` (15, weight 600).
- `background-color`, `border-color`, `border-radius` (existing): the button's; `control`, `edge`,
  `radius`.
- `pressed` and `disabled` sub-records (existing): the button's; `pressed`, and `chrome` with
  `disabledFont`.
- `OpenBorderColor`, `OpenBorderWidth`: `BoxHighlight`, 2; `selected`, 2.
- `ValueChipBG`, `ValueChipBorder`: the textbox's; `field`, `edge`.
- `FillHeight`, `FillColor`, `FillTrackColor`: 3, `border-color`, the background; 3, `selected`,
  `chromeDark`.
- `GlyphColor`: `rgba(35, 35, 35, 0.6)`; `inkDim`.

### The panel

- `PanelBG`, `PanelBorder` (BoxBorder): the `popup` record's; `field`, and `edge` 1 px at `radius`.
- `PanelShadow`: `0px 4px 14px rgba(0, 0, 0, 0.28)`; the same value as paint's `menu.box-shadow`.
- `PanelPadding` 12, `PanelRowGap` 8, `PanelMaxWidth` 360, `PanelAnchorGap` 4, and `PanelEdge` 8,
  which matches `tooltip.touchEdge`; paint keeps them all.
- `TitleText` (CSSFont) sans-serif 15 bold; new var `touchTitleFont` (15, weight 600).
- `BigValueText`, `UnitText` (CSSFont): 24 bold, 17; 24 at 600 in `ink`, 17 in `inkDim`.
- `CaptionText` (CSSFont): sans-serif 13; `dimFont` at 13.
- `InsetBG`: white; new var `inset`, rgb(255, 255, 255).
- `FocusBorderColor`: `BoxHighlight`; `selected`.
- `ToggleBG`, `ToggleOnBG`, `ToggleOnText`: the button's, `BoxDepressed`, black; `control`,
  `selected`, `inkOnDark`. The vector switcher uses the same keys.
- `ToggleHeight` 36, `ToggleHitHeight` 44.

`InsetBG` fills the value field, the ruler and the thumb. The panel already sits on `field`,
paint's lightest var, and a field inside it needs one step lighter. `inset` equals the document's
white, so the palette gains no hue.

### The bodies

- `StepSize` 44; 44. `StepText` (CSSFont) sans-serif 22; 22 in `ink`.
- `RulerHeight` 56, `RulerTickSpacing` 12, `RulerMajorEvery` 5; the same.
- `RulerTickColor`, `RulerMajorTickColor`: `border-color` at 60%, `border-color`; `inkDim`, `ink`.
- `NeedleColor`, `NeedleWidth`: `rgb(35, 35, 35)`, 2; `ink`, 2.
- `LimitHatchColor`: `rgba(0, 0, 0, 0.12)` for both.
- `TrackHeight` 44, `BarHeight` 6; the same.
- `BarBG`, `BarFill`: `background-color`, `BoxHighlight`; `chromeDark`, `selected`.
- `ThumbSize`, `ThumbBorder`, `ThumbBorderWidth`: 28, `border-color`, 2; 28, `ink`, 2.

None of these keys needs a `_mobile` variant: they apply only where the touch presentation runs,
and a desktop that opts in wants the touch sizes. Each widget declares its keys in
`define().theme` and opts into typed lookups (root CLAUDE.md § Theme typing). theming.md gets the
`numslider_touch` keys.

## Desktop, and opting in or out

- **Default.** The desktop is unchanged. The touch presentation follows a new constant,
  `cconst.sliderPopups: boolean | "auto"`, default `"auto"`, which follows `isMobileUI()`
  (const.ts:308-310). An app sets it once, as a start argument, like `mobile`.
- **Per widget.** A `sliderPopup` property: `true`, `false` or `undefined`. A setting on a
  container reaches every slider inside it through the parent walk `mergeConsecutiveEdits` uses
  (ui_base_props.ts:33-44), and `undefined` defers to the constant.
  - `true` gives a trigger on the desktop too, say for a tablet with a mouse.
  - `false` keeps a slider inline in the touch shell, say in a strip a shell has already sized
    for a finger.
- **Why not a pack flag.** `PackFlags` is nearly full, and `CUSTOM_ICON_SHEET_START` already
  shifts icon-sheet bits onto 20, where `LABEL_ON_LEFT` sits (ui_base_types.ts:37, :46). A property
  with a parent walk also turns a whole container inline in one line.

## Accessibility and meta tags

- **Roles.** The trigger takes `role="slider"` with `aria-valuenow`, `aria-valuemin`,
  `aria-valuemax` and `aria-valuetext` (the shown text with its unit), plus
  `aria-haspopup="dialog"` and `aria-expanded`. The panel takes `role="dialog"`, named by the
  slider. Step buttons take labels such as "Decrease by 1". The Fine chip takes `aria-pressed`.
- **Focus.** Opening moves focus to the panel, not the field, so no keyboard rises unasked. Tab
  cycles inside the panel. Closing returns focus to the trigger.
- **Reduced motion.** The panel opens and closes without animation. The ruler tracks the finger
  and does not coast after a release.
- **Meta tags** (documentation/meta_tags.md).
  - The trigger carries the slider's `StdUXMeta` (description, `datapath` as `valuePath`,
    `enabled`, refusal). The record a model reads stays the same in both shells.
  - The panel's root carries the slider's `title` and a copy of its tag, so the help picker's
    `pickDescribed` (tooltip_viewer.ts:19-37) explains each control in the panel as the slider.
  - Whether the panel's parts need `widgetPath`s for stage 7's UX model is left to stage 7, as
    the second finger was (stage 5, D8).

## What changes where

A sketch for the planning agent, not a plan.

- **scripts/widgets/ui_numsliders.ts** is 65 KB, over the 35 KB rule. Split it first into a
  subdirectory (roller, simple base, text-box wrapper, touch parts). Each slider class gains the
  touch presentation. A `SliderWithTextbox` in touch mode builds one trigger in `rebuild()`.
- **New widgets:** `numslider-trigger-x`, `slider-panel-x` inside a `PopupContainer`, and the
  bodies `slider-ruler-x` and `slider-track-x`, which also draw inline inside popups.
- **New ops:** `SliderRulerOp`, `SliderTrackOp`.
- **ui_widgets2.ts:** `VectorPanel` builds compact triggers and one panel with a switcher.
  `VectorPopupButton` opens it on release in the touch shell.
- **FrameManager_popup.ts:** an option for a press outside that closes and stops there (except on a
  slider trigger), and placement against `visualViewport`.
- **const.ts:** `sliderPopups`. **theme.ts and paint/core/theme.ts:** `numslider_touch`, and paint's
  vars `inset`, `touchValueFont`, `touchTitleFont`.
- **container_prop.ts:** only if Q8 says yes.
- **Barrel:** add only the two ops, the four widget classes and the constant, and diff the built
  `Object.keys()` against a baseline (root CLAUDE.md § The `pathux` barrel).
- **Docs:** container.md § Sliders, theming.md, toolsystem.md, and paint's section 9 list.
- **Tests:**
  - Unit: one step per session, Revert, a cancel mid-drag, a vector switch; placement against a
    stubbed `visualViewport`; the press-then-release rule on the trigger and step buttons,
    cancel included.
  - Mobile Chrome Playwright: open, drag, type, close, and a scroll that starts on a trigger.
  - `pnpm run test:tracked`, since widgets run tools.

## Owner decisions

Decided 2026-12-18: every question below goes the way it recommends. **Behaviour** marks a change
another path.ux app would see.

1. **Q1. Undo per session** rather than the desktop's one step per action. Recommendation: one
   step per session.
2. **Q2. A press outside the panel.** Recommendation: it closes the panel and goes no further, so a
   stray tap cannot paint, except that a press on another slider's trigger also presses it. The
   cost: an undo button outside takes two taps while a panel is open.
3. **Q3. Android's Back button.** Closing on Back needs a history entry pushed while the panel is
   open, which touches the app's navigation. Recommendation: leave Back alone in the library. Stage
   6 may add a shell-wide back stack that the panel joins.
4. **Q4. The label.** `prop()` wraps a slider in a label strip (container.md:98-102), a row per
   slider on a phone. Recommendation: in the touch shell, a slider built through `prop()` shows its
   name in the trigger and the strip's label is left out.
5. **Q5. Typing without a text box.** Recommendation: yes, through the keyboard button. The desktop
   allows it by double click (ui_numsliders.ts:497-514).
6. **Q6. Holding a step button.** Recommendation: no repeat. Release acts, and the ruler covers
   large changes.
7. **Q7. Per-key writes from the panel's field.** Recommendation: none, whatever `realtime` says.
   The keyboard covers most of the canvas while typing, and paint already chose one write per typed
   value (F18).
8. **Q8. Simple sliders and `NO_NUMSLIDER_TEXTBOX`** (**behaviour**). The flag does nothing to a
   simple slider today (container_prop.ts:485-497). Recommendation: make it apply, so all four
   cases exist. On the desktop this changes a simple slider built with the flag.
9. **Q9. The desktop default.** Recommendation: `"auto"`. The desktop stays as it is, and an app
   may set `true` for a touch-first tablet build.
10. **Q10. Releasing a disabled trigger.** Recommendation: show the help and the refusal above the
    finger (mockup 07). A phone has no hover, so a disabled control would otherwise never say why.
11. **Q11. Sliders inside popups.** Recommendation: they draw inline as panel bodies rather than
    open a second popup. The colour picker's phone layout gets its own design.
12. **Q12. Revert in the header.** Recommendation: keep it. It names the value it restores, and a
    phone has no Escape key.
13. **Q13. ToolOps for the panel's drags while desktop sliders keep widget modals.**
    Recommendation: yes. Converting the desktop drags is a separate change, since widgetUndoRuns
    and the touch-cancel tests pin them.
