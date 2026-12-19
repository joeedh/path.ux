# The simple framework

The `simple` namespace (scripts/simple) builds a desktop-style app from four parts: an app
state, a context class, editors and a file format. It also gives the app a menu bar, file
commands and undo and redo commands. This guide was written while building the paint app in
paint/, and each point below is one that app depended on.

## Starting an app

- **Subclass `simple.AppState`** and pass the app's context class to `super`. Set the file
  format in the constructor: `fileMagic` (four characters), `fileExt`, `fileVersion`, and
  `defaultEditorClass` for the editor the first area holds.
- **Register the main menu first.** `simple.Editor.registerAppMenu(fn)` must run before
  `start()`. The menu bar is only made when a menu was registered.
- **`start(args)`** takes a `StartArgs` or a plain object, and fills in what the object leaves
  out. The paint app passes these fields:
  - `registerSaveOpenOps: true` registers `app.new`, `app.open`, `app.save` and `app.save_as`,
    and binds Ctrl+S, Ctrl+Shift+S and Ctrl+O on the screen.
  - `theme` is merged into the live theme with `setTheme`.
  - `iconsheet` and `icons` replace the default icon sheet and map icon names to tiles.
- **`start` does the rest.** It validates the structs, registers the menu bar editor and the
  undo and redo commands, builds the icon manager, calls `makeScreen()`, and defines
  `window.C` as the context. A spec or a CDP script reaches the whole app through `C`.
- `start` warns for each of `saveFile`, `createNewFile` and `loadFile` that the app leaves
  alone. It compares those three methods only, so an app that overrides `saveFileSync` and
  `loadFileSync` (which the async forms call) still sees two warnings.

## The context

- The app state does not use the context class directly. It derives a class that adds
  `screen`, `api`, `toolstack`, `state`, `activeArea`, `toolDefaults` and `last_tool`, and
  the notice methods `message`, `error`, `warning` and `progressBar`.
- **The context class needs a static `defineAPI(api, st)`.** Without one, `makeAPI` fails with a
  `TypeError` from the derived context class's own `defineAPI`, which calls it. Map
  each model there with `st.struct("doc", "doc", "Document", api.mapStruct(PaintDocument, true))`.
- A getter on the context class reads the app state through `this.state`. The paint app's
  `doc` and `tools` getters do this, so a context never holds a stale document.
- `simple.Editor.findEditor(cls)` returns the editor of that class that was active last. A
  context getter for the current canvas is one line with it.

## Models and editors

- **A model class** with a `STRUCT` registers through `simple.DataModel.register(cls)`, which
  also runs its static `defineAPI` when the api is built.
- **An editor** extends `simple.Editor`, declares `static define()` with `areaname`,
  `tagname`, `uiname` and `icon`, and registers with `simple.Editor.register(cls)`. A class
  without its own `STRUCT` is given one that inherits `simple.Editor`'s.
- `Editor.init()` builds the header row with `makeHeader(this.container)`. Rebuilding that row
  later loses its background fill, which the row sets once in a `setCSSAfter` callback. To
  change a part of the header, keep a sub-row and rebuild only that.
- **`copy()`** builds the new editor with `UIBase.createElement`, not `constructElement`. The
  library's `Area.copy` protocol returns an element that has not run `init()` yet, and the
  caller sets its `ctx` before the first update.
- **`makeScreen()`** builds one area holding `defaultEditorClass` (or the first registered
  editor that is not the menu bar), then adds the menu bar. An app with its own layout
  overrides it, calls `super.makeScreen()`, and splits areas after the screen's first
  `update()` has given the first area a size. `splitArea` copies the whole area, so each new
  area arrives holding a copy of the old editor until the app switches it.

## Files

- **The file** is a header, the list of objects the app passes to `saveFileSync`, and the
  screen. The screen is saved and loaded only when `doScreen` is true, which is the default.
- **Override `saveFileSync`** to pass the app's own objects, whatever list the caller gave:
  `return super.saveFileSync([this.doc, this.tools], args)`.
- **Override `loadFileSync`** to take the objects back from the file it returns:
  `super.loadFileSync(data, args).objects`. The paint app reads a file twice. The first read
  passes `doScreen: false` and `resetOnLoad: false` and only checks the objects, so a file it
  refuses leaves the document, the undo stack, the screen and the remembered file as they
  were. A read with both of those off does not count as replacing the document: it leaves
  `currentFileRef` and `fileGeneration` alone, whatever `fileRef` it is given.
- **What a load does.** With `resetOnLoad` (the default) it empties the undo stack. With
  `doScreen` it replaces the screen and runs `afterSTRUCT` and `on_fileload` on every editor.
  A loaded screen's keymap holds only the library's keys, so an app that added screen keys
  adds them again after a load.
- **Either format loads.** A file is binary when its first four bytes are the app's
  `fileMagic`. Otherwise it is JSON when its first character after a byte-order mark and white
  space is `{`, and it is refused when it is neither, with a reason. An empty file and one cut
  short are refused with a reason too. So a binary file loads with `saveFilesInJSON` on and a
  JSON file loads with it off. `saveFilesInJSON` decides only how a file is saved. With it on
  and no `fileExt` set, the extension is `json`.
