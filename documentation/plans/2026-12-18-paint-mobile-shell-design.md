# Paint on a phone: the touch shell

Status: **approved by the owner on 2026-12-18.** Every question below went the way it recommends. Nothing here is built yet. The plan that carries it out
is [2026-12-18-paint-mobile-shell.md](2026-12-18-paint-mobile-shell.md).

This is stage 6 of [the integration plan](2026-12-04-paint-app-integration.md): a second shell
over the same document, tools and editors, chosen at start-up. The target is a phone held in
portrait (decision 1 of that plan). It starts from
[the smartphone report](../research/smartphone-productivity-ux.md) and keeps to the look of
[the touch slider design](2026-12-18-mobile-slider-popup-design.md).

## Where paint stands on a phone today

Read from the source on 2026-12-18.

- `chooseMobile()` (paint/core/shell.ts) picks the shell once at start: `?mobile=1|0` first, then
  `(pointer: coarse)`. paint/app.ts passes the result as both `mobile` and `fixedLayout`.
- The touch shell has no layout of its own. `PaintAppState.makeScreen` (paint/core/appstate.ts:299-308)
  builds the desktop layout from paint/core/layout.ts and adds the desktop menu bar under the fixed
  layout, as stage 5.2 left it.
- So a phone shows the desktop: a menu bar, a canvas at three quarters of a 393 px width, and a
  Properties column too narrow for its tabs and labels
  (paint/artifacts/slider-design/current-phone.png). Each area header carries its own help button,
  because `ScreenArea.makeHeader` adds one to every header when the mobile switch is on
  (scripts/screen/ScreenArea.ts:537-544).
- What stage 5 and the slider plan already give the shell:
  - the mobile switch `isMobileUI()`, and a file that keeps a desktop and a mobile layout
  - a fixed layout that nothing on screen can rearrange
  - a second finger that cancels a stroke and starts a pinch (paint/editors/canvas/canvas_editor.ts:389-402)
  - the help picker by touch, the keyboard over a field, tabs at 44 px
  - number sliders that draw as 44 px triggers and open a floating panel
    (scripts/widgets/numslider/)

## The shape of the shell

```text
+---------------------------------------+
| [=]  Poster  Edited              [?]  |  top bar, 48 px
+---------------------------------------+
|                                       |
|                 well                  |  the canvas editor, no header
|            +-------------+            |
|            |  document   |            |
|            +-------------+            |
| 91%   last refusal                    |  its status line, 24 px
+---------------------------------------+
| [Radius 12 px |||] [Strength 0.80] [#]|  context row, 56 px
+---------------------------------------+
| [/ Draw] [Properties] [Layers] [<-][->]|  main bar, 60 px
+---------------------------------------+
```

- **Top bar.** The command sheet button, the document's name and state, and the one help button.
- **Canvas.** The same `CanvasEditor` as on the desktop, with no header. Its status line stays.
- **Context row.** What the next press on the canvas will use, or, with shapes selected, what
  the selection can do. It is always there, so the canvas never changes size when a selection
  starts or ends.
- **Main bar.** The tool, the two editor sheets, then Undo and Redo at the right, under the thumb.
- **Sheets** rise from the bottom over the canvas. The Properties and Layers sheets hold the
  desktop's own Properties and Layers editors.

The chrome takes 188 px of a 727 px Pixel 5 screen, leaving the canvas 539 px.

### Look

- paint/documentation/design.md governs: pure greys, structure by value steps, a shadow only on
  what floats. The mockups reuse the slider mockups' stylesheet (copied as `slider.css`).
- Touch sizes: every control has a 44 px hit area. Text is 15 px, captions 13 px, bar labels
  11 px under 24 px icons.
- The context row sits on `field`, one step lighter than the bars on `chromeDark`, so it reads as
  the place that changes.
