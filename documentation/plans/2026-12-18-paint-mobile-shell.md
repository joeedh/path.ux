# Plan: paint's touch shell (stage 6)

Status: **in progress; the owner accepted every design recommendation on 2026-12-18.** Stages 1 to 6 are done, and the owner checked them on their Android phone on 2026-12-19. Each stage has its own status line, written as the work goes.

- Design and mockups: [2026-12-18-paint-mobile-shell-design.md](2026-12-18-paint-mobile-shell-design.md).
  The stages assume each of its questions goes the way it recommends. A question answered
  otherwise changes or removes the stage that names it.
- Parent: stage 6 of [the integration plan](2026-12-04-paint-app-integration.md).
- Builds on [stage 5](2026-12-17-paint-app-stage-5.md) and
  [the touch slider plan](2026-12-18-mobile-slider-popup.md).
- The pressure test's findings (PT1 to PT20) are folded in and listed in
  [their own file](2026-12-18-paint-mobile-shell-pressure-test.md).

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
- **Design against the UX model** (owner, 2026-12-19; from stage 7 on). Before writing a stage's
  controls, read the model and the app's rules: scripts/uxmodel/, scripts/uxadapter/,
  paint/uxmodel/, tests/uxmodel/, playwright/paint/uxmodel_rules.ts and uxmodel_rules_custom.ts,
  and documentation/uxadapter.md. Stages 1 to 6 did not, as
  [the analysis](2026-12-19-paint-stage-6-ux-model-use.md) records.
- **Run the rule checker at every commit.** It is the `uxmodel_*` specs in playwright/paint/, run
  on the `chromium` project after `pnpm run build`. They are part of the gate.
  - A view that a stage changes on purpose is regenerated with `UPDATE_VIEWS=1` in the same
    commit, and its diff is read first.
  - Each stage's status says what the checker reported, what changed because of it, and what the
    model could not express.
- A builder whose context is compacted carries the two rules above into its summary.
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

### Stages 1 to 6

Status: **done.** Their text, results and differences from the plan are in
[the record of the finished stages](2026-12-18-paint-mobile-shell-record.md):

- Stage 1: the probe of a scroll that starts on a button, with L7
- Stage 2: shared command data
- Stage 3: headerless areas and sheet areas (L1, L2)
- Stage 4: the phone layout and its bars
- Stage 5: the Properties and Layers sheets
- Stage 6: the tool picker and the context row, with L8

### Before stage 7: two additions from the phone check

Status: **done** (library c2851eb3 and 716b5727; their use in paint is the commit after them). The
owner chose both on 2026-12-19. Each is a library commit of its own, listed in
section 9 of the implementation plan, and neither changes how another app looks by default.

- **A compact slider trigger.** A standalone slider can ask for a compact look with a narrower
  value box, and the context row's sliders use it, so "Radius" and "Strength" read in full at
  393 px.
- **Row decoration in `ListBox`.** An app can decorate a row, and the tool picker's brush rows
  show the mockup's colour dot and size.
- Tests: the two names are not clipped at 393 px; a brush row shows its colour and size and
  follows a change to either.
- The trigger: `trigger-look="compact"` on the widget `prop()` returned. Radius, Strength and the
  stroke width ask for it through `narrowInRow` (toolmode.ts). The mockup's ruler mark is left out
  of the compact look: with it, "Radius" and a five-digit value do not fit in half the row.
- The rows: `ListBox.decorateItems`. A blur brush lays no colour, so its dot is a soft grey, as in
  the mockup.
- UX model: the rules that bear on these are `house.min-target` and `paint.distinct-names`. Both
  triggers stay 44 px high and keep their names, so neither rule changed the design. The checker
  reported nothing new, since it reads the desktop app and both changes show only on a phone. It
  has no fact for text that is cut short, which is the fault the compact trigger fixes; the
  browser spec measures that instead.

### Stage 7. The selection's action bar and its full set

Status: **done** (77061a50).

- With shapes selected, the context row shows the target and Duplicate, Raise, Lower, Delete,
  More, as tool buttons.
- More is a popup (it holds no sliders) built from commands.ts's Edit and Select groups plus the
  four nudges (`SHAPE_LEFT` and the rest) and Edit in Properties, which calls
  `PropertiesEditor.showTab("Tool")` and opens the sheet (PT10, PT11). Its top stays below the
  selection's lowest point when the canvas has room.
- Tests: `phone_actions.spec.ts`: a touch box selection shows the bar; each command runs, undoes
  and redoes; a nudge moves 1 px; a press outside More closes it and paints nothing.
  `pnpm run test:tracked`.
- Order: L3 landed first (0b932167 and 5d49f0c1), since More shows the same rows as stage 8's
  command sheet. Writing More's rows apart would have meant writing them twice.
