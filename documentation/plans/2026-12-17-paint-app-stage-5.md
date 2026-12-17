# Stage 5: what the mobile shell needs from path.ux

Stage 5 of [the integration plan](2026-12-04-paint-app-integration.md#stage-5-what-the-mobile-shell-needs-from-pathux--todo).
It makes the library ready for a touch shell. The shell itself is stage 6, which gets its own plan.

Status: **waiting for the owner's decisions** (D1 to D8).

- Written 2026-12-17 from three read-only surveys: touch input; the mobile switch, help picker and
  keyboard; fixed layout and tabs.
- Pressure-tested the same day by a fresh agent. It confirmed the survey facts and changed the
  design; its findings are folded in below and marked (PT).

## What the surveys found

### The mobile switch

- The library decides "mobile" in one place, `util.isMobile()`
  (scripts/path-controller/util/util.ts:253-284). It reads only the user agent, and the submodule
  has no other caller of it.
- Its callers in scripts/:
  - theme lookup: `_mobile` keys, and `mobileSizeMultiplier` on every key matching
    width/height/size/margin/pad/radius (core/base/ui_base_theme_lookup.ts:8-47). A `_mobile` key
    is found only in the record that holds the base key (:28).
  - icon size, read once when an `IconManager` is built (core/base/ui_icons.ts:273). A default
    one is built at import (:406-415), and the simple app builds its own at app.ts:705, before
    `setTheme` at :710 (PT).
  - the help-picker button (screen/ScreenArea.ts:517)
  - button activation, menu padding, menu closing, tab focus, area drop boxes
    (ui_button.ts:51, menu.ts:884, wrangler.ts:210, ui_tabs.ts:1844, FrameManager_ops.ts:829)
  - the deprecated `IsMobile` (ui_element_registry.ts:158) and a dead branch
    (container_widgets.ts:116) (PT)
- `mobileTextSizeMultiplier` is dead: the line that reads it is commented out (core/cssfont.ts:75-82).
- A simple app sets `addHelpPickers` false (simple/app.ts:227,248), so the help-picker button
  appears only when the user agent says mobile.
- `StartArgs` reach `cconst` through `loadConstants` (app.ts:689; const.ts:289-295 copies every key).
- Paint has no switch and no shell choice. `makeScreen` always builds the desktop layout
  (paint/core/appstate.ts:296-300).

### Touch

- Paint's gestures run in the library's pointer mode. `runTool` passes the press to `execTool`, and
  `modalStart` calls `pushPointerModal`. There, a native `pointercancel` reaches the op's
  `on_pointercancel`, and the op restores. `playwright/paint/gesture_tables.spec.ts:247-269` and
  later cases pin this with a CDP `touchCancel`.
- **Stale claims.** The stage 4 record (:207), library-notes.md:178 and the integration plan (:135)
  say a touchcancel commits a stroke. That is true only of the non-pointer path. There, `touchmap`
  turns `touchcancel` into `mouseup` for a handler set with `on_mouseup` (simple_events.ts:511-587).
- Who takes the non-pointer path (PT):
  - every `UIBase.pushModal` (ui_base_modal.ts:56-60), so the widgets that drag with `on_mouseup`
    (numsliders, colorpicker2, ui_widgets, dragbox) commit on a cancelled touch
  - the screen's SplitTool, RemoveAreaTool and AreaDragTool (FrameManager_ops.ts:348, 472, 1024)
  - the help picker
- Other cancel-as-release paths:
  - screen tools fall back from `on_pointercancel` to `on_pointerup` (FrameManager_ops.ts:101-108)
  - outside a modal, UIBase sends `touchcancel` as a mouse-up with button 2 (ui_base_init.ts:172-178)
  - `PanZoomPanOp.on_pointercancel` finishes as a release does (ui_panzoom.ts:319)
  - `DomEventTypes.on_touchcancel` is misspelled `"touchcanel"` (events.ts:119) (PT)
- `lostpointercapture` is handled nowhere.
- Pointer mode's listeners sit on `ctx.screen` in the bubble phase, with no pointerId filter
  (simple_events.ts:669-709). So:
  - A second finger on the canvas first reaches the canvas's own listener, which reports a
    held press (canvas_editor.ts:374-383), and only then the op (PT).
  - A second finger on a widget that stops propagation never reaches the op, and the widget acts
    mid-stroke (PT).
  - `PanZoomPanOp` and the node editor's gesture ops move with any finger.
- `execTool` stores one `_pointerId` (toolstack.ts:585-587). A cancel's undo is queued through
  `protect("modalCancel")` (:559-583), and `popModalLight` releases the capture (PT).
- No pinch code exists. Paint zooms only by wheel steps (`ViewZoomOp`, view_ops.ts:86-134).
- F24: paint holds a press made while a tool runs and drops it (canvas_editor.ts:136-144, 374-383).
  `faults_pinned.spec.ts:221-414` pins that, mixing mouse and touch.
- The Playwright touch helper (playwright/paint/gestures.ts:136-167) drives one finger only.

### Fixed layout

- Borders: `isBorderMovable` (FrameManager.ts:2383-2402) is checked each tick. An immovable
  border gets `pointer-events: none`, which also stops its menu.
- The header menu (ScreenArea.ts:488-498) and the border menu (FrameManager_mesh.ts:197-236) split
  and collapse areas.
- The area tab bar (`AreaDocker`) switches, adds, closes, reorders and tears out editors.
- Every existing lock is per area: `borderLock`, `NO_SWITCHER`, `NO_HEADER_CONTEXT_MENU`,
  `NO_COLLAPSE`, `areaDragToolEnabled` and `panelLayoutEditable`. `MenuBarEditor` sets them all.
- No hotkey runs a layout tool.
- File loading (PT):
  - The `doScreen:false` path also skips `documentReplaced` (app.ts:461), `on_fileload` and
    `contextWrangler.reset` (file.ts:209-244).
  - The open ops hard-code `doScreen:true` (app_ops.ts:98, 205).
  - `createNewFile` builds a new Screen through `makeScreen` (app.ts:403).

### Tabs (scripts/widgets/ui_tabs.ts)

- Faults:
  - `focus-on-tab-click` defaults to the string `"false"` and is tested for truthiness (:1844), so
    a tab takes the focus on every click.
  - `updateStyle`'s change key leaves out `TabPadding` (:2157-2165).
  - `iconPaddingRight`, `overflow` and `overflowY` are read but absent from the `tabs` record.
  - Text is measured two ways (:1723, :1916).
  - The stroke `lineWidth` is 2 device pixels, unscaled (:1873).
- For touch:
  - Tab height comes only from the font size plus `TabPadding`. There is no height key.
  - The label sits at `y + tsize` and the icon at the tab's top, so a taller tab leaves both high.
  - The close-X hit box is one icon tile.
  - A one-finger drag on a tab reorders it, and in the area docker can tear the editor out.
  - The two-finger swipe that scrolls a bar (:1182-1219) is stopped during a tab drag by the
    modal's window touch handlers. With `body { touch-action: none }` (app.ts:662), any one-finger
    scroll has to be written by hand (PT).
- Nothing pins the tab bars' geometry: Playwright has no screenshot assertions, and
  paint.sizes.txt does not measure canvas-drawn tabs (PT).

### Help picker

- It starts from a click on the help button (container_widgets.ts:108-113), so its pointer is
  already up. It runs in non-pointer mode and keeps its own set of fingers for its two-finger
  linger (FrameManager_ops.ts:1185-1318) (PT).
- It has no `on_pointercancel`, so a system cancel leaves that set stale.
- `ToolTip.show` puts the tip at x+10, y+15, under the finger (ui_widgets2.ts:627-662).
- `pickDescribed` reads only `title` (:1124-1141).
- The smartphone report (documentation/research/smartphone-productivity-ux.md:27, 36-44, 211-213)
  asks for it to be repaired for touch rather than replaced. It suggests longer descriptions, the
  reason a command is unavailable, and its faster routes.

### Keyboard and viewport

- `TextBox` has no `inputmode`, `enterkeyhint` or `scrollIntoView`.
- `FrameManager.updateSize` reads `window.innerWidth/innerHeight` every 150 ms and rescales every
  screen vertex by new/old (on_resize, FrameManager.ts:2268-2324). It never reads `visualViewport`.
- The screen and its areas are `position: fixed` (ui_base.ts:1379). `findScreenArea` and the
  screen's mouse position compare `clientX/clientY` with stored positions (simple_events.ts:526-536,
  FrameManager.ts:534), so a transform on the screen would put them off by its offset (PT).
