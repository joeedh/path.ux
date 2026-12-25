```json
{
  "name"    : "pre-epoch",
  "status"  : "closed",
  "base"    : "6d174730dffc6ed71a6fd800491071f4f3f20e11",
  "result"  : "epoch",
  "surfaces": ["api", "modules", "behaviour", "dom", "theme", "struct"],
  "searches": [
    "ui_visualviewport",
    "curve1d_bspline\\b",
    "\\bToolTipViewer\\b",
    "\\b(makeGUI|killGUI|hasGUI|BaseUiData)\\b",
    "\\b(Curve1DWidget|Curve1DProperty)\\b|\\.curve1d\\(",
    "\\b(SplitTool|RemoveAreaTool|AreaDragTool)\\b",
    "\\b(findEditor|defaultEditorClass)\\b",
    "\\bpush(Pointer)?Modal(Light)?\\b",
    "\\bis_modal\\b",
    "on_?(pointer|touch)cancel",
    "\\bsingleMouseEvent\\b",
    "\\b(setPathValue|setPathValueUndo|undoBreakPoint)\\b",
    "\\bDataPathSetOp\\b",
    "\\b(READ_ONLY|NO_NUMSLIDER_TEXTBOX)\\b",
    "\\.readOnly\\(",
    "\\bnumslider",
    "\\.tool\\(",
    "\\b(toolPanel|toolpanel)\\(",
    "\\b_on_(press|depress)\\b",
    "new (Mouse|Touch)Event\\(",
    "\\bon_keyup\\b",
    "focus-on-tab-click",
    "\\b(iconbutton|notification)['\"]? *:",
    "\\bmobileTextSizeMultiplier\\b",
    "\\bisMobile\\(",
    "\\b(loadFileSync|createNewFile|currentFileRef|saveFilesInJSON|on_fileload)\\b",
    "\\bsimple\\.(saveFile|loadFile)\\b",
    "\\bapp\\.(save|undo|redo)\\b",
    "\\b(showOpenDialog|showSaveDialog|getNativeIcon)\\b",
    "\\b(icogen|myicon2)\\b",
    "gen-datapaths",
    "\\bdecimalPlaces\\(|\\bsetDecimalPlaces\\(",
    "\\baddDescriptions\\(",
    "\\bnew HotKey\\(",
    "(static|async) +canRun\\b|\\.canRun\\b",
    "\\btouchcanel\\b",
    "addEventListener\\(['\"](keyup|mouseup|touchcancel)",
    "\\b(sareas|desktopScreen|mobileScreen)\\b",
    "\\bdisabled['\"]? *: *\\{",
    "\\biconcheck['\"]? *:",
    "\\bpanelLayoutEditable\\b"
  ],
  "shims": [
    { "name": "CurveTypeData.makeGUI", "until": "unscheduled" },
    { "name": "CurveTypeData.killGUI", "until": "unscheduled" },
    { "name": "CurveTypeData.hasGUI", "until": "unscheduled" },
    { "name": "BaseUiData", "until": "unscheduled" }
  ]
}
```

# Changes from before the migration records

This record covers everything between `6d174730` and the commit before the records began. No name
was removed from the `pathux` barrel, so an app will usually build without edits. An app that imports
path.ux files by path should also read **Module delta**. Most of what changed is behaviour, which is under
**Semantic changes**. An app pinned to a commit older than `6d174730` updates
to that commit the way it did before, then follows this record.

## Barrel delta

```text
Values added:
  BSplineCurveEditor
  CommandSheet
  CurveEditor
  EquationCurveEditor
  GuassianCurveEditor
  MarkingMenu
  MarkingMenuOp
  ParamCurveEditor
  PinchViewOp
  SliderRuler
  SliderRulerOp
  SliderTrack
  SliderTrackOp
  defineCurve1DAPI
  getCurveEditor
  helpText
  isMobileUI
  pickDescribed
  pushBackEntry
  readTemplateRow
  registerCurveEditor
  reportIfRefused
  reportRefusal
  setRefusalReporter
  toolActivity

Types added:
  CurveEditorBinding
  CurveEditorClass
  EnclosingProperty
  HandedPointer
  HelpPickerWatcher
  IContextBase
  MarkingSlot
  ModelPathInfo
  MountedPath
  PathModel
  PinchHost
  PopupAreaArgs
  RefusalReporter
```

