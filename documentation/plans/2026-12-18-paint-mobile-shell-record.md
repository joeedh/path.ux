# Paint's touch shell: the finished stages

The text and the status notes of the stages of [the plan](2026-12-18-paint-mobile-shell.md) that are
done. They are kept here so that the plan stays under the repo's 35 KB limit.

## Stage 1. Probe a scroll that starts on a button

Status: **done** (library b871d0be with submodule 42b35fb; the probe in the commit after it).

- Result: the probe found the fault, and a second one beside it. On a phone a scroll that
  started on a `Button` did not scroll, and a tap on a `button-x` did nothing at all. Both came
  from the button's modal: its default touch handlers cancelled `touchstart`, which stops the
  browser both scrolling and clicking, and the button's release left the action to that click
  under `isMobileUI()`. An `iconbutton-x` acts on its own release, so it tapped but did not scroll.
- Fix (L7, approved): a modal handler set may carry `letTouchScroll`, which leaves the browser
  its `touchstart` and `touchmove` (submodule). `Button` sets it, acts on a touch release in
  either shell, and drops the click the browser sends after. The tap fix is the design's rule "a
  press arms, a release acts", so it is listed under L7; the owner may want to look at it.
- `IconButton` still took a scroll that started on it. The owner asked for the fix on 2026-12-20
  (b9f8d21d); see documentation/debugging_touch.md.
- Follow-up (L7, a1023480), found on the owner's Android phone: a scroll that started on a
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

## Stage 2. Shared command data

Status: **done** (1ebda0b1).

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

## Stage 3. Library: headerless areas and sheet areas (L1, L2)

Status: **done** (L1 b1682418, L2 fa780b37). Q17 decided: no split now; the new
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

## Stage 4. The phone layout and its bars

Status: **done** (the commit after fa780b37).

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

## Stage 5. The Properties and Layers sheets

Status: **done** (f9972cb0; library commits da70ed12, 13686a88 and 4fab1509).

- As planned, with these differences:
  - The sheets are made at their first use, by the main bar, rather than with every new or loaded
    screen. A sheet is an independent area, so no saved screen holds one either way.
  - The layer bar's Duplicate, Up and Down are `tool()` icon buttons, which needed a library
    addition: `tool()`'s object form takes `icon` (da70ed12), since the layer tools have none.
  - Two library faults came up and are fixed in 13686a88: a tap on a menu row on a phone closed
    the menu without running the row, and a sheet lost its scroll when it showed again.
  - A third fault, fixed in 4fab1509: `clampPopup` measured a popup container that the menu inside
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

## Stage 6. The tool picker and the context row

Status: **done** (12dff470; library commits c368a170 (L8), 619d6723, b4afaa09,
and ed2ec8c with its gitlink 444eaeb4, then 5460c83b).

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
    decorator that `ListBox` does not have. `ListItemText` (619d6723) sizes the rows' text.
  - At 393 px the row's slider names are cut to "Ra…" and "Stre…": the trigger's value chip
    is at least 64 px and its gap 8 px, both fixed in the library. The additions before stage 7 settle it.
  - Three library faults met on the way, each fixed in its own commit: `IconCheck.click()`
    wrote nothing (b4afaa09), an undoable `path == value` write failed to parse (ed2ec8c), and
    ListBox could not theme its other rows' font (619d6723, an addition).
  - The stage 5 clamp fix (4fab1509) moved the asset gallery's popup off the screen, since it
    counted rows a clipping frame hides; 5460c83b stops the walk at a clipping element.
  - Found on the owner's phone: a closed sheet left its screen borders drawn, a grey bar across
    the screen at the sheet's top edge. ac0a532c hides an edge that only sheets own, open or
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