- With `interactive-widget=resizes-visual`, Chrome keeps `innerHeight` when the keyboard opens.
  iOS ignores the setting (PT).
- `core/ui_visualviewport.ts` has helpers that nothing calls.
- `paint/index.html` has no `<meta name="viewport">`, so a phone lays it out about 980 px wide.

### Playwright

- `Mobile Chrome` (Pixel 5) and `Mobile Safari` (iPhone 12) are commented out in
  playwright.config.ts:49-57.
- Only Chromium is installed. WebKit is not.

## Decisions for the owner

Each has a recommendation, and the stages below assume it. Each item marked **behaviour** changes
what other path.ux apps see, so it needs the owner's go-ahead under paint/CLAUDE.md.

1. **D1. The switch.**
   - Recommendation: `cconst.mobile`, typed `boolean | "auto"`, default `"auto"`. `isMobileUI()`
     in scripts/config/const.ts returns it, or `util.isMobile()` when it is `"auto"`. It is read
     on each call, never cached, and cssfont can import it without the theme cycle.
   - Every caller in scripts/ switches to it. The deprecated `IsMobile` follows.
   - An app sets it as a `StartArgs` field. It is fixed for the session.
   - The simple app sets the theme before it builds its `IconManager`, so an app's theme reaches
     icon sizes (**behaviour**: an app theme's `mobileSizeMultiplier` now scales its icons).
   - `addHelpPickers` shows the button when either it or the switch is on (**behaviour**).
   - Paint decides once at start: a `?mobile=1|0` URL flag first, then `matchMedia("(pointer: coarse)")`.
   - Paint keeps `mobileSizeMultiplier` at 1, which would also scale border widths and radii, and
     uses `_mobile` keys instead. `mobileTextSizeMultiplier` is deleted.
2. **D2. A second finger during a one-finger gesture.**
   - Recommendation: in pointer mode, the library listens for `pointerdown` on the window in the
     capture phase. A second pointer goes to the op's new optional `on_extrapointerdown(e)` before
     any element hears it. When the handler claims it, the event stops there.
   - Its moves and ups go to `on_extrapointermove` and `on_extrapointerup`. The op's own pointer
     alone reaches `on_pointer*` (**behaviour**: `PanZoomPanOp` and the node editor's gesture ops
     stop moving with a second finger).
   - Paint claims a second finger only when **both** pointers are touch, on either shell. A pen
     or a mouse keeps F24, so a resting palm beside a pen never cancels a stroke, and the F24
     specs hold unchanged.
   - A claimed finger cancels the stroke, shape gesture or pan, with nothing committed, and hands
     both fingers to a pinch. The handover needs a library API, `toolstack.handOver(ctx, nextOp)`:
     it ends the op as cancelled but keeps both pointer captures and their last positions, and
     starts the next op once the cancel's undo has run. A finger lifted during that gap ends the
     pinch with nothing changed.
3. **D3. A cancelled touch, everywhere.**
   - Recommendation: a cancel is never a release.
     - A ToolOp in non-pointer mode ends with `modalEnd(true)`, or reaches its
       `on_pointercancel`/`on_touchcancel` when it has one.
     - A `UIBase.pushModal` widget gets a new `on_cancel()` that restores what the drag changed.
       Sliders, colour pickers and the drag box implement it. A widget without one gets the
       release, as today, and is listed.
     - The screen tools' fallback to `on_pointerup`, UIBase's `touchcancel` as a mouse-up, and
       `PanZoomPanOp`'s finish on cancel go.
     - `lostpointercapture` in pointer mode is a cancel. The `"touchcanel"` typo is fixed.
   - **Behaviour**: an old op or widget that committed on a cancelled touch now restores.
4. **D4. The keyboard.**
   - Recommendation: `interactive-widget=resizes-visual`, so the layout keeps its size.
   - While a text field has focus, a height change of the window is deferred and applied on blur.
     A width change, which a rotation makes, is applied at once.
   - The focused field is brought into the visual viewport by scrolling it inside its own area,
     not by moving the screen, so pointer mapping is untouched.
   - iOS ignores `interactive-widget`, so iOS waits for D7 and stage 6.
5. **D5. A loaded file under a fixed layout.**
   - Recommendation: a new file argument, `keepScreen`, distinct from `doScreen:false`. The
     document loads with `documentReplaced`, `on_fileload` and the context reset as usual, and the
     file's screen is discarded.
   - The fixed-layout switch is a start argument, and `makeScreen` applies it to every new
     Screen, so New keeps it.
6. **D6. A one-finger drag on a tab bar with touch.**
   - Recommendation: it scrolls a bar that overflows, written by hand. Reordering needs a long press
     (500 ms). In a fixed layout the area docker is not built, so tear-out cannot happen.
7. **D7. The iPhone project.**
   - Recommendation: turn on Pixel 5 now. The iPhone 12 project needs WebKit, a browser download
     (`pnpm exec playwright install webkit`), and waits for the owner's go-ahead. iOS-only work (the
     16 px field font, the keyboard) waits with it.