- `IContextBase` was already declared in `scripts/core/context_base.ts`. It can now be imported from the
  barrel as well.
- All the other names are new features, and an app can ignore them.

## Module delta

```text
Deleted:
  scripts/core/ui_visualviewport.ts
```

- `ui_visualviewport.ts` was not used inside path.ux. If your app imports it, read
  `window.visualViewport` instead.
- Two files lost exports that an app may import by path:
  - The B-spline tools moved from `scripts/path-controller/curve/curve1d_bspline.ts` to
    `curve1d_bspline_ops.ts` in the same folder. They are `BSplineTransformOp`, `Curve1dBSplineAddOp`,
    `Curve1dBSplineDeleteOp`, `Curve1dBSplineLoadTemplOp`, `Curve1dBSplineOpBase`,
    `Curve1dBSplineResetOp` and `Curve1dBSplineSelectOp`. The barrel still exports them.
  - `ToolTipViewer` moved from `scripts/screen/FrameManager_ops.ts` to `scripts/screen/tooltip_viewer.ts`.
- `ui_tabs.ts`, `ui_numsliders.ts` and `ui_colorpicker2.ts` were split into folders, but still export the
  same names. Imports of them need no change.
- Outside `scripts/`:
  - `example/` is deleted, and `paint/` is now the example app. Git leaves untracked files behind, such as
    `example/node_modules`, so the submodule may show `example/` and `dist/example/` as untracked. Both
    can be deleted.
  - `package.json` asks for Node 22.18 or later.

## What changed

### A curve type's controls are a separate class

The built-in curve types no longer build their own controls, so `makeGUI` and `killGUI` do nothing on
them. `BSplineCurve` also lost its mouse and touch handlers, and `EquationCurve` lost `updateTextBox`.

A curve type that an app defines can keep `makeGUI`, with two differences:

- It edits the model's own curve, and not a copy. Its changes are not written through the datapath, so
  no `change` callback runs and undo does not see them.
- Its fifth argument, `onSourceUpdate`, is now always `undefined`.

Registering an editor instead gives controls that write to paths below the curve, and each write can be
undone. The app's api has to map the curve type, or those paths do not resolve.

```ts
// OLD
class MyCurve extends CurveTypeData {
  makeGUI(container, canvas, drawTransform) {
    const slider = container.slider(undefined, "Height", this.height, -10, 10, 0.05);
    slider.on_change = () => {
      this.height = slider.value;
      this.update();
    };
  }
}

// NEW
import { CurveEditor, registerCurveEditor, type Container, type CurveEditorBinding } from "pathux";

class MyCurveEditor extends CurveEditor {
  build(container: Container, binding: CurveEditorBinding) {
    super.build(container, binding);
    container.prop(this.subPath("active.height"));
  }
}
registerCurveEditor("MyCurve", MyCurveEditor); // the typeName in MyCurve.define()

// where the app defines its data API
api
  .mapStruct(MyCurve, true)
  .float("height", "height", "Height")
  .customGetSet<MyCurve>(
    function () {
      return this.dataref.height;
    },
    function (value) {
      this.dataref.height = value;
      this.dataref.update();
      this.dataref.redraw();
    }
  );
```

Keep `makeGUI`, and register no editor, for a curve type used in a `Curve1DWidget` that has no datapath.
That widget has an api of its own, which does not know the app's curve types, so a registered editor
throws there.

### `Curve1DWidget` edits the curve it is bound to

- The widget used to edit a copy and write the copy back. It now writes to the bound curve through paths
  such as `brush.falloff.active.deg`, and any other widget can use those paths too.
- Edits in a bound widget can be undone, which they could not before. To turn that off, set
  `widget.toolUndo = false`, or mark the property with `noUndo()`.
- Setting `value` on a bound widget writes a copy of the whole curve through its datapath. The model then
  holds a different `Curve1D` object, so read it again instead of keeping a reference to the old one.