- A sheet sits on `chrome` with 8 px top corners and the menu shadow cast upward.
- A modal sheet (commands, the selection's full set) lays a light wash over the screen. An editor
  sheet does not: a person adjusting a brush watches the picture.

### Mockups

Static HTML in paint/artifacts/mobile-shell-design/ (git-ignored), each with a PNG shot at Pixel 5
(393 × 727, device pixel ratio 2.75). `gen_mockups.mjs` writes the HTML and `shoot.mjs` takes the
shots; both run from the repo root with node. A grey disc marks a finger.

| File                 | Shows                                                         |
| -------------------- | ------------------------------------------------------------- |
| 01-canvas            | The canvas in paint mode, with the brush's context row        |
| 02-tool-picker-paint | The tool picker over the main bar, paint mode and its brushes |
| 03-tool-picker-shape | The tool picker in shape mode, and shape mode's context row   |
| 04-commands          | The command sheet: search, groups, pinned commands, refusals  |
| 05-shape-actions     | Two shapes selected: the context row turns into an action bar |
| 06-shape-more        | More: the selection's full set, with the shapes kept in view  |
| 07-inspector         | The Properties sheet over the canvas, Tool tab                |
| 08-inspector-slider  | A slider panel opened from a trigger inside the sheet         |
| 09-layers            | The Layers sheet with shape rows and the active layer's bar   |
| 10-file              | File commands in the command sheet, and the notice after Save |
| 11-discard           | The question before Open when the picture has unsaved changes |
| 12-marking-menu      | The proposed marking menu on the tool handle, mid-gesture     |

## Each screen

### Canvas (01)

- `CanvasEditor` as on the desktop: pick, gestures, pinch, the status line. Only its header goes.
- A one-finger press paints or draws, as the active mode decides (paint/toolmodes/). Two fingers
  pinch (stage 5.4). There is no Space-held pan on a phone; the pinch pans.
- The status line shows the zoom and the last refusal. The pointer position stays empty, since a
  finger does not hover.

### Top bar

- **Commands** (the three-line icon) opens the command sheet.
- **Name and state.** The remembered file's name, or "Untitled", then "Not saved" or "Edited".
  "Edited" follows `doc.unsaved`.
- **Notices.** A `noteframe-x` in the bar shows the library's notices, such as "File saved"
  (scripts/simple/app_ops.ts:147). Notices live in area headers today (ui_noteframe.ts:321-344),
  and the phone's areas have none.
- **Help** is the library's help picker (`container.helppicker()`, scripts/core/ui.ts:990). It is
  the only one on screen; the areas build no headers to carry their own.

### Main bar

- **Tool tile.** The active tool's icon and name over its mode ("Draw / Paint", "Select / Shape").
  A tap opens the tool picker. A press held and dragged opens the marking menu, if Q9 keeps it.
- **Properties** and **Layers** open their sheets. The tile of an open sheet is drawn selected,
  and a second tap closes it.
- **Undo** and **Redo** run `app.undo()` and `app.redo()` (paint/core/toolpaths.ts), the toolpaths
  the desktop header's buttons run. They disable from `canRun`. With L8 (Q20), a press on a
  disabled one shows its reason above the finger, as a disabled slider trigger does.

### Tool picker (02, 03)

- A popover above the main bar, closed by a press outside or by choosing.
- A Paint | Shape switch binds `tools.mode`, and the shape tiles bind `tools.shapeTool`, the
  datapaths the desktop header binds (paint/editors/canvas/canvas_editor.ts:202,
  paint/toolmodes/shape_mode.ts:267-269). Both shells set them the same way.
- Paint mode lists the brushes from `tools.brushes`, the same list the Properties editor shows.
  Choosing one sets the active brush and closes the picker. Making and deleting brushes stays in
  Properties, where the desktop has it.
- Shape mode shows the four shape tools as tiles (`TOOL_SELECT` to `TOOL_LINE`).
- A caption says what a press on the canvas will do with the chosen tool.

### Context row (01, 03, 05)

- **Paint mode:** the active brush's Radius and Strength as slider triggers, and its colour as a
  swatch. They bind `tools.brushes[<id>].radius` and so on, the paths the Properties editor binds,
  and they take their undo from "Undo brush changes". They are built by the helper
  `buildBrushFields` is split into (paint/toolmodes/paint_mode.ts:191-203), not copied.
- **Shape mode, nothing selected:** the new-shape fill and stroke swatches and the stroke width,
  with the Fill and Stroke check boxes, built by the same helper as the Properties "New Shape"
  panel (paint/toolmodes/shape_mode.ts:276-287).
- **Shape mode, shapes selected (05):** the action bar.
  - The target, named on the left: "2 shapes" over the layer's name. It stays in view while any
    sheet about it is open.
  - Duplicate, Raise, Lower, Delete, and More. A command that cannot run is drawn dim; with L8
    a press shows its reason.
  - More (06) opens the selection's full set as a modal sheet that stops below the selected
    shapes: Cut, Copy, Paste, Duplicate, Delete, Raise, Lower, Select All, Select None, the four
    nudges, and "Edit in Properties", which opens the Properties sheet on the active shape. Its
    rows come from the main menu's Edit and Select groups, not from a second list.
  - The nudges replace the arrow keys (`SHAPE_LEFT` and the rest), which have no other route.
- Each mode builds its own row, beside the header controls it already builds for the desktop
  (`ToolMode.buildHeader`, paint/toolmodes/toolmode.ts:102-103).

### Properties sheet (07, 08)

- The desktop's `PropertiesEditor` in a sheet: the Tool tab built by the active mode, and the
  Document tab. No control is rewritten for the phone.
- It opens at about half the screen, from the main bar's top edge up, leaving the document in
  view. The chevron in its head takes it to full height and back. The X closes it.
- Its number sliders are touch triggers, and each opens its panel over the sheet (08). This
  depends on the sheet not being a library popup: a slider inside a `screen-popup-x` draws its
  panel's controls in place instead (scripts/core/base/ui_base_props.ts:61-80).
- "Edit in Properties" from a selection opens it with the Tool tab showing the shape's panel.
- The colour button and the falloff curve draw as they do on the desktop. Their phone layouts are
  out of scope (Q13).

### Layers sheet (09)

- The desktop's `LayersEditor` and its `LayerList`, with new `_mobile` row sizes in the `paintlayers` theme record (today it holds only the desktop's 28 px and 22 px rows): 48 px layer rows
  and 44 px shape rows, with 44 px toggles.