8. **D8. The UX model and two fingers.**
   - The model language cannot state a two-finger gesture: `GestureEvent` has no second pointer
     (paint/core/gestures.ts:40), and the integration plan's stage 7 (:267) expects this gap.
   - Recommendation: record the gap rather than extend the language in stage 5. The model keeps
     describing paint on the desktop project, where nothing changes. The pinch and the touch
     claim are recorded as code the model cannot read, with a reason, in the gesture tables'
     `side` notes. Extending the language is stage 7's.

## Stages

Work happens on branch `paint-stage-5`, and on a branch of the same name in the path-controller
submodule, since D2 and D3 change simple_events.ts, toolop.ts and toolstack.ts. Each library fault
or change is its own commit, listed in section 9 of the paint implementation plan.

### Stage 5.1. One mobile switch — todo

- D1: `cconst.mobile`, `isMobileUI()`, the callers, `addHelpPickers`, the theme before the icons,
  `mobileTextSizeMultiplier` deleted.
- Paint: the `mobile` start argument, `_mobile` keys in its theme, and
  `<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-visual">`
  in its pages.
- Tests: the switch overrides the user agent both ways and reaches every former caller; an app
  theme's icon size reaches the simple app's icons.

### Stage 5.2. A fixed layout — todo

- A `fixedLayout` start argument, applied by `makeScreen` to each Screen. While it is on:
  - `isBorderMovable` answers false, which also silences the border menu.
  - The header menu is not bound, and the area tab bar is not built, as with `NO_SWITCHER`.
  - `collapseArea`, the split, drag, float and move-attach tools, and `AreaDocker.detach` refuse
    with a `Refusal` reason.
  - Dock panels behave as if `panelLayoutEditable` were false.
