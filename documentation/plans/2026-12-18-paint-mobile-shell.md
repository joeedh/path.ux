# Plan: paint's touch shell (stage 6)

Status: **in progress; the owner accepted every design recommendation on 2026-12-18.** Each stage has its own status line, written as the work goes.

- Design and mockups: [2026-12-18-paint-mobile-shell-design.md](2026-12-18-paint-mobile-shell-design.md).
  The stages assume each of its questions goes the way it recommends. A question answered
  otherwise changes or removes the stage that names it.
- Parent: stage 6 of [the integration plan](2026-12-04-paint-app-integration.md).
- Builds on [stage 5](2026-12-17-paint-app-stage-5.md) and
  [the touch slider plan](2026-12-18-mobile-slider-popup.md).
- The pressure test's findings are folded in, and listed at the end (PT1 to PT20).

## Ground rules for every stage

- Work on branch `paint-stage-6`, in a worktree beside the repo (`../path.ux-paint-stage-6`), and
  land by rebase and fast-forward, as the root CLAUDE.md asks.
- **The gate.** Every commit passes `pnpm run typecheck`, `pnpm run test` and
  `pnpm run lint:eslint:check`, and `pnpm run lint:prose` reports exactly the 5 known findings.
  lint:prose exits 1 at those 5, which is the repo's accepted state, so `pnpm run lint:check` is
  not the gate (PT4). A stage that adds a prose finding fixes it before it commits.
- A stage that changes widgets that run tools also runs `pnpm run test:tracked`.
- **The desktop does not change.** At every commit the paint Playwright suite passes on the
  `chromium` project, and paint's sizes view is unchanged. A stage that needs a desktop change
  stops and asks.
- **Phone specs** (PT5). The `chromium` project has no `testMatch` (playwright.config.ts:38-55), so
  a new spec runs there too. Each phone spec therefore does what slider_popup.spec.ts:13-27 does:
  `test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true })` and an
  explicit `?mobile=1`, and is added to the `Mobile Chrome` project's `testMatch` in the commit
  that adds it.
- paint/CLAUDE.md applies: commands are ToolOps with toolpaths, drags are modal ToolOps, colours
  and sizes come from paint/core/theme.ts through `getDefault`, and the library is imported as
  `"path.ux"`.

## What the two shells share, and what each owns

The integration plan's risk: if the touch shell copies editor code, the two shells stop being one
model. So the touch shell adds chrome and puts the desktop's own editors in it. Where the touch
shell needs what a desktop builder already builds, the builder is turned into a helper both call
(PT10).

### Shared, unchanged

- paint/model/, paint/brush/, paint/render/.
- Every command: paint/ops/ (the list in paint/ops/index.ts) and paint/core/toolpaths.ts.
- paint/core/context.ts, api_define.ts, toolstack.ts, gestures.ts, clipboard.ts, icons.ts,
  icon_ids.ts.
- paint/editors/canvas/canvas_view.ts, canvas_touches.ts, canvas_keys.ts; paint/editors/
  typed_number.ts, button_text.ts, editor_body.ts, discard_question.ts.

### Shared, edited by this stage (PT11)

| File                                          | Edit                                                                        | Stage |
| --------------------------------------------- | --------------------------------------------------------------------------- | ----- |
| paint/editors/menu.ts                         | builds the menu bar from commands.ts                                        | 2     |
| paint/editors/layers/layers_editor.ts         | reads layer_commands.ts; gains `commandRow`                                 | 2     |
| paint/core/appstate.ts                        | `makeScreen` picks the layout; `setupScreen` and load add the sheets        | 4, 5  |
| paint/editors/canvas/canvas_editor.ts         | header controls only with a header; mode controls through the shared helper | 4     |
| paint/core/theme.ts                           | `phonebar`, `phonecontext`, `phonesheet` records; `_mobile` layer sizes     | 4, 5  |
| paint/editors/layers/layer_list.ts            | the touch check box; public `startRename(id)`                               | 5     |
| paint/core/context.ts                         | `phone.sheet`, read-only                                                    | 5     |
| paint/toolmodes/toolmode.ts                   | `buildContextRow`, `updateContextRow`                                       | 6     |
| paint/toolmodes/paint_mode.ts                 | `brushField` and the rebuild key shared by the Tool tab and the context row | 6     |
| paint/toolmodes/shape_mode.ts                 | `newShapeFields(con)` shared by the New Shape panel and the context row     | 6     |
| paint/editors/properties/properties_editor.ts | public `showTab(name)`, for "Edit in Properties"                            | 7     |
| paint/core/screen_keys.ts                     | exports `everyModeKeys` and `REPLACED` for the route test                   | 8     |
| paint/core/settings.ts                        | `pinnedCommands`                                                            | 8     |