- A tap on a shape row selects that shape alone. A check box at the row's end adds it to the
  selection or takes it out, which is what Shift+click does on the desktop (Q8).
- Renaming: the More menu of the layer bar has Rename, since a double tap is not a route anyone
  finds. It opens the same in-row field the desktop's double-click opens.
- The active layer's opacity trigger stays under the list, as on the desktop.
- **The layer bar** pins the active layer's commands to the sheet's foot: the layer's name and
  kind, then Add, Duplicate, Up, Down, More. Add asks Raster or Vector. More holds Delete,
  Clear and Rename. They are the seven commands under the desktop list, from one shared list.

### Command sheet (04, 10)

- A modal sheet from the top bar, 60 px below the top so the bar's buttons stay reachable.
- **Search** filters by label and description. The field does not take focus on opening, so the
  keyboard rises only when asked.
- **Group chips** (File, Edit, Select, Layer, View) jump to the desktop menu's groups. The groups
  and their rows come from the same template the desktop menu bar is built from.
- **Rows.** Icon, label, and under it either a note (from a table keyed by toolpath, since a
  template row is a string) or, for a command that cannot run, its
  refusal: "Select a shape first.", "Nothing to redo." A refused row is drawn dim but still
  presses, and a press shows the reason again rather than nothing.
- **Pinned** (Q6). The star on a row pins it to the top of the sheet. Pins live in the user's
  settings, not in files.
- Desktop hotkeys are not shown (Q5). They teach nothing on a phone without a keyboard.
- A press outside closes the sheet and goes no further, as the slider panel does.

### File commands (10, 11)

