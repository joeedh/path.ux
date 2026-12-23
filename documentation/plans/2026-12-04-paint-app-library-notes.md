# Paint app: notes on the library for the app's author

Status: **read from the library on 2026-12-04 by three agents, a few entries checked by hand, then corrected by a pressure test against the source.** Companion to [the implementation plan](2026-12-04-paint-app-implementation.md) and [the design](2026-12-04-paint-app-design.md).

- These notes save a first reading of the library. They are not a specification.
- A line number is where the fact was read on that date. Check a fact against the source before a design depends on it.
- A fact that turns out wrong is corrected here, in the same commit as the code that found it.
- Nothing here was read from `example/`.
- Short names for files:
  - `app.ts`, `app_ops.ts`, `file.ts`, `editor.ts`, `menubar.ts` and `icons.ts` are in scripts/simple.
  - `toolop.ts` and `toolstack.ts` are in scripts/path-controller/toolsys.
  - `simple_events.ts` is in scripts/path-controller/util.
  - `ScreenArea.ts`, `FrameManager.ts`, `AreaDocker.ts` and `area_wrangler.ts` are in scripts/screen.

## 1. Starting an app with scripts/simple

- **`new AppState(ctxClass, screenClass = SimpleScreen)`** (`app.ts:318`) builds the data API in its constructor. Every `DataModel.register` and `Editor.register` call therefore runs before it.
- **`makeAPI`** (`app.ts:155-187`) walks the registered data model classes, then each registered area class's `defineAPI`, then the context class's `defineAPI`.
- **The context class is the app's own.** `SimpleContext` in `context_class.ts` is a stub that does nothing.
  - Write a plain class with getters and a static `defineAPI(api, st)`. It is constructed as `new cls(appstate)`.
  - The framework adds `screen`, `activeArea`, `api`, `toolstack`, `toolDefaults`, `last_tool`, `message`, `error`, `warning` and `progressBar` (`app.ts:95-133`), and `state`, which is the `AppState`.
  - A getter whose name starts with `_` is left out of the context.
- **`start(args)`** (`app.ts:586-676`) does these things in order:
  - Validates the nstructjs structs and registers the menu bar editor.
  - Registers `app.new`, `app.save` and `app.open` when `registerSaveOpenOps` is true.
  - Loads the icon sheet, builds the icon manager and merges `args.icons` into the library's `Icons`.
  - Applies `args.theme` with `setTheme`.
  - Calls `makeScreen()`, and defines `window.C` as the context. `window.C` is not configurable, so a second `start()` throws.
- **The toolstack is built with an empty object as its context** (`app.ts:332`), and `calcUndoMem` receives that object.
- **The context's `message`, `warning` and `error`** call into the screen, so they fail where there is none (`app.ts:119-129`).
- **`StartArgs`** (`app.ts:213-254`) holds `icons`, `iconsheet`, `iconSizes`, `iconTileSize` (32), `iconsPerRow` (16), `theme`, `registerSaveOpenOps`, `saveFilesInJSON` and others. A key it does not know is copied into the library's constants once, at start. `closableAreaTabs` is set that way.
- **The app overrides** `saveFile(objects, args)`, `loadFile(data, args)` and `createNewFile()`. The base `createNewFile` (`app.ts:376-399`) reads a field that is never set, so the app writes its own whole.

## 2. Editors and the screen

