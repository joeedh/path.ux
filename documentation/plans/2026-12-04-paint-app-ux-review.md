# Paint app: UX review of the desktop app

Status: **record, made once.** Date: 2026-12-04. Part of stage 3 of [the integration plan](2026-12-04-paint-app-integration.md).

- An agent with fresh context used the running app as a first-time user would and wrote down what is inconsistent or awkward in it. It did not review code, and it had not read anything about the UX model.
- The build reviewed is branch `paint-app` at `f683ec0d`, served to Chromium and driven with Playwright at 1440 × 900, and at 1024 × 700 for layout.
- **Nothing in this record is fixed before stage 4 writes its rules.** Stage 4 compares its rules against this record, so the builder has not been sent it.
- The scripts (`s01` to `s26`) and the screenshots named below are in `paint/artifacts/uxreview/` in the builder's worktree, which git ignores. They move to the main checkout when the branch lands.
- "Repro" counts the separate runs in which the behaviour was seen.
- Most scripts start from the same document: a Background raster layer, then a vector "Layer 2" holding Rectangle 3, Ellipse 4 and Line 5.
- There are 46 findings: 1 that blocks work, 15 that mislead, 17 of friction and 13 cosmetic.

## 1. Routes to each command

**U1. The header's undo and redo buttons never look disabled**

- Where: canvas header, both modes.
- Steps: open the app. Compare Edit menu > Undo with the undo button in the canvas header. Click the button.
- What happened: the menu rows Undo and Redo are greyed and carry the tooltip "Nothing to undo". The header buttons stay at full strength and report as enabled. A click only writes "Nothing to undo" to the status line.
- Expected: the button and the menu row agree at the same moment, since they run the same command.
- Severity: misleads. Repro: 2 (s14, plus every screenshot). `14_undo_button_empty.png`.

**U2. The Delete, Up and Down buttons for layers look enabled when their commands cannot run**

- Where: Layers editor.
- Steps: with one layer, open the Layer menu, then look at the Delete, Up and Down buttons. Click Delete and Up.
- What happened: the menu greys out Delete Layer and both Move Layer rows. The buttons look and report as enabled. A click writes "The last layer cannot be deleted." or "The active layer is already at the top." to the status line, at the bottom of the other editor.
- Expected: the same disabled state as the menu. The refusal also appears far from the button that caused it.
- Severity: misleads. Repro: 2 (s11, s24). `11_delete_last_layer.png`.

**U3. Move Up and Move Down cannot be told apart in the Layer menu or by tooltip**

- Where: Layer menu; Layers buttons.
- Steps: open the Layer menu. Hover the Up and Down buttons.
- What happened: the menu has two rows that both read "Move Layer". The Up and Down buttons share the tooltip "Move the active layer up or down".
- Expected: distinct labels such as "Move Layer Up" and "Move Layer Down", as the design lists them.
- Severity: misleads. Repro: 3. `03_menu_paint_Layer.png`, `24_layer_menu.png`.

**U4. The View menu labels and hotkeys are unclear**

- Where: View menu.
- Steps: open the View menu.
- What happened: two rows read "Zoom". They are told apart only by the hotkey column, "=" and "-". Actual Size shows its hotkey as "Key1".
- Expected: "Zoom In", "Zoom Out" and the key "1", as in the design document.
- Severity: misleads. Repro: 2. `03_menu_shape_View.png`.

**U5. Hotkey text is formatted two ways**

- Where: Edit and File menus, header tooltips.
- What happened: "Ctrl+Z" and "Ctrl+S" have no spaces, while "Ctrl + Shift+Z", "Ctrl + Shift+S" and "Ctrl + Shift+N" have spaces around only the first plus.
- Severity: cosmetic. Repro: every menu screenshot. `03_menu_shape_Edit.png`.

**U6. Raise and Lower for shapes have only one route**

- Where: Properties > Tool, shape mode.
- What happened: shape order is changed only by the Raise and Lower buttons at the bottom of the active shape's panel. The panel has to be scrolled to reach them. There is no Edit menu row and no hotkey.
- Expected: every other shape command has a menu row. A user who looks for "Bring forward" in the menus finds nothing.
- Severity: friction. Repro: 2. `20_shape_style_section.png`.

