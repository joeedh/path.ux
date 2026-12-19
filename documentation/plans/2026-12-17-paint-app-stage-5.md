# Stage 5: what the mobile shell needs from path.ux

Stage 5 of [the integration plan](2026-12-04-paint-app-integration.md#stage-5-what-the-mobile-shell-needs-from-pathux--done).
It makes the library ready for a touch shell. The shell itself is stage 6, which gets its own plan.

Status: **done.** The owner decided D1 to D8 on 2026-12-17: D5 as changed below,
D3 moved to [its own plan](2026-12-17-touch-cancel.md), the rest as recommended.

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
3. **D3. A cancelled touch, everywhere.** Moved to [its own plan](2026-12-17-touch-cancel.md),
   pressure-tested on its own, at the owner's request. The findings above under Touch are its
   starting point.
4. **D4. The keyboard.**
   - Recommendation: `interactive-widget=resizes-visual`, so the layout keeps its size.
   - While a text field has focus, a height change of the window is deferred and applied on blur.
     A width change, which a rotation makes, is applied at once.
   - The focused field is brought into the visual viewport by scrolling it inside its own area,
     not by moving the screen, so pointer mapping is untouched.
   - iOS ignores `interactive-widget`, so iOS waits for D7 and stage 6.
5. **D5. A file keeps a desktop layout and a mobile layout.** Decided by the owner:
   - Loading uses the slot of the running shell. Saving writes the running shell's screen into its
     own slot and carries the other slot through unchanged. It never makes a default layout for the
     other shell: a file saved on the desktop carries a mobile layout only if it already had one,
     and the other way round.
   - The slot key is `isMobileUI()` from D1, not the fixed-layout switch.
   - **How a slot is stored (PT, second pressure test).** Carrying the other slot as a live Screen
     loses data: loading it drops editors the running shell does not register
     (ScreenArea.ts:1707-1711), and saving it re-captures UI data from widgets that never started
     (FrameManager.ts:114, ScreenArea.ts:674). Its raw bytes cannot be copied either, since every
     file carries a fresh schema (file.ts:37) and a file may be saved in the other format.
     - So `FileFull` gains `desktopScreen : string` and `mobileScreen : string`. Each holds a
       self-describing blob: its own schema, version, format and payload. The empty string means
       no layout.
     - Only the running slot is decoded into a Screen. The other is held as its string and written
       back as it was read.
     - The `FileFull` constructor sets both to the empty string, so an old file, which lacks the
       fields, reads as empty (binary keeps the constructor's value, struct_intern.ts:1169-1181;
       JSON skips a missing field, :1691-1696).
     - The old `screen : abstract(Object)` field stays for reading. An old file's screen loads as
       the desktop layout. A new file writes it as an `EmptyStruct`.
     - An older build that opens a new file finds an `EmptyStruct` screen. That is not supported,
       and the release notes say so.
   - **Loading with an empty running slot.** The current screen stays: no screen swap and no
     `afterSTRUCT`. The context reset, `on_fileload` and `completeUpdate` run as usual. This also
     fixes today's fault where a file saved with `doScreen:false` and opened with `doScreen:true`
     leaves `appstate.screen` an `EmptyStruct`.
   - **`doScreen:false`** (paint's checking pass, appstate.ts:272, and most file tests) writes both
     slots empty, and on load neither sets nor clears the held slot. Only the `doScreen` pass
     captures it.
   - **New.** The library gains `clearOtherScreen()`, which empties the held slot. The base
     `createNewFile` calls it, and so does paint's override (appstate.ts:194-204), which does not
     call super.
   - **One hook for every new Screen.** `makeScreen` and `loadFile` (file.ts:209-245, including the
     `screenClass` swap at :218-228) both call one method, `setupScreen(screen)`, which applies the
     fixed-layout switch. So Open keeps it as well as New.
   - **The menu bar.** `ensureMenuBar` (app.ts:510-577) is skipped when the fixed-layout switch is
     on. A fixed shell builds its own menu, and stage 6's mobile layout would otherwise gain a
     desktop menu bar.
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
submodule, since D2 changes simple_events.ts, toolop.ts and toolstack.ts. Each library fault
or change is its own commit, listed in section 9 of the paint implementation plan.

### Stage 5.1. One mobile switch — done

Commits dc922570 (the switch), 33e82f0f (a theme-lookup fault), 341e0fa3 (the dev server's query
string) and 43d10389 (paint's shell choice).

- D1: `cconst.mobile`, `isMobileUI()`, the callers, `addHelpPickers`, the theme before the icons,
  `mobileTextSizeMultiplier` deleted.
- Paint: the `mobile` start argument, `_mobile` keys in its theme, and
  `<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-visual">`
  in its pages.
- Tests: the switch overrides the user agent both ways and reaches every former caller; an app
  theme's icon size reaches the simple app's icons.

### Stage 5.2. A fixed layout — done

- Commits: 60813bb7 (library), 980b3e8f (paint).
- Paint keeps the desktop menu bar under the fixed layout until stage 6 builds the mobile chrome.
- Limits found:
  - A legacy screen re-encoded on mobile loses UI data not yet applied to its areas. Fixed in
    review: the touch shell now carries an old file's screen as its written bytes (below).
  - The simple framework's own default `createNewFile` throws without `ctx._ctxClass`; the tests
    override it, as apps do.

- A `fixedLayout` start argument, applied by `makeScreen` to each Screen. While it is on:
  - `isBorderMovable` answers false, which also silences the border menu.
  - The header menu is not bound, and the area tab bar is not built, as with `NO_SWITCHER`.
  - `collapseArea`, the split, drag, float and move-attach tools, and `AreaDocker.detach` refuse
    with a `Refusal` reason.
  - Dock panels behave as if `panelLayoutEditable` were false.
- `splitArea` called by app code still works, so a shell builds its layout under the switch.
- D5's two screen slots, `clearOtherScreen()`, `setupScreen()` and the skipped `ensureMenuBar`, in
  the simple framework.
- Paint: the mobile switch turns the fixed layout on over the current default layout. Stage 6
  replaces that layout. `rebuildKeys` after a load (appstate.ts:286-287) keeps working.
- Tests:
  - No border, menu or tool changes the layout.
  - New and Open under the fixed layout keep it and load the document.
  - A file saved on the desktop keeps a mobile layout it was opened with, byte for byte, even one
    holding an editor the desktop does not register; it gains none it did not have. The same the
    other way round.
  - An old binary file and an old JSON file load their screen as the desktop layout.
  - A desktop save opened on mobile gives the mobile shell's current layout.
  - A binary file saved as JSON keeps the carried slot.
  - New then Save writes the other slot empty.
  - A `doScreen:false` save opened with `doScreen:true` keeps the current screen.
  - An old file in the touch shell reads each document object once, never builds its desktop
    layout, opens when the touch build lacks a desktop editor, and keeps the layout's bytes cut
    where the screen ends.
  - A bad layout slot is warned about and left out; a file cut short is still refused.
- Changed in review (the fourth pass):
  - **An old file in the touch shell.** It is read without its `screen` field, so its document
    objects are read once and its desktop Screen is never built. The field's bytes, which end the
    file, become the desktop slot, cut where the screen ends.
  - **Checking a slot.** A carried slot, and an old file's layout, are walked with every class
    swapped for a plain object, which checks the bytes and builds nothing. One that will not read
    is dropped with a `console.warn` (the simple framework has no load-warning path).
  - **A bad running slot.** The file opens with the shell's current screen, and a warning, instead
    of being refused. A check load (`doScreen:false`) no longer decodes either slot, except an old
    file's layout in the touch shell: a read that runs off its end means the file was cut short,
    which still refuses it, as does a file cut short anywhere else.
  - Mobile-slot unit tests set `cconst.mobile = true` and restore it, since vitest resolves
    `"auto"` to desktop.
  - Paint's round-trip tests pass.
- Docs: documentation/FrameManager.md gets the switch beside the AreaFlags table.

### Stage 5.3. Cancel — moved

- To [its own plan](2026-12-17-touch-cancel.md). Stage 5 does not wait for it: paint's gestures
  run in pointer mode, where a cancel already restores, and the handover in 5.4 cancels through
  that path.

### Stage 5.4. A second finger and the pinch — done

- Commits: submodule 484b67e, parent ba03dc36 (library), bcf0190d (paint).

- Built as planned. Choices made while building:
  - Only a touch pointer is claimed, and only when the op's own pointer is touch too. A pen with
    a palm beside it keeps F24.
  - The D8 notes are `GestureTable.unreadable`, passed to a new optional `MachineDecl.unreadable`
    that the adapter adds to its `unreadable` side table. No kept view prints that table, so the
    kept views did not change.
  - The barrel gains `PinchViewOp`, `PinchHost`, `HandedPointer` and `keepModalPointers`.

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

### Stage 5.5. The help picker — done

- Commits: b24d94b8 (library), 62f733f0 (paint).
- The popup around a tip drew a second box, on the desktop too; 360712e9 fixed it at the owner's
  request.

- It stays in non-pointer mode and keeps its own finger set, which routing by id does not touch.
  It gains `on_pointercancel`, which clears that set.
- On touch, the tip is placed above the finger, inside the screen, never under it.
- Content: from the control's meta tag (`readMetaJSON`, documentation/meta_tags.md), falling back
  to `title`: the description, the refusal reason of a disabled control, and the hotkey.
- Look: the frontend design skill sets the tip's placement, size and type on touch, through theme
  keys read with `getDefault`.
- Tests: Playwright on the mobile switch drives the picker by touch, including a cancel.

### Stage 5.6. The keyboard and the viewport — done

- Commit: f2ffa13f. The owner checked the on-screen keyboard on an Android phone on 2026-12-18:
  see the Android check below.

- D4 in `FrameManager`: a `visualViewport` listener, the deferred height change, the field
  scrolled into view inside its area.
- `TextBox`: `inputmode="decimal"` for a number field, and `enterkeyhint="done"`.
- The unused visualViewport helpers are deleted.
- Tests: unit tests with a stubbed `visualViewport`, for a height change while focused, applied on
  blur, and a width change applied at once. The owner checks an Android device by hand.

### Stage 5.7. The tab widget — done

- Commits (as of the 2026-12-17 squash; rewritten by any later squash):
  - 650e1aa0: the sizes view pins each tab bar's tab rectangles
  - 346b255f: the four faults (`focus-on-tab-click` is the behaviour change)
  - e2d6670f: the touch theme keys, the centring, and a close-X hit box that stops at its tab
  - e27897a9: D6, in scripts/widgets/tab_touch.ts; any second finger ends a pending press
  - 970ea9ae: paint's `_mobile` tab values, and the tab spec in Mobile Chrome
- The Properties editor now gives its tab bar the pane's width (`maxExtent`), so on a phone its
  tabs scroll within the pane instead of running off its edge. This holds on the desktop too: a
  Properties pane dragged narrower than its tabs scrolls them. At the default layout the desktop
  sizes view is unchanged.
- A consequence of the focus fix: a freshly split area stopped becoming the active area, since
  the focus its tab took used to do that. The owner decided on 2026-12-17 that a split the user
  makes activates the new area. `splitArea` takes an `activate` argument, which the split tool and
  the area drag pass (with the focus fix's commit). A split from code (an app or a fixed shell
  building its layout) leaves the active area alone. One fault pin relied on the old path
  and now sends its own `mouseover` (documentation/debugging.md).
- The owner also approved fixing the tooltip's second box (360712e9, "A tooltip draws one box,
  on the desktop and on touch"), recorded in section 9 of the implementation plan.
- The phone layout clips: the Properties pane is narrower than its tabs and some of its labels.
  The owner accepted the clipping until stage 6, which builds the touch shell's own layout.
- Centring applies to horizontal bars only. Vertical bars keep their labels where they were.
- `TabActiveText` defaults to `""`, which means `TabText`'s colour, so an app that recolours
  `TabText` keeps one colour for both.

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

### Stage 5.8. Mobile Playwright projects — done

- Commit: 66d9a009. It matches pinch.spec.ts and help_picker.spec.ts; tabs.spec.ts joined it in
  5.7.

- Turn on `Mobile Chrome` (Pixel 5), with a `testMatch` for the specs written for touch in 5.2 to
  5.7 and a `?mobile=1` start.
- `Mobile Safari` waits for D7. The desktop projects stay as they are.

### Stage 5.9. Record — done

- The commit that writes this line. Stage 5 stays open in the integration plan until 5.7 lands.

- Mark stage 5 done in the integration plan, with what was left to stage 6.
- Section 9 of the paint implementation plan lists each library fault and change.
- documentation/debugging.md gains an entry for each fault whose cause took finding.

## Order

- 5.1 first: every later stage reads the switch.
- The touch-cancel plan is separate and can run before, after or between these stages.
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
  - a second finger turns a stroke into a pinch, with nothing committed
  - the help picker works by touch
  - the tab bars meet the theme's touch sizes
- The owner has checked the keyboard on an Android device. Done on 2026-12-18; see below.

### The Android check (2026-12-18)

- Device: a Samsung Galaxy phone, Chrome 159, Samsung Keyboard. Chrome was driven over USB
  (`adb forward` to `chrome_devtools_remote`), with a trace of focus, key, resize and removal events.
- Typing into Radius, Spacing, Opacity and Name kept the keyboard open, including invalid text and
  a field backspaced empty. Nothing blurred the field or rebuilt it.
- The field moved above the keyboard. The window kept its height (`innerHeight` 693) while only the
  visual viewport shrank, as `interactive-widget=resizes-visual` intends.
- Enter ends the edit, and so does a press outside the field (`endEditOnPressOutside`), as designed.
- Rotation closes the keyboard. A plain page holding one input does the same on this phone, and the
  trace shows paint neither blurs nor moves the field, so this is Chrome's behaviour.
- `?mobile=0` runs the desktop shell on the phone. Chrome's "Desktop site" does not change the
  shell, since paint chooses it from a coarse pointer, not the user agent.
- The dev server listens on `::1`, while `adb reverse` connects to 127.0.0.1, so a phone needs a
  relay from 127.0.0.1 to `[::1]:5050` (or `chrome://inspect` port forwarding).

## Left out

- Marking menus, command sheets, action bars and inspector sheets: stage 6.
- The smartphone report's speculative transactions (lines 144-179): not planned.
- A runtime toggle of the mobile switch. It would need a theme and icon reflow.
- Extending the model language to two fingers: stage 7 (D8).