- The zoom buttons change the widget's view, and no longer change the curve.
- These members are gone: `_value`, `_gen_type`, `_lastGen`, `dropbox`, `checkCurve1dEvents`,
  `_on_draw`, `_on_change` and `updateGenUI`.

### Signatures

- `Editor.findEditor` and `AppState.defaultEditorClass` take any class that can be built with no
  arguments. A cast to `typeof Area` or `typeof Editor` can be dropped.
- `toolModalStart` on `SplitTool`, `RemoveAreaTool` and `AreaDragTool` takes `(ctx, elem, pointerId)`. An
  override has to pass all three on.
- `ScreenArea.on_keyup` is a method now, and was an optional property.
- `PlatformAPI.writeFile` also accepts a `Uint8Array`. A custom platform can define
  `canWriteFile(handle)` to say whether it can write to a file again.
- `Area.panelLayoutEditable` is a getter and setter, and was a field. A subclass that declares it as a
  field has to assign it in its constructor instead.
- `DomEventTypes.on_touchcancel` was spelled `"touchcanel"`, and is now `"touchcancel"`.

### New members that an app's subclass may already use

If a subclass has a member of the same name with another meaning, rename it.

- `ToolOp`: `on_cancel`. `ToolBase` also has `changesLayout`.
- `HotKey`: `ignoreRefusal`.
- `UIBase`: `pathOwner`, `mergeConsecutiveEdits`, `sliderPopup`, `beginUndoStep`.
- `ButtonEventBase`: `on_disabled`.
- `NumSlider`: `touch`.
- `VectorPanel`: `compactSliders`.
- `ListBox`: `decorateItems`. `ListItem`: `textLabel`.
- `PopupContainer`: `frameless`, `swallowOutsidePress`, `ignoreOutsidePress`, `escapeCloses`,
  `leaveBackStack`, `joinBackStack`.
- `Area`: `layoutFixed`, `setNoHeader`.
- `Screen`: `fixedLayout`, `keysDown`.
- `ScreenArea`: `sheet`.
- `AppState`: `fileGeneration`, `saveRunning`, `otherScreen`, `clearOtherScreen`, `fixedLayout`,
  `setupScreen`, `documentReplaced`, `fileSaved`, `fileLoading`, `linkStartArgs`.
- `DataAPI`: `mountModel`, `modelOf`, `propertyStruct`.
- `ToolStack`: `revision`, `touch`, `handOver`, `addHistoryListener`.

### New features that are off until an app uses them

- `DataAPI.mountModel(prefix, model)` sends every path under a prefix to an object outside the api's
  structs, which keeps its own undo history. See [controller.md](../controller.md).
- For touch: `CommandSheet`, `MarkingMenu`, `PinchViewOp`, areas that open as sheets, and
  `cconst.backCloses`, which makes the browser's Back button close the top popup.
- `fixedLayout` in the start arguments stops the user changing the screen layout.
- `path.ux/uxadapter` and `documentation/uxmodel/` describe an app's UI for the model checker.
- `path.ux/eslint/no-raw-input-listeners` is a lint rule for apps.

## Mechanical rewrites

- `FrameManager_ops` → `tooltip_viewer`, in an import of `ToolTipViewer`.
- `curve1d_bspline` → `curve1d_bspline_ops`, in an import of one of the seven tools listed above.
- `"touchcanel"` → `"touchcancel"`.
- `util.isMobile()` → `isMobileUI()`, where the app asks whether to draw for touch. The library now asks
  `isMobileUI()`, which follows the `mobile` start argument.
- `gen-datapaths.mjs` with no arguments → `gen-datapaths.mjs <your api module>`. It has no default now.

## Semantic changes

### Cancelled pointers

The browser cancels a pointer when, for example, a touch turns into a scroll. A lost pointer capture now
counts as a cancel too. Some modals used to keep running after a cancel. A cancelled touch used to count
as a release, so the drag was committed.

- A cancel now ends the modal that its pointer started. A modal that was pushed without a pointer id is
  ended by the cancel of any pointer. The modal's `on_pointercancel`, `on_touchcancel` or `on_cancel`
  is called. A handler set with none of them is popped, and nothing else happens.