### Shared, new

- **paint/core/commands.ts**: the main menu as data, one `MenuTemplate` per group (File, Edit,
  Select, Layer, View), plus `COMMAND_NOTES`, a table of touch notes keyed by toolpath (PT17).
  The desktop menu bar, the command sheet and the selection's More sheet all read it.
- **paint/editors/layers/layer_commands.ts**: the seven layer commands and short labels, moved out
  of layers_editor.ts:32-43. The desktop button row and the touch layer bar both read it.
- **paint/toolmodes/mode_controls.ts**: rebuilds a container when the mode changes, as
  `CanvasEditor._buildModeControls` and `_headerMode` do now (canvas_editor.ts:210-220, 250-252).
  The canvas header and the context row both use it.

### Owned by the desktop shell

- paint/core/layout.ts; the menu bar registration; the canvas header's controls
  (canvas_editor.ts:198-208) and `ToolMode.buildHeader`, built only when the canvas has a header.

### Owned by the touch shell (new files)

- paint/core/phone_layout.ts: the touch arrangement, beside layout.ts.
- paint/editors/phone/top_bar.ts: `PhoneTopBar`. Its `define().flag` holds `HIDDEN`,
  `NO_HEADER`, `NO_SWITCHER`, `NO_HEADER_CONTEXT_MENU` and `NO_COLLAPSE`, and it fixes its height
  through `minSize[1] = maxSize[1]`, as `MenuBarEditor` does (scripts/simple/menubar.ts:50-83)
  (PT16). It holds the commands button, the document's name and state, a `noteframe-x` for
  notices (PT1), and the help picker.
- paint/editors/phone/main_bar.ts: `PhoneMainBar`, flagged and sized the same way, holding the
  context row and the main bar.
- paint/editors/phone/sheets.ts: the Properties and Layers sheets, one open at a time, their
  heads, and the layer bar.
- paint/editors/phone/tool_picker.ts, selection_sheet.ts, command_sheet.ts, routes.ts.
- paint/CLAUDE.md's folder list gains `editors/phone/`.

### The boundary, enforced

- A shared editor differs between shells only through these, each set from outside it:
  - the area flag `NO_HEADER` (L1)
  - `LayersEditor.commandRow`, set before init through L2's `configure` hook (PT2)
  - the `ToolMode` context-row hooks, which the desktop never calls
  - `PropertiesEditor.showTab(name)`, which the touch shell calls (PT11)
- Two touch behaviours live inside a shared widget, since the desktop route has no touch form:
  `LayerList`'s check box (design Q8), shown when `isMobileUI()` is true, and its Rename entry
  through `startRename`.
- **Stated exception to "every command is a ToolOp"** (PT18): opening the rename field, a sheet,
  a picker or a menu is UI, as opening a desktop menu is. Each write they lead to goes through a
  toolpath or an undoable datapath set.
- `tests/paint/shell_boundary.test.ts` reads paint's sources and fails if `isMobileUI`,
  `chooseMobile`, `cconst.mobile`, `fixedLayout` or `(pointer: coarse)` appears outside app.ts,
  core/shell.ts, core/appstate.ts, core/phone_layout.ts, editors/phone/ and layer_list.ts (PT20).

### State the shell keeps

- Which sheet is open is UI state, readable by datapath (`phone.sheet`, read-only, `.noUndo()`)
  for stage 7 of the integration plan.
- Pinned commands live in `UserSettings`, never in a file.
- Sheets are independent areas, which a saved layout leaves out (FrameManager.ts:971-973). The
  shell adds them after every new or loaded screen.

## Library changes

- Each is made in path.ux in its own commit and listed in section 9 of
  [the paint implementation plan](2026-12-04-paint-app-implementation.md).
- **Needs approval** marks a change another path.ux app could see. Under paint/CLAUDE.md it waits for
  the owner.
- A change under `scripts/path-controller` (possibly L7, PT12) is committed in the submodule first,
  on a branch named like the parent's, then the gitlink is bumped. Its default branch is not moved
  without asking.
- **Large files** (PT14). FrameManager.ts is 75.7 KB and ScreenArea.ts 49.9 KB, both over the
  35 KB rule. New code goes in new modules (scripts/screen/sheet_area.ts); the two files take only
  the hooks that call it. Whether to split them first is design Q17.
- Barrel: each addition is named below, and the built `Object.keys()` is diffed against a baseline.