- `splitArea` called by app code still works, so a shell builds its layout under the switch.
- D5's `keepScreen`. The open ops pass it when the switch is on.
- Paint: the mobile switch turns the fixed layout on over the current default layout. Stage 6
  replaces that layout. `rebuildKeys` after a load (appstate.ts:286-287) keeps working.
- Tests: no border, menu or tool changes the layout; New and Open keep the layout and load the
  document; paint's round-trip tests pass.
- Docs: documentation/FrameManager.md gets the switch beside the AreaFlags table.

### Stage 5.3. Cancel — todo

- D3, in the library. Unit tests for each path: a pointer-mode op, a non-pointer op, a
  `pushModal` widget with and without `on_cancel`, a screen tool, `lostpointercapture`.
- Correct the stale claim in the stage 4 record (:207), library-notes.md:178 and the integration
  plan (:135).

### Stage 5.4. A second finger and the pinch — todo

- D2 in the library: the window capture listener, routing by id, `on_extrapointer*`, and
  `toolstack.handOver`.
- A library `PinchViewOp` (modal, `NO_UNDO`). It takes two pointer ids and a host
  (`getView()`, `setView(panX, panY, zoom)`), pans by the centroid, zooms by the distance ratio about
  the centroid, and restores the view on cancel.
- `PanZoomContainer` starts it for two touch pointers (**behaviour**, under D2).
- Paint: the canvas implements the host through `ViewHost.setView`. Stroke, shape gestures and pan
  claim a second touch pointer and hand over to the pinch. Two touch pointers with nothing running
  start the pinch.
- D8: the gesture tables record the claim and the pinch as unreadable code, with a reason. The
  kept views are regenerated, and any change in them is explained.