**U7. The mode and tool buttons' tooltips show a data path and no hotkey**

- Where: canvas header.
- What happened: hovering the Paint button shows "Paint" with "path: tools.mode[PAINT]" below it. The Select, Rectangle, Ellipse and Line buttons are the same. None of them mentions B, V, S, R, E or L. The undo button's tooltip does name its hotkey.
- Severity: friction. Repro: 1 (s04 title dump).

**U8. "Close" on an editor's tab removes the label but not the editor**

- Where: the tab of any area (Canvas, Properties, Layers).
- Steps: right-click the "Canvas" tab, then choose Close, the only row.
- What happened: the tab's label disappears and a "+" takes its place. The canvas stays and keeps working: strokes, undo and hotkeys all still run. The console logs "Error: Unknown tab paint_canvas_editor_x2" on each later update. After any tab is right-clicked, the tabs gain "×" marks and a "+" that were not there before.
- Expected: either the editor closes, or Close is not offered for the only editor of its kind.
- Severity: misleads. Repro: 2 (s15, s16). `15_canvas_closed.png`, `16_layers_closed.png`, `14_hover_ellipse.png`.

## 2. Where a hotkey works

Typing in fields was tried: the brush name, the layer rename field (with Delete, Backspace, r, e, s) and the X1 number field. None of these keys triggered a command.

**U9. Over Properties or the menu bar, only the file and undo keys work**

- Steps: in shape mode with a shape selected, put the pointer over Properties, or over the menu bar, and press B, ], V, R, S, Ctrl+A, Alt+A, =, -, Home, 1, Ctrl+D and Delete.
- What happened: none of these keys does anything. Ctrl+Z, Ctrl+Shift+Z, Ctrl+Shift+N, Ctrl+S and Ctrl+O work.
- Expected: tool and mode keys keep working while the pointer rests on the panel next to the canvas. That is where it is after any value change.
- Severity: friction. Repro: 2 (s07 properties and menubar).

**U10. Over Properties or the menu bar, Ctrl+A and Ctrl+D reach the browser**

- Steps: as U9, then check whether the key event was default-prevented.
- What happened: Ctrl+A, Ctrl+D, Delete and the others are not prevented. Ctrl+A selected page text ("Falloff"). Ctrl+D would open the browser's bookmark dialog. Over the canvas and Layers, the same keys are prevented.
- Severity: misleads. Repro: 2 (s07, s08).

**U11. Over Layers, half the canvas keys work**

- Steps: in shape mode, pointer over the Layers editor, press the keys from U9.
- What happened: R, S, E, L, Ctrl+A, Alt+A, Delete and Ctrl+D work. B, V, =, -, Home and 1 do nothing.
- Expected: one rule a user can learn. Today a user who has just pressed R to pick a tool, with the pointer in the same place, finds that V does nothing.
- Severity: friction. Repro: 1 (s07 layers).

## 3. Commands that cannot run

Also tried: holding a refused Ctrl+D (25 repeats) produced no console flood and one status message. Pressing Delete with nothing selected states "No shapes are selected.". Shape tools on hidden, locked and raster layers, and the brush on a vector layer, each give their own reason. Disabled menu rows give their reason only as a hover tooltip.

**U12. A refusal stays in the status line after it stops being true**

- Where: canvas status line.
- Steps: (a) Press Ctrl+X with nothing selected, then select a shape and cut and paste it. (b) Brush on a vector layer, then click a raster layer in Layers. (c) Press Ctrl+Z with nothing to undo, then paint a stroke.
- What happened: "No shapes are selected." stays while a shape is selected and has just been pasted. "The active layer holds shapes. Brushes paint on raster layers." stays after a raster layer is made active. "Nothing to undo" stays after strokes have been made. Each message stays until another refusal replaces it.
- Expected: the line describes the current state, or the message is visibly tied to the moment it happened.
- Severity: misleads. Repro: 6+. `06_after_cut_paste.png`, `11_opacity_switch_layer.png`, `13_after_blur_stroke.png`.