- **L1** (stage 3, no approval needed). `AreaFlags.NO_HEADER`: an area with it builds no visible header and no help picker. `makeHeader` still returns a row, kept out of the DOM. `Area.setNoHeader(on)` sets the flag on a built area and runs `makeHeader` again, which removes the old header (ScreenArea.ts:490-493) (PT2).
- **L2** (stage 3, no approval needed). Sheet areas, in scripts/screen/sheet_area.ts, reached through `screen.popupArea(cls, { sheet: { height, bottomInset }, flag, configure })` (FrameManager.ts:728-730) (PT15). `flag` is ORed and `configure(area)` runs before `switchEditor`'s `checkInit` (a new `SwitchEditorOptions.configure`) (PT2). No titlebar; a head container the app fills; full width; placed above `bottomInset` and placed again on resize; Escape and `hide()` hide it, `close()` removes it (PT3). A hidden sheet is skipped by `findScreenArea`; no other area is (PT12). The popup area's look reads theme keys that fall back to today's inline values (ui_dialog.ts:213-218) (PT12). Barrel: the type `PopupAreaArgs`.
- **L3** (stage 8, no approval needed). `CommandSheet` (scripts/menu/command_sheet.ts): rows from a `MenuTemplate`, search, groups, a note or the refusal under each row, notes from a table the app passes (PT17). Row reading becomes one function, `readTemplateRow(ctx, item, hotkeyLookup)`, used by `createMenu` (menu_ops.ts:93-145), `CommandSheet` and uxadapter/menus.ts:40-80. Each passes its current hotkey order, so nothing changes (PT10). Barrel: `CommandSheet`, `readTemplateRow`.
- **L4** (stage 9, needs approval, opt-in). A back stack (scripts/screen/back_stack.ts): with `cconst.backCloses` on, a slider panel, popup or sheet pushes a history entry and Back closes the topmost. Default off. Barrel: `pushBackEntry`.
- **L5** (stage 10, no approval needed). The marking menu: `marking-menu-x` and its modal `MarkingMenuOp` (`NO_UNDO`) over a prepared snapshot. Barrel: `MarkingMenu`, `MarkingMenuOp`, `MarkingSlot`.
- **L6** (stage 11, needs approval). File names on the web. The download fallback names every file "untitled" (web_api.ts:191-211); `showSaveFilePicker` is called with no `suggestedName` (:181); `saveAppFile` passes no name (app_ops.ts:114-160). Pass the remembered file's name as `defaultPath`, and use it for both. Desktop Chrome's save dialog then suggests a name too (PT20).
- **L7** (stage 1, needs approval). Only if stage 1's probe finds it: a scroll that starts on a `Button` does not scroll. The likely cause is the modal's window touch handlers preventing the default (simple_events.ts:602-648, 718-729), which is in the submodule (PT12).
- **L8** (stage 6, needs approval, touch). A touch release on a disabled `Button` shows its description and refusal above the finger, as a disabled slider trigger does. Today `dropClicksWhileDisabled` drops the click (ui_button.ts:11, 33) (PT19).

## Stages

### Stage 1. Probe a scroll that starts on a button

Status: **done** (library a1f72698 with submodule 42b35fb; the probe in the commit after it).

- Result: the probe found the fault, and a second one beside it. On a phone a scroll that
  started on a `Button` did not scroll, and a tap on a `button-x` did nothing at all. Both came
  from the button's modal: its default touch handlers cancelled `touchstart`, which stops the
  browser both scrolling and clicking, and the button's release left the action to that click
  under `isMobileUI()`. An `iconbutton-x` acts on its own release, so it tapped but did not scroll.
- Fix (L7, approved): a modal handler set may carry `letTouchScroll`, which leaves the browser
  its `touchstart` and `touchmove` (submodule). `Button` sets it, acts on a touch release in
  either shell, and drops the click the browser sends after. The tap fix is the design's rule "a
  press arms, a release acts", so it is listed under L7; the owner may want to look at it.
- `IconButton` still takes a scroll that starts on it; it is left for a stage that needs it.
- Follow-up (L7, 74edc343), found on the owner's Android phone: a scroll that started on a
  `DropBox` scrolled, but its menu opened anyway. `ButtonEventBase` ran `_onpress` on
  `pointerdown`, and a `DropBox` opens its menu there, so the cancel came too late. A finger's
  press now only arms, `_onpress` runs at its release, and a cancelled press runs nothing; a
  mouse still acts on the press.
  - Covered with it: `VectorPopupButton`, which shares the path, opens its touch panel at that
    release. The electron and nwjs `DropBox._onpress` overrides are called the same way.
  - Not on this path: `IconButton._onpress` runs only from `click()` (the keyboard), and the
    menu wrangler's two calls come from a key and from a pointer moving across a menu bar while
    a menu is already open.
  - Pinned in phone_probes.spec.ts (a drag from a menu button opens nothing, a tap opens it, a
    mouse opens it at the press) and tests/buttonPressArms.test.ts.