- **`static define()`** returns `{ tagname, areaname, uiname, icon, flag, borderLock, apiname }`. The key is `flag`, not `flags` (`ScreenArea.ts:30-41`).
- **`init()`** calls `super.init()` and then `makeHeader(this.container)`. `makeHeader` returns the header row, and an override appends to that row.
- **Keymaps.** Set `this.keymap = new KeyMap([...])` or override `getKeyMaps()` (`ScreenArea.ts:326`).
- **Keys.** An area's `on_keydown` is called for the area under the pointer. No key-up reaches an area: the screen listens for `keydown` only (`FrameManager.ts:2852-2865`), and `ScreenArea.on_keyup` is a field nothing assigns (`ScreenArea.ts:716`).
- **`copy()` must be written for each editor.** The base version warns and returns a blank editor (`ScreenArea.ts:373-377`), and splitting an area copies every editor in it.
- **Saved state for each instance.** A `static STRUCT` string on the editor is registered by `Editor.register`. Every editor instance in every area is saved with the screen, the inactive ones too.
- **`Area.update` runs only for the active editor of an area** (`ScreenArea.ts:538-551`). `on_resize(size)` reaches areas and not their child widgets.
- **One instance of an editor type in each area.** The area's editor map is keyed by `areaname`. Two areas can each hold one.
- **Which instance a context getter returns.** `Editor.findEditor(Cls)` (`editor.ts:289`) returns the instance that was last made current (`area_wrangler.ts:149-237`).
  - An area becomes current on mouse-over, mouse-move and focus, and around every event callback of a widget inside it.
  - A header button's click therefore sees its own editor.
  - A hotkey sees the area under the pointer (`FrameManager.ts:1025-1045`).
  - A row of the main menu sees whichever instance the pointer was over last.
  - `toolstack.execTool` copies the context with `toLocked()`, so `exec` and `undo` see the instance the op was launched from.
- **The first screen.** `makeScreen()` (`app.ts:544-584`) makes one area that holds the first registered editor that is not the menu bar, then adds the menu bar on top. There is no hook for a default layout, so the app overrides `makeScreen()`.
  - `screen.splitArea(sarea, t = 0.5, horiz = true)` (`FrameManager.ts:1432`) returns the new area. `horiz = false` makes columns, and the original keeps the fraction `t`.
  - `splitArea` copies the whole area, every editor in it included (`FrameManager.ts:1443-1454`). Call it after the screen's first `update()` has sized the area.
  - `sarea.switchEditor(Cls)` changes what an area shows.
  - The menu bar's height is the literal 55 in `ensureMenuBar` (`app.ts:502`).
- **Under Electron the main menu is native,** and `MenuBarEditor.init` reads a global `electron_api` that nothing assigns (`menubar.ts:7`, `64-67`).
- **The main menu** is filled by `Editor.registerAppMenu((ctx, container, menuBarEditor) => { ... })`. `container.menu("File", [...])` takes toolpath strings and `Menu.SEP`. See documentation/menus.md.
- **Area tabs.** Each area has a tab bar that switches its editor, adds one and closes one (`AreaDocker.ts`). `AreaFlags.NO_SWITCHER` removes it for one editor type. `borderLock` is a mask of `BorderMask` values.
- **Dock panels** (documentation/dock_panels.md) belong to one editor instance. The app does not use them for layers, because layers belong to the document and not to one canvas.

## 3. Widgets

- **Building.** `UIBase.register(cls)`, then `UIBase.constructElement(tag, ctx)`. `container.add(widget)` hands the context down.
- **Lifecycle.** `init()` runs once. `update()` is polled, about every 150 ms. Nothing in the library schedules drawing, so a canvas widget keeps its own dirty flag and its own `requestAnimationFrame`.
- **Size.** A child widget gets no resize call. It watches its own size in `update()` or with a `ResizeObserver`. `this.getDPI()` returns the device pixel ratio.
- **Two canvas widgets in the library to learn from:** `LinkCanvas` in scripts/editors/nodeeditor/linkcanvas.ts, and `Curve1DWidget` in scripts/widgets/ui_curvewidget.ts.
- **Pan and zoom.** `PanZoomTransform` in scripts/widgets/ui_panzoom.ts is plain arithmetic: `scale`, `pan`, `project`, `unproject`, `panBy`, `zoomBy`, `zoomToRect`. `PanZoomPanOp` in the same file is a modal pan. `PanZoomContainer` scales its content with CSS, which blurs a bitmap, so the paint canvas uses the transform and draws for itself.
- **Tabs.** `const tabs = con.tabs("top"); const tab = tabs.tab("Brush"); tab.prop("...")` (`ui.ts:1395`).
- **Enum as a strip of icon buttons.** `con.prop(path, PackFlags.USE_ICONS)` builds the strip, and without the flag an enum is a dropdown (`container_prop.ts:130-142`). `.icons({...})` on the datapath only stores the icons.
- **`con.toolPanel(toolpath)`** (`ui.ts:900`) shows a tool's inputs with a button that runs it. The inputs are bound to the tool's saved defaults (`container_menu.ts:85-106`), so they show the last values used and not the state of the document.
- **`con.tool(toolpath)`** makes a button. It does not ask `canRun`, and it does not catch a refusal (`container_menu.ts:171-174`).
- **`ListBox` selects one item** and has no drag to reorder. A click anywhere in a row selects it, a click on a child button included (`ui_listbox.ts:632`). `TreeView` has no selection.
- **Theme.** See documentation/theming.md. A widget's `define().style` names its theme block and `getDefault(key)` reads from it.
- **Icons.**
  - The library's default sheet is an SVG held in scripts/simple/iconsheet.ts, 16 tiles of 32 px in each row.
  - `Icons` in scripts/core/icon_enum.ts names tiles 0 to 28, and library widgets draw them by number. The copy in scripts/simple/icons.ts stops at 27.
  - An app that passes its own sheet replaces the whole sheet. The icon CSS assumes a sheet 16 tiles wide.
  - `IconManager.addCustomIcon(key, image)` (scripts/core/base/ui_icons.ts:287) adds one icon and returns a number from 1000 up.