- `on_touchcancel` is not called for a lost capture. Define `on_cancel` as well to handle one.
- If the app has to clean up after a cancel, for example to remove an overlay, add `on_cancel` to the
  handler set. Once there is a handler, the modal is not popped for it, so it must call `popModal()` or
  `popModalLight(state)` itself.
- A `ToolOp` with no handler of its own ends with `modalEnd(true)`, and the toolstack undoes it. An op
  marked `UndoFlags.NO_UNDO` is not undone, so it has to restore what its preview changed.
- Look for tools whose Escape handler does something before `modalEnd(true)`, such as removing an overlay
  or closing a step it left open in the app's own undo log. A cancel skips that work unless the tool does
  it in `on_cancel` too:

  ```ts
  // OLD
  on_keydown(e) {
    if (e.code === "Escape") {
      this.removeOverlay();
      this.modalEnd(true);
    }
  }

  // NEW
  on_keydown(e) {
    if (e.code === "Escape") {
      this.on_cancel();
    }
  }
  on_cancel() {
    this.removeOverlay();
    this.modalEnd(true);
  }
  ```

- A `ToolOp` whose `on_pointercancel` calls `on_pointerup` commits the drag. Change it to restore instead:

  ```ts
  // OLD
  on_pointercancel(e) {
    this.on_pointerup(e);
  }

  // NEW
  on_pointercancel(e) {
    this.restorePreview();
    this.modalEnd(true);
  }
  ```

- `singleMouseEvent(cb, "mouseup")` is not called for a cancelled touch. Register the callback for
  `"cancel"` as well, and make sure it runs only once: whichever call did not run stays registered until
  the next release or cancel.
- A widget no longer sends a `mouseup` event for a cancelled touch. A listener that relied on it has to
  listen for `touchcancel` or `pointercancel`.
- Escape while resizing or moving an area puts the old layout back. It used to keep the new one.
- Cancelling a modal op puts back the redo steps that starting it had removed.

### Other pointers during a modal

A modal started with a pointer event now gets `on_pointermove` and `on_pointerup` for that pointer only.
A second finger used to reach the same handlers. To use other pointers, define `on_extrapointerdown` and
return true from it. The pointer's later events go to `on_extrapointermove` and `on_extrapointerup`.

### Undo steps

- Each click, arrow key, committed text edit or paste is now its own undo step, and a drag is one step.
  Consecutive edits to one widget used to merge.
- Set `UIBase.mergeConsecutiveEdits = true` to get the old behaviour for the whole app, or set
  `mergeConsecutiveEdits` on one widget.
- Writes from a widget class that the app defines still merge until it calls `this.beginUndoStep()`. Call
  it before the first write of each separate action.
- A `DataPathSetOp` no longer calls a property's `change` callbacks an extra time. The callbacks still run
  when the value is written.
- Undoing a change to a whole enum or flag value goes through `api.setValue`, so a custom setter now runs
  on undo too.

### Read-only properties

- `Container.prop` disables the widget it builds for a property with `PropFlags.READ_ONLY`. The widget
  used to look editable, although its writes failed. Strings still get a label.
- `setPathValue` and `setPathValueUndo` skip a read-only path without making an undo step. They now also
  skip a path that goes through a read-only property, such as `brush.falloff.active.deg` where `falloff`
  is read-only.
- `ctx.api.setValue` still throws for a read-only property. To change the value, write to the model and
  call `ctx.api.notifyChange(path)`.

### Number sliders

- A slider rounds the value it writes if the property called `decimalPlaces(n)` in the data API or
  `setDecimalPlaces(n)`. That number used to affect only the text. Remove the call, or raise the number,
  where the model needs more digits.
- `PackFlags.NO_NUMSLIDER_TEXTBOX` now removes the text box of a simple slider too, which makes its tag
  `numslider-simple-base-x`.
- On a phone or tablet, a slider is drawn as a button that opens a panel. Set `sliderPopups: false` in the
  start arguments to keep the old sliders, or `sliderPopup = false` on a container for the ones inside it.

### Tool buttons and refused tools

- A button from `container.tool()` is disabled while the tool's `canRun` refuses, and its tooltip gives
  the reason. This applies to a tool class that declares its own static `canRun`.