- playwright/paint/phone_probes.spec.ts pins both, in the chromium and Mobile Chrome projects.

- Why: the sheets and the context row are full of library buttons. `Button` takes a modal on
  `pointerdown` (ui_button.ts:106), and a modal adds window touch handlers that prevent the
  default. Whether a scroll under way survives that is not known.
- `playwright/paint/phone_probes.spec.ts` builds a scrolling column of tool buttons at
  `?mobile=1` and drags a finger up from one with CDP touch events.
- Scrolls, and the button does not fire: the spec stays as a pin. Otherwise: record the fault in
  documentation/debugging.md, ask the owner (L7), and fix it, in the submodule if the cause is
  there.
- Done when: the result is recorded here and the spec passes.

### Stage 2. Shared command data

Status: **done** (ac0b8a77).

- As planned. `COMMAND_NOTES` waits for stage 8, which is the first to read it.
- tests/paint/commands.test.ts also checks that no toolpath appears twice in the menu, and that
  each layer command is a row of the Layer group. menus.spec.ts and layers.spec.ts pass unchanged.

- commands.ts holds the five groups with the labels and hotkey texts of editors/menu.ts:14-51;
  `registerMainMenu` maps them onto `con.menu`. layer_commands.ts holds the layer commands;
  `LayersEditor` reads it and gains `commandRow`, true by default.
- Tests: `tests/paint/commands.test.ts` calls `registerUndoRedo()` and `register()` first, as
  tests/paint/unsaved.test.ts:10-20 does (PT20), then checks every row parses with
  `parsePathOverrides` and names a registered tool. menus.spec.ts and layers.spec.ts pass
  unchanged; the sizes view is unchanged.
- Done when: the desktop menu and Layers buttons come from the shared data, with no visible change.

### Stage 3. Library: headerless areas and sheet areas (L1, L2)

Status: **done** (L1 f2f989b4, L2 a8471cd4). Q17 decided: no split now; the new
code goes in `sheet_area.ts`.

- L1 as planned. `getBarHeight` answers 0 for a headerless area, and a header built again keeps
  the tile's tab bar aside rather than losing it with the old header.
- L2 as planned. `headHeight` is a third `sheet` option, since the head's height has to be known
  before the editor is laid out, as a popup titlebar's is. The popup frame's two inline values
  became the theme keys `PopupBorderWidth` and `PopupShadow`; a sheet reads `SheetBG`,
  `SheetRadius` and `SheetShadow`.
- Escape on a sheet hides it and passes every other key to the editor.
- Tests: tests/fixedLayout/noHeader.test.ts and sheetArea.test.ts.

- L1 and L2, two commits, as in the table.
- Under a fixed layout `popupArea` and `removeArea` are not refused (only `collapseArea` and
  `floatArea` are, FrameManager.ts:1425, 2729), and a sheet's borders stay immovable
  (`isBorderMovable`, :2417-2418).
- Tests, in vitest (PT7): the library's tests already hold a simple-app screen
  (tests/fixedLayout/app.ts:11-65), so these do too:
  - `NO_HEADER` set by `define()` builds no header or help picker; `setNoHeader` on a built area
    removes its header.
  - `configure` runs before `init`; `flag` is set before `init`.
  - A sheet sits above `bottomInset` and moves with a resize; Escape hides it and keeps its
    editor; `close()` removes it.
  - `findScreenArea` skips a hidden sheet and nothing else.
  - A popup area made without `sheet` has today's inline style.
- Docs: documentation/FrameManager.md: `NO_HEADER` beside the area flags, and sheet areas.

### Stage 4. The phone layout and its bars

Status: **done** (the commit after a8471cd4).