## 4. ToolOps

- **`tooldef()`** fields: `toolpath`, `uiname`, `description`, `icon`, `inputs`, `outputs`, `is_modal`, `undoflag`, `flag`, `hotkey` (`toolop.ts:283`).
- **Inputs.** `const { a, b } = this.getInputs()` in `exec`.
- **`static canRun(ctx, toolop?)`** returns `boolean`, a `Refusal` `{ reason, description? }`, or a promise of either (`toolop.ts:752`).
  - It is called outside the toolstack's lock, so an op that must be certain checks again in `exec`.
  - A refusal makes `execTool` throw `ToolRefusedError` (`toolstack.ts:268`).
  - It must not call `ctx.toolstack`, apart from reading its head.
  - An asynchronous answer gives up the guarantee that the op runs before an undo issued just after it.
- **Running.** `ctx.api.execTool(ctx, "path(a=1 b='x')")` or `ctx.toolstack.execTool(ctx, op, event)`.
- **Toolpath strings** (scripts/path-controller/toolsys/toolpath_parser.ts).
  - Arguments are separated by spaces, and a comma breaks the parse.
  - A value is a string, a number, a boolean or a bare name. An enum is set by its name, and a negative integer parses.
  - There is no form for an array. A number with a decimal point may split at the point, since the integer pattern is tried first.
- **Saved defaults.** Every input takes the value the tool last ran with, unless the property is marked `.ignoreLastValue()` (`props/base.ts:444`).
- **How a refusal is shown.** A menu disables a refused row and shows the reason (scripts/menu/menu_ops.ts:68-118). A hotkey only logs it (`simple_events.ts:932`).
- **Property classes for inputs** include `FloatProperty`, `IntProperty`, `BoolProperty`, `StringProperty`, `EnumProperty`, `Vec2Property`, `FloatArrayProperty` and `ListProperty`. `FloatArrayProperty` has no `copyTo`, so a copy of it loses its value (`props/array.ts`).

### Undo

- **There is no default.** The base `undoPre` and `undo` throw (`toolop.ts:906`, `919`). Every op without `UndoFlags.NO_UNDO` writes both. documentation/toolsystem.md describes a default that does not exist.
- **Redo runs `undoPre` and `exec` again** unless the op overrides `redo` (`toolop.ts:925-929`). An op that makes objects with new ids therefore makes different ids on redo, unless it keeps them.
- **`calcUndoMem(ctx)`** reports the bytes an op holds. The base returns 0 with a warning. The answer is cached the first time it is asked for (`toolop.ts:764-797`), and it is asked for at the start of every tool run while the limit is on.
- **The memory limit is off.** `toolstack.enforceMemLimit` is false and `memLimit` is 512 MB (`toolstack.ts:68-69`). With it on, the oldest ops are dropped and the newest three are kept.
- **An op with `NO_UNDO`** is not pushed on the stack.
- **A property's value set through a bound widget** runs the library's `DataPathSetOp`, which is undoable. `.noUndo()` on the datapath turns that off for one path (`controller_base.ts:220`).
- **`DataPathSetOp` stores the path string and resolves it again when it undoes** (scripts/path-controller/controller/controller_ops.ts:282-319). A path through an active item restores onto whatever is active then. It reports no memory.