- Code: `ShapeActions` (editors/phone/shape_actions.ts) is the bar and its More popup, and
  `openBottomPopup` (bottom_popup.ts) is the popup's frame, which stage 8 uses too.
  `selectionRows` and `COMMAND_LOOKS` (core/commands.ts) give More its rows and icons.
- A command in More closes the list, since Cut, Delete and Select None end the selection the list
  is about. A nudge leaves it open, to be pressed again.
- More shows no pin stars yet, where the mockup does; they arrive with the pins in stage 8.
- More never gets less than 320 px. Under shapes lower than that it covers their foot.
- `phone_sheets.spec.ts`, "a closed sheet keeps its tab and its scroll", failed 9 runs of 10 on
  716b5727 as well: it scrolled before the tab's fields had settled. It waits for them now.
- UX model, read: `paint.distinct-names`, `paint.tooltip-names-hotkey`,
  `house.controls-follow-commands`, `house.min-target` and `paint.refusal-text`.
  - `paint.distinct-names` shaped the design twice. The tools behind Raise and Lower, and behind
    the four nudges, share one description each, so every button got its own. "All" and "None"
    read as nothing without their group's title, so More says "Select All" and "Select None".
  - `house.controls-follow-commands` and `house.min-target` ask for what the tiles already did:
    dim tiles that follow `canRun`, and targets of 44 px or more.
  - Not seen by the model: More and Edit in Properties run plain callbacks and carry no tool tag.
    Every other control here carries its toolpath.
  - No rule says that a popup should leave what it acts on in view. The spec measures it.
  - The checker reads the desktop app, so it cannot check any of this.

### Stage 8. The command sheet, and every command reachable

Status: **done** (library 0b932167, 5d49f0c1 and 4adda874; paint in the commit after them,
cfe3237f).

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
- Done when: the route test passes with no exception list. It does: 39 commands, each with a route
  that the browser spec walks.
- Code: `openCommands` and `makeCommandList` (editors/phone/command_list.ts), used by the Commands
  button and by More, which has its stars now. The pins are `UserSettings.pinnedCommands`. A ninth
  star shows a notice and pins nothing.
- The question before New and Open has a touch form (touch_question.ts, mockup 11). It says the
  picture "may have changes that are not saved", as the desktop's does, since the flag can be set
  with nothing unsaved. The desktop's question is unchanged.
- Open's note says that it asks first while there are unsaved changes, where the mockup always says
  "Choose a .pxpaint file."
- The route of a mode, a shape tool and the brush's radius is the bound value, as the table's
  `datapath` kind. The desktop's commands for them run from keys alone.
- UX model, read: `house.every-command-is-visible`, its waivers, the `toTouch` transform, where
  hotkeys stop counting as routes, and `paint.refusal-text`.
  - The rule and its waivers gave the route table its contents. The commands waived on the desktop
    as keys alone (the nudges, `brush.step_radius`, `toolmode.set` and `set_shape_tool`) are the
    ones that needed a route of their own here. The rest are rows of the sheet.
  - `paint.refusal-text` asks for a final period. The library's "Nothing to undo" has none, so the
    sheet adds one where it shows a reason.
  - Rows write the same `StdUXMeta` as a menu's rows, and the walk finds them by it.
  - Not seen by the model: the stars, the chips, the search and the Commands button, which run
    plain callbacks. The pins have no datapath, since no command reads them.
  - The checker reads the desktop app, so the routes are checked by these two tests and not by it.

### Stage 9. Android's Back button (L4, design Q10)

Status: **done** (library 51d72a04; paint in the commit after it, 32c7ecf1).

- Slider panels, popups and sheets join the stack when `cconst.backCloses` is on; paint turns it
  on in the touch shell.
- Tests: vitest for the stack; `history.back()` closes a slider panel, then its sheet.
- Each open thing is one history entry, where a single entry for all of them would be less code.
  Chrome skips an entry added without a press, and a single entry would have to be added again
  after each Back.
- Back answers the question before New and Open with Cancel, as Escape does.
- Not covered: Back while the help picker is on leaves the page, since its overlay is no popup.
  After a reload with something open, the first Back does nothing.
- UX model, read: the `TOUCH` profile and the machine checks for states with no way back. They
  shaped nothing here. A machine's way out is Escape or `cancel`, the profile has no Back event,
  and the model has no fact for the order in which open things close. The order is held by
  backStack.test.ts and phone_back.spec.ts.

### Stage 10. The marking menu (L5, design Q9)

Status: **done** (library bd147cd9; paint in the commit after it, 0ab4506e).