- As planned, with these differences:
  - The tiles are library icon buttons with a word under them, in a column that passes a press
    on the word to its button (editors/phone/tile.ts). Undo and Redo are `tool(...)` buttons, so
    they follow `canRun` as the desktop's do.
  - Two style classes: `phonebar` (a 24 px glyph in a 44 px target, the bars' sizes and fonts)
    and `phonetile` (the button inside a tile, which is itself the target).
  - "File saved" is checked through a real Save with the memory pickers the other specs use.
  - The desktop slot's round trip is not checked in the page: a page runs one shell, so it can
    neither make a desktop slot nor read one. The phone slot's round trip and the old mobile slot
    are checked.
  - The shell boundary test (tests/paint/shell_boundary.test.ts) lands here, with the first
    shell code outside app.ts.
  - The phone layout has no Properties or Layers editor, so the phone specs that worked in them
    change: phone_probes.spec.ts builds its column in the top bar; help_picker, tabs and
    slider_popup are marked `fixme` here and open the Properties sheet from stage 5 on.
- New icons: MENU, PROPERTIES, LAYERS.

- phone_layout.ts builds the top bar, the canvas and the main bar under the fixed layout
  (`splitArea` from app code still works). The canvas `super.makeScreen()` made already has a
  header, and `splitArea` copies areas (layout.ts:28-29), so the layout calls
  `setNoHeader(true)` on the canvas (PT2).
- `PaintAppState.makeScreen` builds it when `isMobileUI()` is true, without `ensureMenuBar`
  (appstate.ts:299-308).
- `CanvasEditor.makeHeader` builds its controls only with a header; its mode controls move to
  mode_controls.ts.
- The bars. Controls whose stage has not landed are drawn disabled with a reason, never silent
  (PT20): the commands button until stage 8, the tool tile until 6, Properties and Layers until 5.
  Undo and Redo are `tool(ToolPaths.UNDO)` and `tool(ToolPaths.REDO)`. The name comes from the
  remembered file. After one download that is `untitled.pxpaint` until L6 lands (PT20).
- Notices: "File saved" (app_ops.ts:147) and `showNotice` (appstate.ts:145-149) reach the top
  bar's noteframe (ui_noteframe.ts:321-344). Paint's refusals keep going to the status line
  through its own reporter (paint/app.ts:19-21) (PT1).
- Old layouts (design Q14): a mobile slot with no `PhoneMainBar`, loaded with `doScreen` on, is
  replaced by the phone layout keeping the canvas's pan and zoom. A `doScreen:false` check load
  replaces nothing (PT20).
- Tests, `playwright/paint/phone_shell.spec.ts` (PT7): the three areas, no menu bar, no area
  header, one help button; a stroke then Undo and Redo by tap; a pinch still zooms; "File saved"
  shows after Save. The file round trips run in the page through `page.evaluate` on the live
  state: the phone layout and the desktop slot survive save and open; a stage 5 mobile slot opens
  as the phone layout with the view kept.

### Stage 5. The Properties and Layers sheets

Status: **done** (9b9b205d; library commits 06ed46c8, 4560e075 and f4d52574).

- As planned, with these differences:
  - The sheets are made at their first use, by the main bar, rather than with every new or loaded
    screen. A sheet is an independent area, so no saved screen holds one either way.
  - The layer bar's Duplicate, Up and Down are `tool()` icon buttons, which needed a library
    addition: `tool()`'s object form takes `icon` (06ed46c8), since the layer tools have none.
  - Two library faults came up and are fixed in 4560e075: a tap on a menu row on a phone closed
    the menu without running the row, and a sheet lost its scroll when it showed again.
  - A third fault, fixed in f4d52574: `clampPopup` measured a popup container that the menu inside
    does not size, so a menu opened at the right edge ran off the screen.
  - The check box test does not undo: selection is `NO_UNDO` by design. It checks instead that a
    box adds to the selection as Shift+click does.
  - help_picker, tabs and slider_popup open the Properties sheet (`openPhoneSheet`). The tab bar
    test narrows the screen to 160 px, since a sheet is the screen's width and its two tabs fit.
- `phone.sheet` reads the open sheet, "" with none.
- New icons: ADD, DUPLICATE, ARROW_UP, ARROW_DOWN, MORE, CHEVRON_UP, CHEVRON_DOWN, CLOSE.

- sheets.ts makes two L2 sheets after every new or loaded screen, with `bottomInset` the main
  bar's height, `flag` `NO_HEADER`, and `configure` turning `commandRow` off on the Layers editor.
  The shell fills each head: grip, title, chevron (half or full height), close.
- One open at a time; closing hides; the main bar's tile of the open sheet is drawn selected.
  Presses on the canvas above act as usual (design Q3).
- The layer bar reads layer_commands.ts: name and kind, Add (Raster or Vector), Duplicate, Up,
  Down, More (Delete, Clear, Rename). Rename calls `LayerList.startRename(id)`, the path the
  double-click takes (layer_list.ts:243). The check box runs `SelectShapesOp.of([id], TOGGLE)`,
  as Shift+click does (:154-157). `_mobile` sizes: rows 48 px, shape rows and toggles 44 px.
- Tests:
  - `phone_sheets.spec.ts`: open, close, scroll and tab kept; a slider in the sheet draws as a
    trigger and opens a floating panel over it (ui_base_props.ts:61-80); a stroke with the sheet
    open paints and leaves it open; each layer bar command runs, undoes and redoes; two check
    boxes select two shapes; Rename by More.
  - Keyboard (PT9): Pixel 5 emulation has no keyboard, and the stage 5.6 stub is vitest only
    (tests/keyboardViewport.test.ts). A vitest case runs `scrollAboveKeyboard`
    (keyboard_viewport.ts:58-69) on a field inside a sheet-shaped area with a stubbed
    `visualViewport`. The phone check covers the rest.
  - `LayerList` toggles by check box, in vitest. `pnpm run test:tracked`.

### Stage 6. The tool picker and the context row

Status: **done** (bba46c36; library commits f1f38c4b (L8), edb992e0, 65219df9,
and ed2ec8c with its gitlink 1e24c19a, then ffa5370e).

- Where it differs from the text below:
  - L8 covers `IconButton` as well as `Button`: the main bar's Undo is an `IconButton`. It is
    left off the slider base, whose touch trigger already explains a disabled press.
  - The picker's switch and shape tiles bind `tools.mode == <value>` and
    `tools.shapeTool == <value>`, the form the desktop's icon strips bind, with undo off as
    `prop()` turns it off for those `noUndo` paths.
  - The context row's colours are bare swatches made by `contextSwatch` (toolmode.ts), not by
    `brushField`: `prop()` sets a colour button beside a "Color" label. Shape mode's row is
    `newShapeFields(row, true)`, which makes the same swatches.
  - The brush rows show the brush's name only. The mockup's colour dot and size need a row
    decorator that `ListBox` does not have. `ListItemText` (edb992e0) sizes the rows' text.
  - At 393 px the row's slider names are cut to "Ra…" and "Stre…": the trigger's value chip
    is at least 64 px and its gap 8 px, both fixed in the library. Asked of the owner.
  - Three library faults met on the way, each fixed in its own commit: `IconCheck.click()`
    wrote nothing (65219df9), an undoable `path == value` write failed to parse (ed2ec8c), and
    ListBox could not theme its other rows' font (edb992e0, an addition).
  - The stage 5 clamp fix (f4d52574) moved the asset gallery's popup off the screen, since it
    counted rows a clipping frame hides; ffa5370e stops the walk at a clipping element.
  - Found on the owner's phone: a closed sheet left its screen borders drawn, a grey bar across
    the screen at the sheet's top edge. BORDERFIX hides an edge that only sheets own, open or
    closed; phone_sheets.spec.ts counts the drawn borders around each open and close.
  - The context row leaves the sheets 56 px less room, so `phone_sheets.spec.ts` scrolls the
    Properties sheet to its first slider before tapping it.
  - `phone.sheet` (stage 5) joins the UX model views and the notification table: it is polled,
    since opening a sheet notifies nothing.

- `buildContextRow` and `updateContextRow` (PT10):
  - Paint: Radius, Strength and colour through `brushField`, the helper `buildBrushFields` now
    uses, rebuilt on the key the Tool tab uses (brush id and `settings.brushUndo`,
    paint_mode.ts:139-152, 176-203).
  - Shape, nothing selected: `newShapeFields(con)`, the helper the New Shape panel now uses, so
    `useFill` and `useStroke` come with it (shape_mode.ts:276-282).
- The tool picker binds what the desktop header binds: `tools.mode` and `tools.shapeTool` by
  datapath (canvas_editor.ts:202, shape_mode.ts:267-269), and the brush list
  `listbox("tools.brushes")`. One-shot routes (keys, the marking menu) keep the toolpaths
  (PT10).
- Tests: `phone_tools.spec.ts`: the picker switches mode, brush and tool; Radius in the context
  row makes a step with "Undo brush changes" on and none with it off; with L8, a press on a
  disabled Undo shows its reason. Without L8 there is no fallback: a disabled control stays
  silent on press, as on the desktop, and its reason is reached through the help picker and the
  command sheet (PT19). A vitest case resolves each context-row path on a live
  `new PaintAppState().api`, not generated/ (PT8). `pnpm run test:tracked`.

### Stage 7. The selection's action bar and its full set

Status: todo.

- With shapes selected, the context row shows the target and Duplicate, Raise, Lower, Delete,
  More, as tool buttons.
- More is a popup (it holds no sliders) built from commands.ts's Edit and Select groups plus the
  four nudges (`SHAPE_LEFT` and the rest) and Edit in Properties, which calls
  `PropertiesEditor.showTab("Tool")` and opens the sheet (PT10, PT11). Its top stays below the
  selection's lowest point when the canvas has room.
- Tests: `phone_actions.spec.ts`: a touch box selection shows the bar; each command runs, undoes
  and redoes; a nudge moves 1 px; a press outside More closes it and paints nothing.
  `pnpm run test:tracked`.

### Stage 8. The command sheet, and every command reachable

Status: todo.

- L3 (two commits: the `readTemplateRow` refactor with no behaviour change, then `CommandSheet`).
  Docs: documentation/menus.md.
- Paint's sheet: groups and notes from commands.ts, search, group chips, pins (at most eight),
  refusals under rows, and the menu row's `PathToolMeta` (menu_ops.ts:126-131).
- **The route table** (PT6). routes.ts gives each toolpath a route of one of two kinds:
  - `control`: a control whose meta tag names the toolpath, with the steps that open its
    container (open the command sheet, open the Layers sheet's More, and so on)
  - `datapath`: the command's effect is reached through a bound path, with the path and the
    steps to its control. `brush.step_radius(dir=±1)` on `[` and `]` (paint_mode.ts:98-102) is
    the case: the Radius trigger edits the same value.
- `tests/paint/touch_routes.test.ts` gathers toolpaths from the library's screen keys
  (scripts/simple/app.ts:270-287), paint's `everyModeKeys`, `canvasKeys()`, each mode's keymap and
  tool keys, and every row of commands.ts. It skips actions that are not strings (the inert keys)
  and toolpaths in `REPLACED` (screen_keys.ts:18-31) (PT6). Each remaining toolpath needs a route.
- `phone_commands.spec.ts` walks routes.ts, takes each entry's steps, and finds its control.
- Also: search finds "Export PNG" from "png"; a refused row shows its reason and runs nothing; a
  pin survives a reload; New and Open ask first with unsaved changes.
- Done when: the route test passes with no exception list.

### Stage 9. Android's Back button (L4, design Q10)

Status: todo. L4 approved.

- Slider panels, popups and sheets join the stack when `cconst.backCloses` is on; paint turns it
  on in the touch shell.
- Tests: vitest for the stack; `history.back()` closes a slider panel, then its sheet.

### Stage 10. The marking menu (L5, design Q9)

Status: todo. Q9 approved: built last, dropped if the stage runs long.

- Five fixed slots on the tool tile (Draw, Select, Rectangle, Ellipse, Line), opened by a 250 ms
  hold or a 12 px move; a tap opens the picker. The snapshot is rebuilt while closed, from
  watches on `tools.mode`, `tools.shapeTool`, `tools.activeBrush` and the slots' refusals. On
  release the op asks `canRun` again.
- Tests: vitest: opening awaits nothing, a refusal changed while open leaves the slots alone, the
  commit check refuses with its reason. `marking_menu.spec.ts`: drag to Rectangle; back to the
  centre changes nothing; a `touchCancel` changes nothing; a tap opens the picker.
  `pnpm run test:tracked`.

### Stage 11. File names (L6, design Q11)

Status: todo. L6 approved.

- Tests: vitest with a stubbed download and a stubbed `showSaveFilePicker`, each given the name.

### Stage 12. The Android check and the record

Status: todo.

- The check below. Then: a phone section in paint/documentation/design.md, `editors/phone/` in
  paint/CLAUDE.md, section 9 entries, documentation/debugging.md entries, and stage 6 marked done
  in the integration plan.

## Order

- 1 first. 2 and 3 in either order; 4 needs both. 5, 6 and 7 follow 4 in that order.
- 8 after 7, so the route test passes with no exceptions.
- 9 after 5, since sheets join the stack; 10 after 6, since it uses the tool tile (PT13); 11 after 4. Each waits on the owner.
- 12 last.

## How the shell is checked on a real Android phone

As stage 5 did (2026-12-17-paint-app-stage-5.md:457-471):

- USB debugging on; `adb forward tcp:9222 localabstract:chrome_devtools_remote` lets an agent
  drive the phone's Chrome over CDP.
- `pnpm serv 5050`. The dev server listens on `::1` while `adb reverse` reaches 127.0.0.1, so
  relay 127.0.0.1:5050 to `[::1]:5050`, or use `chrome://inspect` port forwarding. Open
  `http://localhost:5050/paint/index.html`; a coarse pointer picks the touch shell.
- With a trace of pointer, focus and resize events, the owner checks: each screen against its
  mockup; a sheet scrolled from a finger on a button; the keyboard over the command search and the
  brush name; which save path Chrome takes and the file's name; Open through the file chooser;
  Back; the marking menu's opening time from `pointerdown` to its first frame; rotation.

## iOS

- Left out, as D7 of stage 5 left it: WebKit is not installed, the owner has not given the
  go-ahead, and iOS ignores `interactive-widget`. Sheets and panels place themselves from the
  visual viewport, which should hold there, untested.

## The UX model

- The desktop model and the `uxmodel_*` specs must not change.
- Every touch control carries a meta tag: tool buttons already do, command rows write the menu
  row's `PathToolMeta`, slider triggers carry the slider's `StdUXMeta`. Object rows in a menu
  template are unreadable to the model (uxadapter/menus.ts:51-53), which is why notes live in a
  side table and the rows stay strings.
- Describing the touch shell in the model is stage 7 of the integration plan.

## Risks

- A slider panel over a sheet: popups and areas use different z-index ranges; stage 5 checks it.
- A sheet after a rotation with the keyboard up; watched on the phone.
- Layouts saved by the stage 5 touch shell; stage 4 replaces them on load.
- The desktop changing by accident; each stage runs the desktop suite and the sizes view.

## Pressure test

A fresh-context agent tested the plan against the code on 2026-12-18. Each finding was checked
against the source before it was taken.

| #   | Finding                                                             | Verdict  | Where it landed                                                                                                                            |
| --- | ------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Headerless areas leave notices nowhere to show                      | changed  | Noteframe in `PhoneTopBar`; stage 4 test. Paint's refusals were never affected: its own reporter writes the status line                    |
| 2   | `NO_HEADER` and `commandRow` must be set before init                | accepted | L1 `setNoHeader`; L2 `flag` and `configure`; stage 4 and 5                                                                                 |
| 3   | L2's geometry and chrome do not fit the mockups                     | accepted | L2 `bottomInset`, head container, Escape hides                                                                                             |
| 4   | lint:check cannot pass with 5 prose findings                        | changed  | Gate restated in the ground rules; the 5 are not fixed                                                                                     |
| 5   | New phone specs also run in the chromium project                    | accepted | Ground rules: the slider spec's `test.use` pattern                                                                                         |
| 6   | The route test cannot pass with no exceptions as written            | accepted | Stage 8: two route kinds, opening steps, `REPLACED` and closures skipped                                                                   |
| 7   | Stage 4's unit test needs a whole paint screen                      | accepted | Stage 3 corrected; stage 4 round trips in the page                                                                                         |
| 8   | Stage 6's test reads gitignored generated/                          | accepted | Live `PaintAppState().api`                                                                                                                 |
| 9   | The keyboard stub is vitest only                                    | accepted | Stage 5: vitest on `scrollAboveKeyboard`, plus the phone                                                                                   |
| 10  | Copies between shells                                               | accepted | Shared helpers table; mode_controls.ts; More from commands.ts; one route per kind of control; L3 serves the uxadapter                      |
| 11  | "Shared, unchanged" was false; "Edit in Properties" needs a tab API | accepted | The edited-files table; `showTab` in the boundary and stage 7                                                                              |
| 12  | Hidden behaviour changes in L2; L7 in the submodule                 | changed  | Only hidden sheets are skipped, so no existing area changes; theme keys fall back; L7 may be a submodule commit                            |
| 13  | Stage order                                                         | accepted | Order section                                                                                                                              |
| 14  | FrameManager.ts and ScreenArea.ts are over 35 KB                    | accepted | Library rules; sheet_area.ts; design Q17                                                                                                   |
| 15  | Paint cannot import `makePopupArea`                                 | accepted | L2 through `screen.popupArea`; `PopupAreaArgs` exported as a type                                                                          |
| 16  | The bars would build headers with help pickers                      | accepted | Bar flags and fixed heights                                                                                                                |
| 17  | Notes cannot live in string rows                                    | accepted | `COMMAND_NOTES`; L3 takes the table                                                                                                        |
| 18  | Rename is a closure                                                 | accepted | Stated exception in the boundary                                                                                                           |
| 19  | L8's fallback was undesigned                                        | accepted | No fallback; stage 6's test depends on L8                                                                                                  |
| 20  | Smaller points                                                      | accepted | Disabled-with-reason controls; `registerUndoRedo`; boundary terms; L6 `suggestedName`; the `untitled.pxpaint` name; Q14 on `doScreen` only |

No finding was rejected.