### Modal ops

- `modalStart(ctx)`, `modalEnd(wasCancelled)`, and the handlers `on_pointerdown`, `on_pointermove`, `on_pointerup`, `on_pointercancel`, `on_keydown`, `on_keyup`.
- **`execTool(ctx, op, event)`** gives the op the pointer of `event`. The screen element captures that pointer.
- **The toolstack does not call `exec` when a modal op starts.** It calls `undoPre` first if the op is undoable, then `modalStart`. Redo calls `exec`.
- **Whether an op runs modally is read from the instance.** The constructor copies `is_modal` from the tooldef, and a test may set it to false (`toolstack.ts:432`).
- **The default `on_keydown`** ends the op on Enter or Space and cancels it on Escape.
- **Cancelling an undoable modal op** queues its `undo` and removes it from the stack (`toolstack.ts:438-447`). The undo is not awaited, so a test awaits `toolstack.idle()`. This path does not put back the redo entries that the op's start displaced, though the other two cancel paths do.
- **Pointer events from other pointers reach the op** when they bubble to the screen element. Compare `e.pointerId`.
- **A system cancel** reaches `on_pointercancel` if the op defines it. If the op does not, it stays modal.
- **The two reference gestures** are scripts/editors/nodeeditor/gesture_ops.ts and `PanZoomPanOp`. Each previews under `NO_UNDO`, runs a separate undoable op on release and then calls `modalEnd(false)`, and restores its preview in `modalEnd` when cancelled.
- **The toolstack's lock is released once a modal op has started,** so the op can run another tool before it ends.

## 5. Hotkeys

- `new HotKey(key, modifiers, action, uiname?)` and `new KeyMap(hotkeys, pathid)` (`simple_events.ts:914`, `977`). `action` is a toolpath string or a function.
- **Order.** The keymaps of the area under the pointer, then `screen.keymap` (`FrameManager.ts:1017-1045`). Another area's keymaps are not asked. No hotkey fires while a modal runs or while the pointer is over a text box.
- **Key names** are the entries of the `keymap` table in `simple_events.ts`. It has `=` and `NumPlus` and no `+`, and the digit 1 is `Key1`. The modifiers of a binding must match the event exactly.
- **A menu row shows a hotkey** when a keymap that is live as the menu opens binds exactly the row's toolpath string (`controller.ts:1715-1755`). A function gives the row nothing to find.
- **Undo and redo are functions today.** `SimpleScreen` binds Ctrl+Z and Ctrl+Shift+Z to closures (`app.ts:260`).
- **A binding with `"meta"` never matches,** because `KeyMap.handle` adds two modifier names for the one key (`simple_events.ts:994`).

## 6. The data API

- `const st = api.mapStruct(Cls, true)`, then `st.float(path, apiname, uiname, description)` and the same form for `int`, `bool`, `string`, `vec2`, `color3`, `color4`, `curve1d`. `st.enum(path, apiname, enumDef, uiname)`. `st.struct(path, apiname, uiname, childStruct)`. `st.list(path, apiname, callbacks)`.
- **Modifiers:** `.range(a, b)`, `.step(n)`, `.on("change", cb)`, `.customGetSet(get, set)`, `.noUndo()`, `.readOnly()`, `.icons({...})`.
- **Lists** take `get`, `getKey`, `getLength` and `getStruct`, and may take `getActive`, `setActive` and `getIter`. The path segment `active` calls `getActive`. `getStruct` can answer by the item's class.
- **A path whose struct is missing** throws a `DataPathError` inside the api, and the bound widget disables.
- **Raw writes.** After code changes the model without `api.setValue`, call `api.notifyChange(path)`. Call `api.notifyChange()` with no argument after the structure changes, such as a list gaining or losing an item.
- **`Curve1D`** (scripts/path-controller/curve/curve1d.ts) has `evaluate(s)`, is saved as an nstructjs field `curve : Curve1D;`, and is edited by `container.curve1d(path)`.
- **A struct belongs to the api that mapped it.** See documentation/controller.md.

## 7. nstructjs and files