- Each check builds the op, so both `invoke` and `canRun` run often. They must be cheap and change
  nothing.
- The button checks again after a datapath write, a change to the undo stack or the end of a modal. After
  writing to the model directly, call `ctx.api.notifyChange()`.
- To turn this off, pass `followCanRun: false` to `tool()`, or set
  `Container.toolButtonsFollowCanRun = false`. A call with its own `createCb` does not follow `canRun`
  unless it passes `followCanRun: true`.
- A refused hotkey, button or `api.execTool` call shows its reason as a warning in the notification area.
  It used to go to the console. `setRefusalReporter` replaces the warning, and `hotkey.ignoreRefusal = true`
  sends one key's refusals back to the console.

### Buttons and checkboxes

- A disabled button ignores clicks, and `click()` on it does nothing.
- `Button` acts on a finger or pen when it lifts, so a touch that scrolls presses nothing. A mouse works
  as before.
- `Check` toggles on release, while the pointer is still over it. It used to toggle on press, and
  `IconCheck` still does.
- `IconButton` listens for `pointerdown` and `pointerup`. A test that dispatches `mousedown` has to
  dispatch those.
- Pressing Enter or Space on an `IconCheck` now calls `_on_press`, which writes the datapath. An app that
  replaces `_on_press` gets those calls too, without an event argument.

### Text boxes and disabled widgets

- Pressing outside a focused text box that is bound to a path commits the text and ends the edit. An
  invalid value flashes, and the box goes back to the model's value.
- A disabled widget keeps the size it had when enabled. These keys in a theme's `disabled` record no longer
  have an effect on its style: `width`, `height`, `min-*`, `max-*`, `margin`, `padding`, `border`,
  `border-width` and `border-style`. Use `border-color` to change the colour of its border.
- A disabled `Label` keeps its own font, and takes only the disabled colour.
- A `DropBox` with a valid path no longer sets `disabled` back to false, so a value the app set stays.

### Keys

- Key releases now reach an editor's `on_keyup`, if that editor got the key press. Nothing called it
  before. Keys typed into a text box and keys that ran a hotkey are left out. An app that added its own
  `keyup` listener to work around this may now handle a release twice.
- A hotkey with the `meta` or `command` modifier now works. Before, it matched only if it listed both.
- Menus show the hotkeys in `Screen.keymap`. Menu text can give `|Label` and `::Hotkey` in either order.

### Tabs, menus and notifications

- `focus-on-tab-click: "false"` in a theme now turns the option off. Any string used to turn it on.
- On touch, a finger scrolls the tab bar, a tap opens a tab, and a 500 ms press starts a drag.
- Buttons and checkboxes for an enum or flag show the descriptions given to `addDescriptions` as tooltips.
- Notification colours come from `MessageColor`, `WarningColor` and `ErrorColor` in the `notification`
  theme record. `message()` no longer shows an exclamation mark.

### Theme

- `IconButton` and `IconCheck` now draw the border width their theme sets. It used to be ignored, so a
  border may appear in any state whose record sets a `border-style`. Set `"border-width"` to 0 to hide it.
  The border adds to the size of the button. If only the `depressed` record sets a `border-style`, the
  button grows when it is pressed or checked, and moves the ones beside it.
- `mobileTextSizeMultiplier` is gone. Nothing read it.
- On a phone or tablet, a size key that the theme does not set reads as `undefined`. It used to read as
  `NaN`.
- `numslider_touch`, `commandsheet` and `markingmenu` are new records with light default colours. A dark
  theme that is used on touch screens should set them.

### Screens and areas

- A full-window `Screen` fills the window. It used to leave 4 pixels at the right and bottom.
- On touch, a screen keeps its height while the on-screen keyboard is open.
- Popups are kept inside the window by the size of their contents, not of their container.

### The simple app framework

These apply to an app that uses `simple.AppState` or its file tools.

- `app.save` writes to the file the document came from, and asks for a file only when there is none. It used
  to ask every time. `app.save(forceDialog=true)` still asks. `app.save_as` is new, on Ctrl+Shift+S.