**U13. Shape mode on a raster layer gives no sign until a press is refused**

- Steps: with only the Background layer, press V, then R.
- What happened: all four shape tools look available. Properties says "Select a shape to edit it here.", which is impossible on this layer. Only a press on the canvas reveals "The active layer is a raster layer. Shapes live on vector layers."
- Severity: friction. Repro: 2. `04_shape_mode_raster.png`.

**U14. The status line's message jumps and is punctuated two ways**

- What happened: a refusal is printed at x≈107 when a pointer position is shown and at x≈63 when it is not, so it shifts as the pointer enters and leaves the canvas. "Nothing to undo" has no final period while every other reason has one.
- Severity: cosmetic. Repro: 4. `08_ctrl_a_over_properties.png`, `04_rect_drag_on_raster.png`.

## 4. Modes and tools

Also tried: the shape tool, the brush and brush settings all carry over across mode switches. The brush outline follows the pointer in paint mode. The cursor is a crosshair for the brush and creation tools and "grab" while Space is held.

**U15. A mode switch shows a broken frame**

- Steps: in shape mode with a shape selected, press B (or click the Paint button). Screenshot at 50, 150, 300 and 600 ms.
- What happened: for about 150–300 ms the header still shows the four shape tools. Properties shows a half-built panel: an empty brush list, two buttons labelled "button", a dropdown reading "Type", sliders at 0 next to fields reading 12, 0.15 and 1, and the word "error" beside a white Color swatch. By 600 ms it is correct.
- Severity: cosmetic. Repro: 3 (s14, s15 twice). `15_after_B_150ms.png`, `14_paint_mode_with_selection.png`.

**U16. The checked mode or tool button is hard to see**

- What happened: the checked button is a slightly lighter square with a thin edge, close to the hover look. The design says the checked tool button uses the dark `selected` fill, the same as the active layer row. Side by side, the active layer row is unmistakable and the active tool is not.
- Severity: cosmetic. Repro: all screenshots. `04_shape_mode_raster.png`.

**U17. The Select tool gives no sign that a shape can be grabbed**

- Steps: shape mode, Select tool, move the pointer over a shape and then over empty canvas.
- What happened: the cursor is the default arrow in both places, and the shape gets no hover highlight. The creation tools also keep a crosshair over existing shapes. That one is correct, since pressing there creates a new shape.
- Severity: friction. Repro: 1 (s14). `14_hover_ellipse.png`.

## 5. Gestures

Also tried: Escape cancels a brush stroke, a shape creation, a shape move and a box selection, and nothing remains. A stroke released over Properties ends cleanly. Pan with Space works, and panning continues if Space is released before the button. Middle-button pan, wheel zoom and Home all work. A click without movement with a creation tool does nothing, silently. A press with the right button during a stroke or a move is ignored and the gesture commits on release. Pressing E or B in the middle of creating a rectangle is ignored.

**U18. The pointer position in the status line freezes during every drag**

- Steps: start any drag on the canvas (stroke, create, move) and read the status line mid-drag.
- What happened: the coordinates stay at the last hover position until the button is released.
- Expected: while drawing a shape to a size, the live position is the useful number.
- Severity: friction. Repro: 3. `04_rect_drag_on_raster.png` (shows 284,186 with the pointer at document 367,249), `10_move_preview.png`.

**U19. Dragging an unselected shape leaves the old selection marked**

- Steps: select Line 5, then drag Rectangle 3.
- What happened: during the drag the rectangle moves with no mark on it. The dashed box and corner squares stay on the line, and Properties still shows Line 5. On release the rectangle becomes the selection.
- Severity: friction. Repro: 1 (s10). `10_move_preview.png`.

**U20. Dragging an area border selects page text**

- Steps: drag the border between the canvas and the right column.
- What happened: the number fields in Properties and Layers ("12", "0.15", "1") are left highlighted in blue as a page text selection.
- Severity: cosmetic. Repro: 1. `23_drag_back_from_994.png`.

## 6. Selection