- **Field types:** `array(T)`, `static_array[T, n]`, `iter(T)`, `abstract(Base)` for a field that holds subclasses, `arraybuffer(byte)` for a block of bytes, and `name ?: T` for an optional field.
- **`arraybuffer(byte)`** is written as a length and the raw bytes. It reads back as a `Uint8Array`, so a pixel field wraps it in a `Uint8ClampedArray` in `loadSTRUCT`.
- **`nstructjs.writeObject(data, obj)`** takes a `number[]` or a `BinWriter`. `readObject` takes a `DataView`, a `Uint8Array` or a `number[]`. `BinWriter.finish()` returns a view over a larger buffer.
- **A file carries its schema.** A field the classes no longer have is dropped on load, and a new field keeps the value its constructor gave it.
- **`file.ts`** writes a header, the schema and a list of objects. `FileArgs` holds `ext`, `magic`, `version`, `doScreen`, `useJSON` (`file.ts:72`). `doScreen` defaults to true, so a test without a screen passes false.
- **There is no `app.save_as`.** `app.save` has a `forceDialog` input that its `exec` never reads (`app_ops.ts:33-85`).
- **Platform dialogs** (scripts/platforms/platform_base.ts:74): `showOpenDialog(title, args)`, `showSaveDialog(title, getData, args)`, `readFile(path, mime)`, `writeFile(data, handle, mime)`.
- **Clipboard.** scripts/config/const.ts keeps an in-memory copy and polls the system clipboard. It converts every entry to text.

## 8. Faults the app will meet

Each is fixed in the library by the task named in section 5 of the implementation plan. "left" means this work does not fix it.

| Fault                                                                                                                                                                             | Where                                              | Task                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------- |
| `app.new`, `app.save` and `app.open` read a global `_appstate` that nothing in the library assigns                                                                                | `app_ops.ts:11-124`                                | L1                                            |
| Binary save packs into a `number[]`                                                                                                                                               | `file.ts:140`                                      | L2                                            |
| Load drops the byte offset of a `Uint8Array` it is given                                                                                                                          | `file.ts:160`                                      | L2                                            |
| Load passes no version to the schema parser                                                                                                                                       | `file.ts`                                          | L2                                            |
| Load skips `afterSTRUCT` and `on_fileload` when the loaded screen already has the app's screen class, and the area bookkeeping keeps editors of the old screen                    | `file.ts:196-226`                                  | L2                                            |
| Electron's and NW.js's `writeFile` pass the data straight to `fs.writeFileSync`, which rejects an `ArrayBuffer`                                                                   | electron_api.ts:699, nwjs_api.ts:470               | L2                                            |
| `startArgs.saveFilesInJSON` and `appstate.saveFilesInJSON` are separate and can disagree                                                                                          | `app.ts:340`, `669`                                | L2                                            |
| The old save path for the web passes the callback where the bytes belong                                                                                                          | web_api.ts:143                                     | L3                                            |
| The web open dialog has no route where `showOpenFilePicker` is missing                                                                                                            | web_api.ts:52                                      | L3                                            |
| A cancelled web picker leaves its promise unsettled, and `write` and `close` are not awaited                                                                                      | web_api.ts:57, 104, 119, 168                       | L3                                            |
| The web file filter gets two dots in front of the extension                                                                                                                       | web_api.ts:22, `app_ops.ts:68`                     | L3                                            |
| `app.save` always shows a dialog, and there is no `app.save_as`                                                                                                                   | `app_ops.ts:33-85`                                 | L4                                            |
| Undo and redo have no ToolOp                                                                                                                                                      | `app.ts:260`                                       | L5                                            |
| A refusal from a hotkey is only logged, and one from a tool button is an unhandled rejection                                                                                      | `simple_events.ts:932`, container_menu.ts:171      | L6                                            |
| No key-up reaches an area                                                                                                                                                         | `FrameManager.ts:2852`                             | L7                                            |
| Cancelling a modal op drops the redo entries, and a modal op's memory size is cached too early                                                                                    | `toolstack.ts:438`, `toolop.ts:764`                | L8                                            |
| `FloatArrayProperty` loses its value when copied                                                                                                                                  | props/array.ts                                     | L9                                            |
| `MenuBarEditor` reads a global `electron_api` that nothing assigns                                                                                                                | `menubar.ts:7`                                     | L10                                           |
| Two `console.log` calls left in the sidebar code                                                                                                                                  | `editor.ts:32`, `62`                               | L11                                           |
| documentation/toolsystem.md describes a default undo that does not exist                                                                                                          | toolsystem.md:255                                  | L12                                           |
| The tools are tied to `example/`: the esbuild script, both launchers, `typecheck`, the format globs, the datapath generator's default, the workspace file and the Playwright port | buildtools, package.json and the root config files | T1-T7                                         |
| A `"meta"` hotkey never matches                                                                                                                                                   | `simple_events.ts:994`                             | left                                          |
| Touch reaches a modal op as mouse events. A system cancel of a touch arrived as a release until the touch-cancel plan; a modal now ends on a cancel and commits nothing           | `simple_events.ts`                                 | cancel fixed in 65479117; the mapping is left |