- Ctrl+Z and Ctrl+Shift+Z in `SimpleScreen` run the tools `app.undo` and `app.redo`. If the app has
  registered its own tools at those paths, they are used.
- If the app calls `createNewFile` or `loadFile` itself, and overrides `createNewFile` or `loadFileSync`
  without calling `super`, the override has to call `this.documentReplaced(file)`. For a new document,
  leave out the argument. Without the call, a save can overwrite the previous file. The tools `app.new` and
  `app.open` do this by themselves.
- The file tools take the app state from `ctx.state`. A context without one gets the error "the context has
  no app state".
- `saveFile` returns a `Uint8Array`, and used to return an `ArrayBuffer`. Code such as
  `new DataView(data)` becomes `new DataView(data.buffer, data.byteOffset, data.byteLength)`.
- `loadFile` works out whether the data is binary or JSON, and ignores `useJSON`.
- `loadFile` no longer throws when it cannot read the saved screen layout. It logs a warning and keeps the
  current screen, so an app that falls back to a default layout in a `catch` has to check another way, for
  example whether `appstate.screen` changed. Look also for code that destroys the old screen when
  `loadFile` returns. After a layout that could not be read, that is the screen still in use.
- `on_fileload` is called on every editor in the screen, including the hidden ones. Its argument says
  whether the editor is the visible one in its area.
- If `saveFilesInJSON` differs between the start arguments and the app state, files are saved as JSON and a
  warning is logged.

### File dialogs

- In a browser, a dismissed dialog rejects its promise, with `"cancel"` or an `AbortError`. The promise
  used to stay pending, so add a `catch`.
- In a browser without the File System Access API, open and save use a file input and a download. A file
  saved that way cannot be written to again, and `writeFile` rejects.
- Electron's save dialog rejects when the write fails, and used to stay pending.
- Electron menu icons need no `icogen.cjs`, and no longer write `myicon2.png`. An app can delete its own
  copies of both.

## Save files

An old file still loads. A file saved now may not load in an app with the older path.ux, so update every
copy of an app together.

- `FloatProperty` and the vector properties gained `decimalPlacesSet`. It is false in an old file, so a
  slider on a property loaded from one does not round.
- Enum and flag properties gained `_given`, which lists the items the app described. For an old file, it is
  worked out from the descriptions.
- A file from `simple.saveFile` no longer has the layout in `screen`. It is an encoded string in
  `desktopScreen`, or in `mobileScreen` when saved on a phone or tablet. Code that looks through a saved
  file for the areas of its layout finds none. Such code has to parse the string, which is empty or the
  JSON of an object. In a file saved as JSON, the object's `data.screen.sareas` holds the areas, as
  `screen.sareas` did. In a binary file, `data` is base64 and cannot be searched. Looking at the loaded
  screen is not enough to find an editor that the app no longer has, because another editor has taken its place.
- The screen in an old file is loaded as the desktop one. An older path.ux that loads the screen of a new
  file removes the current one and then throws.
- The yes/no settings of the ease, bounce, elastic and random curves are stored as 1 or 0.
- `PathToolMeta` gained `fullPath` and `classPath`. This matters only to an app that saves meta tag records:
  an older path.ux refuses the new JSON.

## Compatibility

- `CurveTypeData.makeGUI`, `killGUI` and `hasGUI` stay for curve types that have no registered editor.
  `BaseUiData` stays as a type for them. No record is planned that removes these.
- `UIBase.mergeConsecutiveEdits`, `Container.toolButtonsFollowCanRun` and `cconst.sliderPopups` are options,
  and are meant to stay.
- This record removes no earlier shims.

## Validation

- Run the app's type check and tests.
- These searches must find nothing: `ui_visualviewport`, `ToolTipViewer` imported from
  `FrameManager_ops`, and `touchcanel` compared with `DomEventTypes`.
- By hand, in the app:
  - drag something with a modal tool, press Escape, and check that it returns to where it was;
  - do the same on a touch screen, with a touch that turns into a scroll;
  - click a stepper or arrow button three times, and check that undo takes back one click at a time;
  - save, and check that the second save does not ask for a file;
  - open a file saved before the update.