- Five fixed slots on the tool tile (Draw, Select, Rectangle, Ellipse, Line), opened by a 250 ms
  hold or a 12 px move; a tap opens the picker. The snapshot is rebuilt while closed, from
  watches on `tools.mode`, `tools.shapeTool`, `tools.activeBrush` and the slots' refusals. On
  release the op asks `canRun` again.
- Tests: vitest: opening awaits nothing, a refusal changed while open leaves the slots alone, the
  commit check refuses with its reason. `marking_menu.spec.ts`: drag to Rectangle; back to the
  centre changes nothing; a `touchCancel` changes nothing; a tap opens the picker.
  `pnpm run test:tracked`.
- The bar asks for the snapshot at each update, where the list above has watches. It is five
  strings compared, and it sees a refusal change that no datapath reports.
- The finger's direction from the tile marks a slot, so a short flick toward one is enough. The
  release need not be on the slot itself.
- Slots are 80 px wide, where the mockup has 84, and narrower on a phone under 360 px wide. At 84
  Select and Rectangle overlap by 2 px.
- The modal op runs from the press. The tile's button no longer sees a finger or a mouse press,
  and still takes a key or a screen reader's click.
- UX model, read: the machine module and its checks, the `TOUCH` profile, `QuietRefusal`,
  `RestoringRows` and `touch.quiet-press`. This is the stage where the model helped most.
  - Once the op was written, its press was written down as a machine of ten rows, with `hold` and `cancel` from the
    `TOUCH` profile. `machineIssues` finds no fault in it, so each held state has a way out that
    restores.
  - markingMenu.test.ts drives the op through every row of that table, so the table and the code
    cannot part unnoticed. It found no fault in the op.
  - The checker reported one thing, in the gate after the commit: `ui.marking_menu` is a registered
    tool that no route names and no sort explains. It is sorted as a gesture now, in
    paint/uxmodel/declarations.ts. Sorting it led to a fault: each press on the tool tile marked the
    picture as changed, so New and Open asked about a picture nobody had touched. The op is in
    `NOT_EDITS` now, and marking_menu.spec.ts checks the flag. The commits from bd147cd9 to d59b6e33 fail that one spec.
  - `QuietRefusal` asks a refusing command to say why, so a dim slot shows its reason in the card.
  - `touch.quiet-press` asks that a press alone change nothing. The menu commits on the release.
  - Not expressed: that the menu is frozen while open, and the geometry. Tests hold both. The
    machine is in the test and not in paint's declarations, since the adapter reads the desktop.

### Stage 11. File names (L6, design Q11)

Status: **done** (library 377344c7; paint in the commit after it, 52d46d48).

- Tests: vitest with a stubbed download and a stubbed `showSaveFilePicker`, each given the name.
  phone_files.spec.ts saves from the command sheet with no picker, as Android has none.
- NW.js and Electron already read `defaultPath`, so their save dialogs now start with the name
  too. L6 names only the web.
- Export PNG still offers "untitled.png". L6 covers the document's file and not the export.
- UX model: nothing to read for it and nothing shaped. A file's name is outside the model, which
  holds a save as an effect `outside` the document.

### Stage 12. The Android check and the record

Status: **documentation done; waiting for the owner's check on a phone.** This stage, and stage 6 of
the integration plan, are marked done once the owner has checked.

- Written: the phone section of paint/documentation/design.md, section 9's entries, and the debugging
  entries. debugging.md was past 35 KB, so its touch entries moved to
  [debugging_touch.md](../debugging_touch.md), where the new ones are.
- Left for the owner: the `editors/phone/` line in paint/CLAUDE.md, since a builder does not change
  the instructions it works under. The line would say that the folder holds the touch shell, and that
  a command which gains a key or a menu row gains a route in `routes.ts`.
- The owner's list is [2026-12-19-paint-mobile-shell-phone-check.md](2026-12-19-paint-mobile-shell-phone-check.md).
- UX model: read to write the design section, which says in prose what `paint.target-size`,
  `touch.quiet-press`, `paint.refusal-text` and `house.every-command-is-visible` say as rules.
  Nothing was changed because of it.

- The check below. Then: a phone section in paint/documentation/design.md, `editors/phone/` in
  paint/CLAUDE.md, section 9 entries, documentation/debugging.md entries, and stage 6 marked done
  in the integration plan.

## Order

- 1 first. 2 and 3 in either order; 4 needs both. 5, 6 and 7 follow 4 in that order.
- 8 after 7, so the route test passes with no exceptions. Its library half, L3, came before 7.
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

- The desktop model does not change by accident. State that the touch shell adds to a shared
  struct, as stage 5's `phone.sheet` did, reaches the model's views; the stage that adds it
  regenerates them in the same commit.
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

The findings PT1 to PT20, with each verdict, are in
[2026-12-18-paint-mobile-shell-pressure-test.md](2026-12-18-paint-mobile-shell-pressure-test.md).