The file names web_api.ts, electron_api.ts and nwjs_api.ts are under scripts/platforms, each in its platform's folder.

## 9. Build and test tooling as it stands

- **`buildtools/esbuild.mjs`** builds the library to `dist/` and one app, entry `example/core/app.ts`, to `dist/example/app.js`, then copies it to `example/dist/`.
- **`buildtools/nwjs.mjs` and `buildtools/electron.mjs`** set `appDir` to `example` (line 19 and line 16). Both build if `dist/app.js` is missing. Both take `--port=`.
- **What an app folder holds for the launchers:**
  - `package.json` with `"main": "nwjs_app.html"` and a `"window"` block. NW.js reads it.
  - `nwjs_app.html`, which sets `window.haveNwjs = true`, imports `./dist/app.js` and calls its `start()`.
  - `electron_app.html`, which sets `window.haveElectron = true` and does the same.
  - `electron_app.cjs`, the Electron main script. It makes the window, loads `electron_app.html`, and answers the IPC calls the Electron platform code makes: `show-open-dialog`, `show-save-dialog`, `popup-menu`, `close-menu`, `set-menu-bar`, `nativeTheme` and `nativeTheme.setThemeSource`. Read scripts/platforms/electron for what each must return.
  - `index.html` for the browser.
  - Each host page carries `<script type="text/plain" id="pathux-tag-prefix">` when the app wants a tag prefix.
- **`buildtools/cdp.mjs`** picks the page whose URL contains `nwjs_app.html` or `electron_app.html`, so it works for any app that keeps those names.
- **Typecheck.** `pnpm run typecheck` runs the root project and then `example/tsconfig.json`. The root project does not include an app folder.
- **How an app imports the library.** The root package depends on itself as `"path.ux": "link:"`, so `node_modules/path.ux` is the repository, and its `exports` maps `"path.ux"` to `scripts/pathux.ts`. An app therefore type-checks against the source.
- **`buildtools/gen-datapaths.mjs`** takes `[factoryModule] [exportName] [--out dir]`, and needs the api's root struct, which `AppState.makeAPI` sets (`app.ts:177-184`). It bundles the module, calls the export, and writes `api-paths.json`, `API_PATHS.md`, `datapaths.ts` and `struct-catalog.ts`.
- **`pathux/valid-datapath`** takes `{ catalogPath }` and defaults to `generated/api-paths.json`. It loads the catalogue again for each file (`valid-datapath.mjs:244`), so two catalogues in one lint run are safe.
- **vitest** collects `tests/**/*.test.ts` under happy-dom. The root `tsconfig.json` includes `tests/**/*.ts` and `playwright/**/*.ts`, so tests in a subfolder are type-checked by the first pass of `typecheck`.
- **Tests that build a headless context** to learn from: tests/tooldefaults.test.ts, tests/datapathErrors.test.ts, tests/perApiStructs.test.ts and tests/graph_headless.test.ts.
- **Playwright** serves the whole repository with `pnpm serv 5050` and reuses a server that is already running. `playwright/location.ts` holds the host. A server started from another checkout on the same port would be reused without a warning. Six specs under `playwright/richtext` wrote the host out in full. Task T7 replaced them with `PLAYWRIGHT_HOST`, and the port now comes from `PLAYWRIGHT_PORT`.
- **`.gitignore`** ignores `generated/` and `dist/example`. `example/dist` is tracked.