- New, Open, Save, Save As and Export PNG are the File group's rows. They run `paint.new()`,
  `paint.open()`, `app.save()`, `app.save_as()` and `paint.export_png()`, the desktop's toolpaths.
- New and Open ask first when the picture has unsaved changes (11). That is paint's existing
  question (paint/editors/discard_question.ts), at touch sizes.
- On a phone's browser, saving goes through the library's download fallback when
  `showSaveFilePicker` is missing (scripts/platforms/web/web_api.ts:177-211). Each Save downloads a
  copy, since there is no handle to write back to. The row's note says so.
- The fallback names every download "untitled" plus the extension (web_api.ts:198). Q11 asks to
  name it after the document.
- Open uses the hidden file input fallback (web_api.ts:97-142), which Android shows as its file
  chooser.

### Marking menu (12), proposed

- On the tool tile. A tap opens the tool picker, so the menu is never the only route.
- A press held for 250 ms, or moved 12 px, opens an upward fan of five fixed slots: Draw (the
  active brush in paint mode), Select, Rectangle, Ellipse, Line. A slot never moves, and one that
  cannot run stays in place drawn dim.
- Moving toward a slot highlights it, and a description shows at the top of the screen, away from
  the finger. Lifting over a slot runs it. Sliding back to the centre and lifting cancels.
- **Prepared.** Labels, icons, enabled states and geometry are worked out while the menu is closed,
  whenever the mode, the tool, the brush or a refusal changes. Opening only shows prepared DOM and
  does no asynchronous work.
- **Frozen.** While open, nothing in it changes but the highlight. On release the chosen command
  is asked `canRun` again; if it now refuses, nothing runs and the reason shows.
- The drag is a modal ToolOp with `NO_UNDO`, so a cancel or a lost pointer leaves nothing changed.

## Rules the shell keeps

- **One command, one toolpath.** Every button, row and slot runs a toolpath from
  paint/core/toolpaths.ts, or a datapath the desktop also binds. Opening something (a sheet, a
  picker, a menu, the rename field) is UI and may be a closure, as opening a desktop menu is
  (Q21); whatever it then writes goes through a toolpath or an undoable datapath.