- Tests:
  - The Playwright touch helper gains several fingers (CDP `Input.dispatchTouchEvent` with two
    touch points).
  - Unit tests for routing by id, for the claim beating a widget that stops propagation, and for
    the handover, including a finger lifted during the gap.
  - Playwright: a stroke cancelled by a second finger leaves no pixels and no undo step; a pinch
    zooms about the centroid; a pen with a touch beside it keeps F24. The desktop F24 specs pass
    unchanged.

### Stage 5.5. The help picker — todo

- It stays in non-pointer mode and keeps its own finger set, which routing by id does not touch.
  It gains `on_pointercancel`, which clears that set.
- On touch, the tip is placed above the finger, inside the screen, never under it.
- Content: from the control's meta tag (`readMetaJSON`, documentation/meta_tags.md), falling back
  to `title`: the description, the refusal reason of a disabled control, and the hotkey.
- Look: the frontend design skill sets the tip's placement, size and type on touch, through theme
  keys read with `getDefault`.
- Tests: Playwright on the mobile switch drives the picker by touch, including a cancel.

### Stage 5.6. The keyboard and the viewport — todo

- D4 in `FrameManager`: a `visualViewport` listener, the deferred height change, the field
  scrolled into view inside its area.
- `TextBox`: `inputmode="decimal"` for a number field, and `enterkeyhint="done"`.
- The unused visualViewport helpers are deleted.
- Tests: unit tests with a stubbed `visualViewport`, for a height change while focused, applied on
  blur, and a width change applied at once. The owner checks an Android device by hand.

### Stage 5.7. The tab widget — todo

- First, pin today's geometry: tab rectangles go into the sizes view for every tab bar, read from
  the widget's layout rather than the canvas.
- Fix the faults:
  - `TabPadding` in the change key
  - the missing keys in the `tabs` record
  - one way of measuring text
  - `focus-on-tab-click` parsed as `movable-tabs` is (**behaviour**: desktop tabs stop taking the
    focus on click)
- New theme keys for touch: a minimum tab height, a horizontal pad, the stroke width, padding around
  the close-X hit box, and the active tab's text colour. The defaults reproduce today's values.
- Centre the label and the icon across the bar's height, only when the minimum height is above the
  text's own height, so the desktop does not move.
- The `lineWidth` scaled by dpi waits: it changes the desktop at a ratio of 1.25, and is listed in
  todos.md.
- D6: a hand-written one-finger scroll on touch, and a long press to reorder.
- Look: the frontend design skill sets paint's `_mobile` tab values in paint's theme.
- Tests: the pinned geometry is unchanged on the desktop; on the mobile switch the tabs meet the
  theme's touch sizes.
- Docs: documentation/theming.md gets the `tabs` keys.

### Stage 5.8. Mobile Playwright projects — todo

- Turn on `Mobile Chrome` (Pixel 5), with a `testMatch` for the specs written for touch in 5.2 to
  5.7 and a `?mobile=1` start.
- `Mobile Safari` waits for D7. The desktop projects stay as they are.

### Stage 5.9. Record — todo

- Mark stage 5 done in the integration plan, with what was left to stage 6.
- Section 9 of the paint implementation plan lists each library fault and change.
- documentation/debugging.md gains an entry for each fault whose cause took finding.

## Order

- 5.1 first: every later stage reads the switch.
- 5.3 before 5.4: the handover cancels through the paths 5.3 fixes.
- 5.2, 5.5, 5.6 and 5.7 depend only on 5.1.
- 5.8 and 5.9 last.
- Stage 4's status in the integration plan (:226) still reads todo. Stage 5 depends only on its
  committed work, which is on master.

## Done when

- Typecheck, tests and lint pass at every commit, in path.ux and in the submodule.
- The paint suite passes on the desktop project unchanged, apart from kept views that change for a
  recorded reason.
- With `?mobile=1` in the Pixel 5 project:
  - nothing on the screen changes the layout
  - a cancelled touch commits nothing
  - a second finger turns a stroke into a pinch, with nothing committed
  - the help picker works by touch
  - the tab bars meet the theme's touch sizes
- The owner has checked the keyboard on an Android device.

## Left out

- Marking menus, command sheets, action bars and inspector sheets: stage 6.
- The smartphone report's speculative transactions (lines 144-179): not planned.
- A runtime toggle of the mobile switch. It would need a theme and icon reflow.
- Extending the model language to two fingers: stage 7 (D8).