Also tried: click, Shift-click to add or remove, box select, click on empty canvas to clear, Ctrl+A and Alt+A. Clicking shape rows in Layers, with and without Shift, works, and the canvas and Layers agree. After create, paste, duplicate and undo, the new or restored shapes are selected.

**U21. In paint mode the selection is invisible on the canvas, but the Edit menu still acts on it**

- Steps: in shape mode select Rectangle 3, press B, then choose Edit > Delete.
- What happened: in paint mode the canvas shows no selection marks. Layers still highlights "Rectangle 3". Cut, Copy, Duplicate and Delete are enabled in the Edit menu, without hotkeys. Edit > Delete removed the rectangle. Select > All is enabled in the menu, while Ctrl+A over the canvas does nothing in this mode.
- Expected: the canvas and Layers agree about what is selected, and a menu command does not act on something the canvas does not show.
- Severity: misleads. Repro: 2 (s14). `14_paint_mode_with_selection.png`, `14_edit_menu_paint_mode_selection.png`.

**U22. Paste lands exactly on the original**

- Steps: select a shape, press Ctrl+C, then Ctrl+V.
- What happened: the pasted copy sits exactly on the copied shape, so nothing appears to change except that the row list grows. Ctrl+D offsets its copy, so the two routes to "make another" behave differently.
- Severity: friction. Repro: 2 (s06). `06_paste.png`.

**U23. Names count across the document, not per kind**

- What happened: the first rectangle drawn is "Rectangle 3", the first ellipse "Ellipse 4", and a new brush "Draw 3". The numbers come from one shared counter.
- Severity: cosmetic. Repro: all runs. `05_three_shapes.png`.

## 7. Undo and redo

Also tried: a stroke, a shape create, a move, a box select, a layer add, a duplicate, a Clear and a rename are each one step, and each undoes correctly. An opacity drag is one step.

**U24. Steps that change nothing in the picture fill the undo stack**

- Steps: create three shapes, then click shapes, press Ctrl+A and Alt+A, click layer rows, toggle a layer's eye.
- What happened: every selection click, Select All, Select None, layer-row click (`layer.set_active`) and visibility toggle is its own undo step. After a few clicks, Ctrl+Z only moves the selection marks around before it reaches the last real edit. A click on an already selected shape also adds a step.
- Severity: friction. Repro: 4 (s05, s06, s11, s24).

**U25. Typing a number commits on every keystroke and leaves several undo steps**

- Steps: select Rectangle 3, click its X1 field, press Ctrl+A, type "50" and press Enter. Then press Ctrl+Z four times.
- What happened: after "5" the rectangle jumps to x=5, and after "0" it moves to 50. The stack grows by 4. Undo 1 changes nothing visible, undo 2 moves it to 5, undo 3 changes nothing, and undo 4 returns it to 107.2.
- Expected: one typed value is one step, applied on Enter or blur.
- Severity: misleads. Repro: 2 (s20, s21). `20_x1_undo.png`.

**U26. Each arrow-key nudge is a separate step**

- Steps: select a shape and hold the right arrow key.
- What happened: 21 key repeats left 21 undo steps.
- Severity: friction. Repro: 2 (s06, s26).

**U27. Some brush settings are undoable and others are not**

- Steps: drag the Radius slider and press Ctrl+Z. Then drag a point of the falloff curve and press Ctrl+Z.
- What happened: radius, spacing, strength and name are not on the stack ("Nothing to undo"). The falloff curve change is undone by Ctrl+Z.
- Severity: misleads. Repro: 2 (s08, s22). `22_curve_dragged.png`, `22_curve_undo.png`.

**U28. Deleting a brush is permanent and asks no question**

- Steps: select Blur in the brush list and click Delete.
- What happened: the Blur brush is gone. Ctrl+Z says "Nothing to undo". Repeated clicks delete brushes until one remains ("The last brush cannot be deleted."). New makes a default "Draw" brush, so the deleted Blur brush cannot be recovered except by rebuilding it by hand.
- Severity: misleads. Repro: 1 (s13). `13_brushes_deleted.png`.

## 8. Feedback

Also tried: the refusal reasons are clear, specific sentences. The Escape cancels and silent creation clicks are covered under 5.