- **Every command has a route without a key.** A test walks every keymap paint builds and every
  menu row, and finds each toolpath on a touch route (the plan's stage 8).
- **A press arms, a release acts.** Buttons, rows and tiles show pressed on the press and act on
  the release over them. A scroll or a system cancel puts them back with nothing done.
- **Losing the pointer commits nothing.** Gestures on the canvas already restore on a cancel
  (stage 5). The marking menu's op does the same. Nothing in the shell starts work on a press
  that a later recognition could take back, so the report's speculative transactions are not
  needed here.
- **Editors keep their state.** A sheet hides rather than closes, so the editor in it keeps its
  scroll, its open panels and its tab.
- **One floating thing at a time,** except a slider panel over the sheet it was opened from.

## Owner decisions

The owner accepted every recommendation on 2026-12-18, including the four marked behaviour (Q10, Q11, Q19, Q20). **Behaviour** marks a change another path.ux app would see.

1. **Q1. Sheets overlay the canvas** instead of splitting the screen with it. Splitting would
   resize the canvas each time a sheet opens, and the document would jump. Recommendation:
   overlay, as floating areas the layout does not save.
2. **Q2. Undo and Redo at the bottom right**, in the main bar. The slider mockups' placeholder had
   them at the top left. Recommendation: bottom right, under the thumb.
3. **Q3. Painting with a sheet open.** Recommendation: the Properties and Layers sheets stay open
   while the canvas above them is used, since adjusting a brush and trying it is one loop. The
   modal sheets (commands, More) close on a press outside, and that press goes no further.
4. **Q4. Sheet height.** Recommendation: two heights, half and full, switched by the chevron. No
   drag to resize in this stage, which would need a modal op and a policy for a drag that starts
   on a control.
5. **Q5. Hotkeys in the command sheet.** Recommendation: leave them out on a phone.
6. **Q6. Pinning.** Recommendation: yes, kept in `settings` (paint/core/settings.ts), at most eight.
7. **Q7. Where the command sheet lives.** Recommendation: in path.ux, reading the same
   `MenuTemplate` as `createMenu` through one shared row reader. A copy in paint would be the
   drift the integration plan warns of, inside the library's own menu code.
8. **Q8. Several shapes from the list.** Recommendation: a check box at the end of each shape row
   toggles it; a tap on the row selects it alone. The desktop keeps Shift+click and gains nothing.
9. **Q9. The marking menu.** Recommendation: build it last, on the tool tile, with the five fixed
   slots, as a library widget and op. Drop it if the stage runs long: the tool picker covers
   every slot.
10. **Q10. Android's Back button** (**behaviour**, opt-in). Recommendation: a library back stack,
    off unless an app turns it on, that closes the topmost slider panel, popup or sheet. Paint
    turns it on in the touch shell. Slider Q3 left this to stage 6.
11. **Q11. File names on the web** (**behaviour**). The download fallback ignores `defaultPath`
    and names every file "untitled", and `showSaveFilePicker` gets no `suggestedName`
    (web_api.ts:181). Recommendation: paint passes the remembered file's name as `defaultPath`,
    and both paths use it, else "untitled". Other apps' downloads change name, and desktop
    Chrome's save dialog starts suggesting a name, paint's included.
12. **Q12. Export through Android's share sheet.** Recommendation: not now. Export downloads a
    PNG like Save does.
13. **Q13. The colour picker and the falloff curve** keep their desktop layouts inside the sheet.
    Recommendation: accept for this stage; each gets its own phone design later, as slider Q11
    said for the picker.
14. **Q14. Layouts saved by the stage 5 touch shell** hold the desktop arrangement in the mobile
    slot. Recommendation: on load, a mobile slot without the phone bars is replaced by the phone
    layout, keeping the canvas's pan and zoom. This happens only on a load that reads the
    screen (`doScreen`); a load that skips it changes nothing.
15. **Q15. Landscape.** Recommendation: the same layout, not tested in this stage. Decision 1 put
    portrait first.
16. **Q16. The status line.** Recommendation: keep it on the phone for the zoom and the refusal.
    A toast for refusals would be a second place to look.
17. **Q17. Split FrameManager.ts and ScreenArea.ts first?** They are 75.7 KB and 49.9 KB, over
    the 35 KB rule. Recommendation: not in this stage. Sheet code goes in a new
    scripts/screen/sheet_area.ts and the two files take only small hooks. Splitting them is its
    own plan, since everything in the screen code imports them.
18. **Q18. Hit testing past a hidden sheet.** `findScreenArea` also serves the area drag and
    split ops (FrameManager_ops.ts:424, 549) and touch routing (simple_events.ts:592).
    Recommendation: skip only hidden sheet areas, so no existing area behaves differently and
    L2 stays an addition.
19. **Q19. A fix to button scrolling in the submodule** (**behaviour**, only if stage 1 finds the
    fault). The likely cause is the modal's window touch handlers in
    scripts/path-controller/util/simple_events.ts. Recommendation: fix it there, on a submodule
    branch named like the parent's, and bump the gitlink after; ask before moving the
    submodule's default branch.
20. **Q20. A press on a disabled button** (**behaviour**, touch). Today the click is dropped
    (`dropClicksWhileDisabled`, scripts/widgets/ui_button.ts:11, 33). Recommendation: make L8,
    so a touch release on a disabled button shows its reason, as slider triggers do. If refused,
    there is no paint-side fallback: a raw listener would bypass the library's input routes, and
    the reason stays reachable through the help picker and the command sheet.
21. **Q21. Opening UI is not a command.** Rename starts through `LayerList.startRename`, which
    opens a field; sheets and pickers open the same way. Recommendation: state it as the rule's
    exception, as the desktop already does for its menus and double-click, instead of making a
    `NO_UNDO` op for each.