- **`app.open` reads the file as bytes** and hands `loadFile` the bytes of a binary file and the
  text of a JSON one, so an override that parses JSON text itself still works.
- **Write `createNewFile` whole.** The base version warns and rebuilds the app state and the
  screen. The paint app makes new models, calls `reset()` to empty the undo stack, calls
  `documentReplaced()` to forget the remembered file, and calls `api.notifyChange()`.
- **The remembered file.** `app.open` and `app.save_as` record the file in `currentFileRef`.
  `app.save` writes to it without a dialog when the platform can write there, and asks
  otherwise. `app.save_as` always asks. A save while another runs is refused, and a save whose
  document is replaced while `saveFile` runs writes nothing and fails with a reason. The save
  dialog is offered the remembered file's name, as `defaultPath`. In a browser that is the name
  the picker suggests, or the download's name where there is no picker. An override
  that replaces the document without calling the base calls `documentReplaced(file?)` itself.
- **Two hooks tell the app about file work.** Both do nothing in the base class.
  - `fileSaved(file)` runs after `app.save` or `app.save_as` writes the file. It does not run
    when the write fails, when the dialog is dismissed, or when the document was replaced while
    the save ran. The file holds the document as `saveFile` serialized it before the dialog
    opened, so an app that clears an unsaved flag here checks that nothing changed since then.
    The paint app notes the picture in its `saveFileSync` and compares at `fileSaved`.
  - `fileLoading(true)` runs once `app.open` has a file to read, and `fileLoading(false)` runs
    when the read and the load end, in a `finally`, so a failed read or a refused load still
    ends it. Two opens can overlap, so an app counts the calls rather than keeping a flag. The
    paint app drops a press on its canvas while a load runs.
  - An override of either hook must not throw. A `fileSaved` that throws makes a save that has
    written its file report "Failed to save file", and "File saved" does not show. A
    `fileLoading(false)` that throws replaces the error of a read or a load that failed.
- **The platform.** `platform.getPlatformAsync()` resolves with the backend for the runtime;
  `platform` is a namespace the entry point exports.
  In a browser the dialogs are the File System Access pickers, and a save falls back to a
  download where those are missing. Under NW.js and Electron a file is read and written by
  path. A dialog filter is `{ name, mime, extensions }` or a bare list of extensions, and a
  dismissed dialog rejects with `"cancel"` or an `AbortError`.
- **`PlatformAPI.canWriteFile(file)`** says whether `writeFile` can write to a file the platform
  gave out. In a browser only a file from a picker can be written, not one saved as a download;
  under NW.js and Electron any path can. `app.save` asks for a file where this is false.

## Commands, undo and keys

- `app.undo` and `app.redo` are always registered, and refused with a reason when there is
  nothing to step. An app that registers its own `app.undo` or `app.redo`, in the default
  registry or in any registry its api lists in `api.registries`, keeps it.
- **There is no default undo.** `ToolOp.undoPre` and `ToolOp.undo` throw, so every op that
  goes on the undo stack writes both, and every other op sets `UndoFlags.NO_UNDO`.
  `setDefaultUndoHandlers` stores two handlers that nothing calls.
- **A refused command** reports its reason through the function passed to
  `setRefusalReporter`. The paint app shows the reason in each canvas's status line.
- **Keys** are looked up in the keymaps of the area under the pointer, then in the screen's
  keymap. `SimpleScreen` binds Ctrl+Z and Ctrl+Shift+Z, and the save and open keys when
  `registerSaveOpenOps` is on. An app adds its own screen keys to `screen.keymap`.
- **A refused key** reports its refusal like any other refused command. A `HotKey` with
  `ignoreRefusal` set logs the refusal to the console instead.
- **A key-up** goes to the area that received its key-down, wherever the pointer is when the
  key is released. A key-down taken by the screen's keymap gives no key-up, and neither does
  one typed into a text box.
- **A menu row** is a toolpath string, optionally followed by `|Label` and `::Hotkey`. The row
  shows the key that a live keymap binds to the toolpath. It looks in the active area first,
  then the other areas, then the screen. Read [Menus](menus.md) for the rest.

## Testing an app

- **An app state builds without a screen.** A vitest test makes one, then saves and loads
  with `{ doScreen: false }`. happy-dom has no 2D canvas, so drawing is tested in Playwright.
- **A modal op in vitest** needs `_setModalAreaClass({ lock() {}, unlock() {} })` from
  scripts/path-controller/util/simple_events.ts first. The screen module sets it in an app.
- **A Playwright spec** finds editors through `C.screen.sareas`, because every area sits
  inside the screen's shadow root, where `document.querySelector` does not look.
- **The file dialogs** are replaced in a browser spec by assigning `showSaveFilePicker` and
  `showOpenFilePicker` on `window` in an init script (playwright/paint/files.spec.ts). Under
  NW.js and Electron, buildtools/paint-desktop-files.mjs answers the native dialog over CDP
  and leaves the reads and writes by path to the platform.