**U29. A file notice appears in every area header, clipped, and moves the menu bar**

- Steps: save (Ctrl+S or File > Save), or export a PNG. The file picker was stubbed to succeed.
- What happened: "File saved" (or "Exported out.png") appears four times: in the menu bar, the canvas header, the Properties header and the Layers header. Each copy is cut off at the left edge ("ile saved"). In the menu bar it pushes File, Edit, Select and the rest about 56 px to the right for 3–5 seconds, so a click where "File" was lands on the notice instead, and the menu does not open. In the canvas header it pushes the undo and redo buttons right.
- Severity: misleads. Repro: 3 (s17, s19, s20). `19_save_500ms.png`, `17_menu_missing_New.png`.

## 9. Editing values

Also tried: the brush name commits on Enter. Layer rename by double-click commits on Enter, cancels on Escape, and undoes. The opacity value follows the active layer when the layer changes. The active shape's panel follows the selection, about 200 ms late.

**U30. The active shape's Stroke swatch shows white for a dark stroke**

- Steps: select Ellipse 4 (stroke stored as 0.1, 0.1, 0.1), then scroll Properties down to its style.
- What happened: the shape's Stroke swatch is white. The New Shape Stroke swatch above it shows the same colour correctly as dark.
- Severity: misleads. Repro: 2 (s20, s25). `25_swatch.png`, `20_shape_style_section.png`.

**U31. The Fill swatch blends into the panel**

- What happened: the default fill (0.85 grey) sits on the panel colour (about 0.84) with no edge. Both Fill swatches read as empty space under the "Fill" label.
- Severity: cosmetic. Repro: all shape-mode screenshots. `04_shape_mode_raster.png`.

**U32. The Blur brush shows a Color control**

- Steps: select Blur in the brush list.
- What happened: Color is shown with a dark swatch, although the blur brush paints no colour.
- Severity: misleads. Repro: 1. `13_blur_selected.png`.

**U33. Document size looks editable**

- Where: Properties > Document.
- What happened: Width and Height are drawn as the same arrow sliders with number fields that every editable value uses. The design says the size cannot be edited. Typing into them was not tried.
- Severity: misleads. Repro: 1. `13_document_tab.png`.

**U34. Slider drags depend on speed and are coarse or slow**

- Steps: drag the Radius slider 100 px slowly, then 100 px quickly. Drag Opacity 60 px.
- What happened: slowly gave +19, and quickly gave +6. Radius became 31.27, shown as "31". Opacity moved only from 1 to 0.96 over 60 px.
- Severity: friction. Repro: 2 (s11, s22).

**U35. The falloff curve editor is the library's full editor in the library's colours**

- Where: Properties > Tool, paint mode, below Color.
- What happened: the curve is a near-black panel with orange, green and red marks. Under it are a "B-Spline" dropdown, two zoom icons, a row of 11 preset icons, Reset, an unlabelled slider reading "3", "Interpolating", and a "Range" panel with Clip To Range and X Min, X Max, Y Min and Y Max. Each Range value shows twice: in the slider ("X Min: 0") and in the field beside it.
- Expected: the design asks for grey chrome and a short brush panel. A painter needs the curve, not range clipping.
- Severity: friction. Repro: 3. `12_props_wheel.png`, `12_props_border_dragged.png`.

**U36. Every number is shown twice, and in colour**

- What happened: each value has a slider showing the number and a field beside it showing the same number. The field's text is blue at rest and turns orange during a drag. The design keeps the chrome free of hue.
- Severity: cosmetic. Repro: all screenshots. `22_radius_drag_mid.png`.

**U37. Shape corners land on fractional coordinates**

- What happened: shapes drawn at 96% zoom get corners like 107.2 and 40.6, and the X1–Y2 fields show the decimals.
- Severity: cosmetic. Repro: all shape runs. `05_after_rect.png`.

## 10. Files

Also tried: Save twice. The second Save writes to the same file without asking, and both saves show the notice from U29. A Save cancelled in the picker is silent. After New, Save asks for a file again.

**U38. New discards unsaved work without asking**

- Steps: paint a stroke, then choose File > New.
- What happened: the document is replaced at once. The undo stack is emptied, so Ctrl+Z says "Nothing to undo" and the stroke cannot be recovered.
- Severity: blocks work (it loses work). Repro: 2 (s17, s19). `19_after_new.png`.

**U39. The app never shows the file's name or an unsaved state**

- What happened: the window title is "Paint" at start, after edits, after saving to "picture.paint", and after New. No editor shows a file name or a modified mark.
- Severity: friction. Repro: 3.

**U40. The save picker suggests no file name**

- What happened: with the picker stubbed, the options passed for Save carried a file-type description and no suggested name, both for the first save and after New.
- Severity: friction. Repro: 2 (s19). Seen only through the stub.

## 11. Layout and look

**U41. Properties overflows with no visible scrollbar, and the wheel scrolls its own tabs away**

- Steps: open the app. Look at the bottom of Properties. Scroll the wheel over it.
- What happened: the "Falloff" label is cut in half at the bottom edge, and nothing shows that more lies below. The wheel scrolls the whole area, including the "Properties" tab and the Tool/Document tabs, out of view.
- Severity: friction. Repro: 3. `01_initial.png`, `12_props_wheel.png`.

**U42. An empty band sits under each side area's tab**

- What happened: Properties has about 40 px of empty header between its "Properties" tab and the Tool/Document tabs. Layers has the same gap above its first row.
- Severity: cosmetic. Repro: all screenshots. `01_initial.png`.

**U43. Buttons are cramped and panels have uneven widths**

- What happened: the text buttons have almost no inner padding. "Up" is about 20 px wide. At 1024 × 700 the layer buttons wrap onto a second row. The New Shape and active-shape panels are about 190 px wide in a column about 350 px wide, while the brush list and name field are wider. The brush list shows empty space and a resize grip under two rows.
- Severity: cosmetic. Repro: all. `22_small_window_shape.png`, `05_three_shapes.png`.

**U44. An area border dragged to an extreme leaves a squeezed column and a misplaced sheet**

- Steps: at 1024 × 700, drag the canvas/column border to the right edge, then back.
- What happened: Properties and Layers are squeezed to about 30 px with their content clipped mid-word ("Ras", "Ved"). The border can be dragged back. Afterwards, the document sheet is not re-fitted and runs under the right column.
- Severity: cosmetic. Repro: 2. `22_border_far_right.png`, `23_drag_back_from_994.png`.

## 12. Awkwardness

**U45. Undo and redo tooltips use unusual wording**

- What happened: the tooltips read "Take back the last change" and "Make the last change taken back again".
- Severity: cosmetic. Repro: 1.

**U46. New in the brush list does not copy the selected brush**

- Steps: select Blur and click New.
- What happened: the new brush is a default Draw brush named "Draw 3". A variant of the selected brush has to be rebuilt by hand.
- Severity: friction. Repro: 1 (s13). `13_brush_new.png`.

## Seen once

- Right after a Shift-click on a second shape, Properties showed the previous shape's numbers for about 200 ms (`05_shift_select.png`). At 1 s it was correct.
- With a brush name typed but not committed, Ctrl+Z put the name back to "Draw". It is unclear whether the field or the app took the undo.
- The system clipboard refused the copy in headless Chromium. The app said so only in the console ("kept in the app"), and paste still worked from the internal copy.

## Could not examine

- **Native file dialogs** (Open, Save, Save As, Export). Save and Export were reviewed with a stubbed picker, and Open only up to the hotkey.
- **The cursor as drawn on screen.** Headless screenshots carry no cursor, so only the CSS cursor value was read.
- **Releasing a drag outside the browser window.** Playwright keeps the pointer inside the viewport. Release over another editor was tried instead.
- **A real clipboard permission prompt, and copying between two windows.**
- **Two canvases on one document.** No route in the UI splits an area, and the tab "+" was not tried for that purpose.
- **Typing into Document Width and Height** was not tried.
- **Live window resizing, and the Electron and NW.js hosts.** Only fixed 1440 × 900 and 1024 × 700 viewports were used.
- **Whether the brush outline's light ring shows on dark paint.** Only white was tested.
