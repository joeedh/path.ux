# Debugging guide

Lessons learned while debugging path.ux, one entry per symptom. Add to it when a bug cost
more than a few minutes to find.

Entries about touch, phones, popups and sheets are in [debugging_touch.md](debugging_touch.md).

## A "Paste" button keeps appearing at the caret in Firefox

- **Symptom.** A small dark "Paste" bubble pops up at the caret every few hundred
  milliseconds while the page has focus, in any editable and in none in particular.
- **Cause.** `scripts/config/const.ts` polls `navigator.clipboard.read()` so number sliders
  and the colour picker can paste from other apps. Firefox 127 and later answer every
  `read()` with that button instead of a permission prompt, and Firefox throws on the
  `clipboard-read` permission query, so the "permission API unsupported" branch used to
  start the poller unconditionally.
- **Fix.** Where the permission query is unsupported, nothing polls; the app's own copies
  still work through `setClipboardData`. Chromium keeps polling while permission is granted.
- **Workaround while debugging.** `about:config`, `dom.events.asyncClipboard.clipboardItem`
  to false removes `navigator.clipboard.read`, and the poller no-ops.
- **How to tell it is not your widget.** The rich text editor and every other widget paste
  through the `beforeinput` or `paste` event's `DataTransfer`, which never prompts. Grep for
  `clipboard.read` before suspecting a widget.

## A widget has a description but never shows a tooltip

- **Symptom.** `elem.description` reads back the text, `useNativeToolTips` is false, the
  pointer rests on the widget, and no `pathux-tool-tip-x` popup appears. Under native
  tooltips the same widget shows one, because `setDescription` writes `title` directly.
- **Cause.** The widget's `update()` does not chain `super.update()`. `UIBase.update` is
  what installs the own-tooltip hover handlers and pops the tip after 500 ms, and it is
  also what builds the path watchers. `Button.update` skipped the chain from the day it was
  written, so every `Button` and `ToolButton` in own-tooltip mode was mute.
- **How to tell.** In the console, `elem._has_own_tooltips` is undefined after a hover; a
  chained widget has it set. `elem.ctx.screen.pickElement(x, y) === elem` and
  `elem._tooltip_ref` are the next things to check, in that order.
- **Locating the popup from a test.** The registered tag carries the `pathux-` prefix, so
  `page.locator("pathux-tool-tip-x div")`; the text is in the shadow root's `div`, not in
  the host's `textContent`.

## Embedded controls lose focus or restart an iframe

Keeping an element reference does not preserve browser state when its subtree detaches.
Use `moveBefore()` between connected parents. Remove obsolete wrappers only after all affected
mounts have moved; removing the source block first breaks cross-block moves. The local
experiment is in buildtools/richtext-movement.mjs. Widget acceptance also checks a canvas-fed
video inside an opted-in local iframe. Hold ordinary reconciliation during composition;
policy invalidation cancels the mounted generation.

Serve parallel browser fixtures from an in-memory bundle per worker. Writing every worker's
bundle to the same path can serve a partial script and look like intermittent missing controls.

A newer pnpm can try reinstalling before running scripts. Set the process-local
`pnpm_config_verify_deps_before_run=false` to use installed dependencies; do not accept a
module-directory purge merely to run tests.

### GFM cells and browser clipboard fixtures

GFM `tableCell.position` spans separator pipes. To retain inline source, slice between the
first and last inline child's positions; an empty cell has no children. Using the cell's
outer range duplicates separators when serialized. Test code spans with escaped pipes,
empty cells, body rows shorter than the header, and rows with extra authored cells.

Firefox's constructed `ClipboardEvent` ignores a DataTransfer supplied by its initializer.
The original DataTransfer retains text while `event.clipboardData.getData()` is empty. For
synthetic clipboard routing tests, define the event's `clipboardData` property explicitly.
Also test real keyboard copy/paste in Chromium so fixture behavior cannot mask clipboard
ownership failures.

A clipboard table at the first entry used to be spliced into paragraph text, which discarded
its opaque kind when the paragraph was nonempty. Table clipboard parsing now reserves empty
prose entries at the outer edges. The existing editor allocator supplies IDs for the table
and suffix before dispatch, so snapshots and redo include all blocks. Exercise a real paste
into the middle of text; testing only adoption by an empty paragraph misses this loss.

## Reserved Markdown widget source

The Markdown parser normalizes line endings before mdast assigns offsets. Retaining a
reserved fence verbatim requires mapping those offsets back to the original source. Track
CRLF positions and count preceding pairs with a binary search; slicing normalized text loses
unsupported payload formatting. Duplicate-ID repair should replace only the envelope ID
token, rather than parsing and reserializing an unavailable plugin payload.

Browser fixture readiness must include completion of fixture initialization. A visible first
editor does not prove later sessions initialized; a missing required block-ID factory can
throw after the first view appears. Typecheck fixtures before running their browser cases.

Markdown browser screenshots use `test.info().outputPath()` so each project and case writes
its own artifacts. Repeated Windows runs could fail with an `UNKNOWN` file-open error while
overwriting shared tracked PNGs even when their attributes and ACL allowed writes. Per-test
output also keeps diagnostics from changing the repository's committed screenshots.

## Form drafts and retained Markdown source

Form field parsing and full schema validation serve different purposes. Saving an empty
required answer must not invoke a schema transform or write defaults. Preserve untouched
authored keys, encode only edited controls, and return transformed values only from explicit
validation. A plugin draft must return the exact prepared command from its scoped host;
wrapping that command breaks the host's command-identity check.

Retained source must travel with provider snapshots to survive undo. Keep a copy on the
first body block as well as front matter so deleting metadata does not normalize an untouched
body. Exclude runtime media IDs when comparing body projections: mounting an image allocates
an ID without editing authored content. Strip retention metadata when serializing a clipboard
fragment, or a copied block may acquire the document BOM or unrelated source.

Empty YAML front matter has adjacent opening and closing delimiter lines. A splitter that
requires another newline between them misclassifies the prefix. Test empty metadata,
metadata without a final newline, CRLF, BOM/blank prefixes, and duplicate plugin ID repairs.
Source retention must include those repairs or saving restores duplicate IDs that the parser
already fixed in its projected blocks.

### Optional schema adapters

nstructjs 0.8.12 exposes parsed fields through `manager.get_struct(name)` and numeric type
identifiers through `parser.StructEnum`. Its JSON reader constructs classes and can apply
migrations, so schema-only forms should inspect metadata without invoking readers. Optional
values accept null as well as absence. General JSON integer validation does not enforce every
binary type's range; the form adapter must state its numeric boundary policy explicitly.
The package ships type declarations for its internal modules without corresponding standalone
JavaScript files. Derive descriptor types from `NStructInterface` and use the public runtime
exports instead of importing a nonexistent internal JavaScript module.

Struct helper tokens extend to the end of their line. Put fixture fields and the closing
brace on separate lines when checking helper diagnostics; otherwise a parser failure can hide
the adapter behavior being tested. The YAML codec in tests/support/richtext/form_yaml.ts
expects complete front-matter separators, even in isolated projection tests.

Schema migration must settle drafts before capturing its source snapshot. A document operation
can replace the schema and answers together, but the application must also invalidate views
when undo or redo restores a different schema. Compare schema descriptions rather than all
answer values so ordinary field edits preserve mounted controls and focus.

### External widget resources

Keep external form drafts registered with the session, but refuse their save preparation.
A document save barrier must never call a remote write. A form submission carries its
resource version and, when fetched separately, its schema version; adopting a conflict's
new version would permit a stale retry to overwrite current values.

Guard the validation phase as well as the transport phase against repeated submissions.
Two click handlers can await validation together before either sets a transport-busy flag.
A handler that returns from the second validation must not clear the first request's busy
state in `finally`. The external view uses a separate validation guard and tests rapid clicks.

Cancellation should race the transport promise so a service that ignores `AbortSignal` cannot
hold the view indefinitely. Remove abort listeners when cancellation settles, reject late data
by record and generation, and keep detached drafts discardable even if disposal interrupted a
pending request. An aborted remote write can already have committed; show its uncertain outcome
and require host-side version/idempotency handling rather than replaying it through undo.

A failed schema refresh must disable the previously loaded form. Keeping its old fields visible
is useful for diagnosis, but they cannot remain writable against an unsupported newer schema.
Likewise, an offline document snapshot is readable data, not a fresh external write baseline.

### Inline widget source and caret boundaries

Tokenize reserved inline syntax before Markdown unescapes text. Searching decoded text can
activate an escaped token or associate it with a later identical source occurrence. Use a raw
micromark token with source positions, and test escaped braces and character references beside
an active token. Adjacent code spans merge at their backticks; braced hexadecimal tokens avoid
that boundary problem without inserting document characters.

An inline widget exits to its atom offset, not its containing block's edge. Backward Tab enters
the last focusable control; a test expecting the first input would incorrectly report a focus
failure. Both directions need assertions over document positions and control focus.

## Menus: submenus that close on the way to them

A parent menu holds the hover on an open submenu's row while the pointer is inside a
triangle toward the submenu (`scripts/menu/menu_aim.ts`). Set
`window.DEBUG.drawMenuTri = true` to draw it. A triangle hidden behind the menu means the
overlay's z-index was lowered: menus float inside popups at `ZIndexes.popup`, not
`ZIndexes.menu`.

## Building many sliders at once is slow

Profile the build with the DevTools Performance panel or a CDP `Profiler` session. Forced
layout shows up as `getBoundingClientRect` or `offsetHeight` self time under a widget's
`_redraw`. A redraw that reads layout costs one synchronous layout per widget, because the
style writes in between invalidate it each time.

`NumSlider._redraw` used to call `overArrow` on every redraw, and `overArrow` reads the
slider's bounding rect. `_redraw` needs that result to pick the arrow colors on hover and
the pressed state, but every pointer event already passes through `setMpos`, which caches
it in `_last_overarrow`. `_redraw` now reads that cache. A slider is also redrawn about 15
times while its container builds, so a read that looks cheap in one redraw is multiplied
by that.

`tests/numslider_arrows.test.ts` covers both halves: the arrow hover highlight, and that
`_redraw` doesn't call `getBoundingClientRect`.

## Vector inputs of a node are back at their defaults after a load

- **Symptom.** A node's vec2, vec3, vec4, quat or matrix inputs hold the definition's defaults
  after a file load, an undo that restores a snapshot, or `copyGraph`. Float inputs and the
  node's `props` keep their values, and the saved bytes are correct.
- **Cause.** `Node._loadSockets` read the value, let the definition's `defaultProp` overwrite
  the property with `copyTo`, and wrote the value back. `getValue` on these properties returns
  the property's own object, and their `copyTo` loads into that object, so the value written
  back was already the default.
- **Fix.** The value is read from a copy of the property.
- **How to tell.** `prop.getValue() === prop.data` is true for every such property. Code that
  keeps a value across `copyTo` has to copy the value first. The `keeps its value on load`
  tests in `tests/graph_node.test.ts` cover each type.

## An idle node editor keeps syncing its graph

- **Symptom.** A node editor with many nodes uses a lot of CPU while nothing happens, and panning
  and slider drags stutter. `syncGraph` shows up in an idle CPU profile.
- **Cause.** `DataPathWatcher.check` compared the stored snapshot with the live value. A graph's
  `[CreateSnapshot]` returns an array, which is never equal to the graph, so every poll called
  back.
- **Fix.** A new snapshot is compared with the stored one. An object that was replaced counts as a
  change too.
- **How to tell.** Wrap the watcher's callback and count calls while idle. The test "a view resyncs
  when the graph's structure changed" in `tests/nodeeditor_view.test.ts` does that. A snapshot now
  has to hold everything its watchers react to. If a view stops following a change, look in
  `Node.structureSnapshot` first.

## Panning a page with many canvases is slow

- **Symptom.** A trace shows nearly the whole frame in `Layerize`, under
  `PaintArtifactCompositor::Update`, with little script time.
- **Cause.** Chromium gives each accelerated 2D canvas a compositor layer, and what overlaps one
  gets a layer too. 1,000 sliders made 1,890 layers.
- **Fix.** Small widgets get their context from `widgetContext2D`, which asks for a software
  canvas.
- **How to tell.** Count the layers of `LayerTree.layerTreeDidChange`, and ask
  `LayerTree.compositingReasons` about one of them. Reload the page before each variant: after a
  while the page can become fast by itself, which makes every variant look like a fix.

## A copied node editor's group designer refuses every edit

- **Symptom.** After an area with a `NodeEditor` is split while a definition is open, the copy's
  designer adds and removes no sockets. The original works.
- **Cause.** `copy()` gives the new editor its graph and level before `init`. `init` built the
  designer before the view was initialized, so the designer held no context, and nothing built it
  again.
- **Fix.** `init` builds the designer after `view.checkInit()` (PR #24).
- **How to tell.** Use the copy, not the original. A host's fields on the view (`delegate`,
  `nodeItems`, `socketTypes`, `lazyEditors`) have to be set before `super.init()` for the same
  reason, since `copy()` doesn't carry them. The last test in `tests/nodeeditor_menu_hooks.test.ts`
  covers both.

## A refused Delete drops the redo steps

- **Symptom.** After an undo, pressing Delete or Shift+D on nodes that are all refused leaves the
  graph as it was, but redo does nothing.
- **Cause.** `ToolOpDelegate.undoStepEnd` ran the gesture's macro even when it held no tools. An
  empty macro is still an undo entry, and adding one drops the redo entries.
- **Fix.** `undoStepEnd` skips an empty macro (PR #24).
- **How to tell.** Compare `toolstack.length` and `toolstack.cur` before and after the gesture.
  `tests/nodeeditor_proxies.test.ts` does that.

## The node editor stops taking input after a failed delete

- **Symptom.** After a Delete, the editor ignores every key and click.
- **Cause.** The input lock (`AsyncGateHandler`, then an op) is held during a gesture's undo step.
  When `undoStepEnd` threw, the `finally` block stopped before the lock was released. A delegate whose check accepts an edit that
  the op's `canRun` refuses makes `undoStepEnd` throw, since the macro's `canRun` refuses it whole.
- **Fix.** The lock always ends, and the gesture's promise rejects with that error (PR #24).
- **How to tell.** `modalstack` in `simple_events.ts` stays non-empty after the gesture. The last test in
  `tests/nodeeditor_proxies.test.ts` covers it.

## An enum dropdown lists numbers, and picking an entry stores its name

- **Symptom.** A dropdown for a numeric TypeScript `enum` lists "0" and "1" next to the real
  names. Picking an entry can store the member's name, a string, in place of its number.
- **Cause.** `enum Mode { A = 0 }` compiles to `{ A: 0, "0": "A" }`. `EnumProperty` took every
  entry as a value, so `"0"` became one whose value is `"A"`.
- **Fix.** `stripEnumReverseMapping` (path-controller) leaves the reverse entries out, and the enum
  and flag properties apply it to what they are given.
- **How to tell.** Look at `prop.enum.values` of the path: a key that is a number with a string value
  is a reverse entry. `tests/toolprop_enum_reverse.test.ts` covers the property and the dropdown.

## The first ESLint run in a fresh worktree fails with "Unexpected end of JSON input"

- **Symptom.** `pnpm run lint:eslint:check` in a new worktree prints
  `[quickbundle] building module (one time only)` twice, then `Unexpected end of JSON input`,
  and exits 1 with no finding listed. Every file reports "0 with errors".
- **Cause.** `eslint.config.js` bundles `typescript-eslint` and `eslint/config` through
  `@pathtx/eslint-dispatcher`'s quickbundle cache. On the first run both builds start at once,
  and one reads the other's half-written cache.
- **Fix.** Run it again. The cache is complete after the first run, and later runs pass.
- **What it is not.** The `pathux/valid-datapath` catalogue. A missing `generated/` makes that
  rule a no-op, so `gen:paths` is not needed for lint to pass.

## A test that starts a simple app fails inside happy-dom

- **Symptom.** `AppState.start()` in a vitest file throws `Cannot read properties of null
(reading 'translate')` from `initSplineTemplates`. With spline templates off, it throws
  `sheet.rules is not iterable` from `Screen.update_intern` instead.
- **Cause.** happy-dom has no 2D canvas, so `getContext("2d")` answers null, and its
  `CSSStyleSheet` has no `rules`. A whole screen needs both.
- **What to do.** Test the app state, the data API and the file format without a screen:
  `saveFileSync` and `loadFileSync` take `doScreen: false`. Check anything that needs the
  screen in a real browser, through Playwright or `pnpm cdp`.

## A widget built with `UIBase.createElement` has none of its methods

- **Symptom.** The app stops at start-up with `TypeError: view.getDefault is not a function`.
  The element exists in the DOM under its tag name, but it is a plain `HTMLElement`.
- **Cause.** The module that defines and registers the widget class was imported only for its
  type. TypeScript and esbuild drop an import whose names are used only as types, so the module
  never ran and the tag was never registered. `createElement` then made an unknown element.
- **Fix.** Import the module for its side effect as well: `import "./canvas_view";` next to
  `import type { CanvasView } from "./canvas_view";`.
- **How to tell.** `customElements.get("<tag>")` is undefined in the running page.
- **In a test** the same slip reads `TypeError: bar.addTab is not a function`, when the test
  imports the widget's class only to cast `createElement`'s result.

## A value saved and loaded comes back slightly different

- **Symptom.** A round-trip test finds `0.15` saved and `0.15000000596046448` loaded.
- **Also.** A check of a loaded value with `===` fails, such as one for whether a field still has its
  default. It fails only for a binary file, since JSON holds every digit.
- **Cause.** nstructjs's `float` is 32 bits wide. A number a person types rarely fits in one.
- **Fix.** Declare the field `double` in the `STRUCT` for any value a person sets by number.
  `float` is fine for values that are already approximate, such as pixel positions.

## An app's icon sheet draws nothing

- **Symptom.** Every icon button is blank, the library's own icons included, and
  `window.iconsheet.naturalWidth` is 0 although the image is `complete`.
- **Cause.** The composed SVG sheet does not parse. One cause seen: an attribute written twice on
  one element, such as `stroke-width` from a shared attribute string and again by hand.
- **How to tell.** Decode the image's data URL and parse it with an XML parser. A browser gives
  no error for an SVG image that fails to load.

## A vitest test of pixel arrays times out

- **Symptom.** A test that compares a document's pixels with `toEqual` takes 20 seconds and
  times out, though the code under test runs in milliseconds.
- **Cause.** `toEqual` walks a typed array element by element and builds a diff as it goes. A
  1024 × 768 layer holds 3 MB.
- **Fix.** Compare with a loop that stops at the first difference, and assert on its boolean.

## A gesture does not start in vitest

- **Symptom.** In a unit test, `execTool` of an op with a `ToolHandler` rejects, and
  `toolstack.gestureOf(op)` is undefined.
- **Cause.** The handler's `start` takes the input, which locks the active area through a class the
  screen module registers. Without a screen that class is undefined, so `start` throws.
- **Fix.** Call `_setModalAreaClass({ lock() {}, unlock() {} })` from
  scripts/path-controller/util/simple_events.ts before the test starts a gesture.

## A tab bar in a test turns vertical after its first redraw

- **Symptom.** A test hovers a point to the right of every tab, and the highlight still lands on
  a tab.
- **Cause.** `TabBar.updatePos` sets `horiz` from the `bar_pos` attribute on every forced update.
  A bar built alone has no attribute, so the first redraw makes it vertical, and the hit test
  then compares `y` instead of `x`. A `TabContainer` always sets the attribute.
- **Fix.** Give a bar built in a test `bar.setAttribute("bar_pos", "top")` before using it.

## `ToolRefusedError is not a constructor` in a test

- **Symptom.** A test that builds `new ToolRefusedError(...)` throws `TypeError: ToolRefusedError
is not a constructor`.
- **Cause.** The test imported it from scripts/path-controller/toolsys/toolstack.ts, which imports
  the class but does not export it. The import is `undefined` at run time, and `tests/` is not
  type-checked, so nothing flagged it. `expect(...).rejects.toThrow(undefined)` passes on any
  error, so an assertion written that way checked nothing.
- **Fix.** Import it from scripts/path-controller/toolsys/toolop.ts, or from `path.ux` in app code.

## NW.js or Electron runs an old build after a rebuild

- **Symptom.** `pnpm nwjs --app=paint --port=9333` returns at once, and the app on that port
  behaves like a build from hours ago: a refusal the source no longer has, for example.
- **Cause.** An instance launched earlier on the same port is still running. The new launch hands
  off to it and exits, and CDP reaches the old instance.
- **Fix.** List `nw.exe` and `electron.exe` with `Get-CimInstance Win32_Process`, stop the one
  whose command line names this checkout and has no `--type=` argument, and launch again.

## A Shift-click from Playwright arrives without Shift

- **Symptom.** `page.mouse.click(x, y, { modifiers: ["Shift"] })` selects as a plain click would.
- **Cause.** `page.mouse.click` has no `modifiers` option, and ignores it silently. Only a
  locator's `click` takes one.
- **Fix.** Hold the key around the click: `keyboard.down("Shift")`, `mouse.click`,
  `keyboard.up("Shift")`.

## A Playwright spec cannot find an editor with `document.querySelector`

- **Symptom.** `document.querySelector("paint-canvas-editor-x")` returns `null` in a spec,
  though the editor is on screen.
- **Cause.** Every area sits inside the screen's shadow root, which `querySelector` does not
  enter. A locator pierces open shadow roots; `page.evaluate` code does not.
- **Fix.** Reach the editor through the app: `C.screen.sareas.map((s) => s.area)`, and match
  its `constructor.define().areaname`. A search for an element inside it must walk the editor's
  own `shadowRoot` first, then each child's.

## A canvas drag in a spec lands a few pixels off after a mode change

- **Symptom.** Right after a mode switch, a drag computed with `docToPage` lands about 8 CSS
  pixels from where it was aimed, and only on some runs.
- **Cause.** Rebuilding an area's whole header with `makeHeader` leaves the new header without
  height until its widgets are laid out, a frame or more later. The view below it moves up and
  back for about 140 ms. A person sees the same jump.
- **Fix.** Keep the header, and rebuild only a sub-row holding what changes. A header rebuilt
  with `makeHeader` after the area's first `setCSS` also lacks its `AreaHeaderBG` fill until the
  next theme change, since the row sets it in a `setCSSAfter` callback.

## A rebuilt Properties tab flashes unstyled widgets

- **Symptom.** For a frame or two after a tab is cleared and built again, its widgets show raw:
  a large letter where a check box goes, and "error" beside a colour swatch.
- **Cause.** Widgets built by `Container.prop` finish their set-up on their first update.
- **Fix.** Build the widgets once and point them elsewhere with
  `widget.setAttribute("datapath", path)`; the widget watches its new path on its next update.
  Build them against a path that resolves, since a widget takes its label from the first
  resolve.

## A toolpath with commas between arguments does not parse

- **Symptom.** `api.execTool(ctx, "shape.add(type=0, x1=100)")` throws `Parse error at line 1:
Expected ID, not COMMA`.
- **Cause.** Toolpath arguments are separated by spaces.
- **Fix.** Write `shape.add(type=0 x1=100)`.

## A binary file opened under NW.js loads as JSON

- **Symptom.** Opening a `.pxpaint` file in NW.js leaves the document as it was, and the console
  warns `nstructjs.readJSON: Missing field magic in struct simple.FileHeader`.
- **Cause.** NW.js runs Node in a separate JavaScript realm. `fs.readFileSync(p).buffer` is
  Node's `ArrayBuffer`, and `data instanceof ArrayBuffer` is false for it in the page, so the
  loader did not see bytes and parsed the file as JSON. `ArrayBuffer.isView` works across
  realms; `instanceof` does not.
- **Fix.** Copy the bytes into the page's own `ArrayBuffer` (`new Uint8Array(n).set(buf)`), or
  test with `Object.prototype.toString.call(data) === "[object ArrayBuffer]"`.

## A file chosen through CDP has no path under NW.js

- **Symptom.** Playwright's `fileChooser.setFiles(path)` answers an NW.js file dialog, and the
  app then fails to read or write the file.
- **Cause.** NW.js fills in `File.path` only for a file picked in its own dialog. A file set
  through CDP has an empty `path`, and the NW.js platform reads and writes by that path.
- **Fix.** Stand in for the dialog itself. buildtools/paint-desktop-files.mjs answers the file
  input's `click` with a file object whose `path` is set, and dispatches `change`.

## A menu row shows no hotkey for a command the screen binds

- **Symptom.** Ctrl+S saves, but the File menu's Save row shows no key.
- **Cause.** `getToolPathHotkey` searched the areas' keymaps and then the api's, never the
  screen's, once the screen had areas. Fixed in the library (section 9 of the paint app plan).
- **Check.** playwright/paint/menus.spec.ts compares every menu row with every live keymap.

## A class name read in a running app is not the source's

- **Symptom.** `layer.constructor.name === "VectorLayer"` is false in a built app, though it holds
  in a vitest test.
- **Cause.** esbuild renames classes when it bundles them (`_VectorLayer`, for one).
- **Fix.** Tell objects apart by a field they carry, such as a vector layer's `shapes`.

## A measured size in a happy-dom test is zero or ignores the style

- **Symptom.** `getComputedStyle(el).width` is empty and the measured size ignores padding, so a
  size read in the widget comes out wrong only in a unit test.
- **Cause.** happy-dom computes styles only for an element attached to the document.
- **Fix.** Append the widget to `document.body` before measuring it, and remove it afterwards.

## A hotkey bound to Meta never runs

- **Symptom.** A `HotKey` whose modifiers include `"meta"` does nothing when the key is pressed
  with Meta (Command on a Mac, the Windows key elsewhere).
- **Cause.** `KeyMap.handle` put two names in the set of held modifiers for the one key, `"meta"`
  and `"command"`. A binding runs only when it names as many modifiers as are held, and a binding
  names Meta once.
- **Fix.** `handle` holds one name for Meta, and reads `"command"` in a binding as `"meta"`
  (path-controller).
- **How to tell.** `tests/keymapMeta.test.ts` covers Meta alone, Meta with Shift and the older
  name.

## A refused menu row reads as enabled in its meta record

- **Symptom.** `getMeta(row, StdUXMeta).enabled` is true and `.refusal` is undefined for a
  tool-path menu row that is drawn greyed out with a reason.
- **Cause.** A menu row kept its state only in `_disabled` and `_refusalReason`. `StdUXMeta` reads
  an owner's `disabled` and `refusalReason`, found neither, and answered from its own empty buffer.
- **Fix.** `Menu.addItem` defines `disabled` and `refusalReason` on each row as accessors over the
  two underscore fields. A write through either one repaints the row.
- **How to tell.** `tests/menuRowMeta.test.ts` compares the record with the row after `canRun`
  refuses, after `setItemDisabled` and after a write through the record.

## Two editors share an area id after a file is opened

- **Symptom.** A list keyed by `Area._area_id`, such as the paint app's `canvases[id]`,
  resolves an id to the wrong editor, or two editors on one screen carry the same id.
- **Cause.** A new area takes its id from `contextWrangler.idgen++`. A loaded area takes the
  id its file saved, through `Area.loadData` (from `saved_uidata`) or `Area.loadJSON`, and
  neither moved the generator. A file saved late in a long session holds ids the fresh
  session has not reached yet, so the next split hands one of them out again.
- **Fix.** Both restore through `Area._restoreAreaId`, which moves `idgen` past the restored id.
- **How to tell.** `tests/areaIdRestore.test.ts` restores an id ahead of the generator and
  makes new areas until the generator passes it.

## A Playwright spec in a worktree passes or fails against another checkout's build

- **Symptom.** A spec run from one worktree gives a result that does not match its code. Seen
  2026-12-05, when a spec passed in a worktree that had no `paint/dist` at all.
- **Cause.** `playwright.config.ts` reuses a server that already listens on `PLAYWRIGHT_PORT`.
  A server left running by an earlier run keeps serving the checkout it was started in, so a
  run from a second worktree on the same port loads the first worktree's build.
- **Fix.** Give each worktree its own port, and stop a server whose parent process has gone.
- **How to tell.** Before a run, `Get-NetTCPConnection -State Listen | ? LocalPort -eq <port>`
  shows whether a server is there. Compare the hash of
  `http://localhost:<port>/paint/dist/app.js` with each worktree's file to see which checkout
  it serves.

## A spec counts an editor's controls from before a mode change

- **Symptom.** `uxmodel_schema.spec.ts` failed about one run in eight at "shape mode": the
  Properties editor and the canvas header still showed the paint mode's controls. It failed on
  `master` as often.
- **Cause.** The screen updates its editors from a 150 ms timer, as a tasklet that does 20 ms of
  widget updates per tick and yields. An editor rebuilds for a new mode only when a pass reaches
  its `update()`, and under load one pass spans several ticks. Two equal counts a fixed time
  apart can both come before that pass, so they prove nothing.
- **Fix.** `screenPasses` in `playwright/paint/app.ts` waits for whole update passes begun after
  the call. `settledControls` counts after each pass until one changes nothing, and the
  snapshots spec waits for two passes before each read.
- **How to tell.** Run the spec with `--repeat-each=40` under several workers.
- **Also.** Parallel copies of one spec share its artifact file, so a spec reads back the text it
  wrote rather than the file.

## A recorded trace has an input the session never made, or presence wrong at its start

- **Symptom.** A trace from `playwright/paint/uxmodel_recorder.spec.ts` has a `key ctrl+Control`
  input before `key ctrl+Z`, and the checker breaks `conformance.keys` on it. Or the state
  before the first input shows the controls of the mode the setup left behind.
- **Cause.** Playwright's `press("Control+z")` sends a keydown for Control before the one for
  Z, and each keydown is an input. The canvas's `on_keydown` is called with it and does not call
  `preventDefault`, so the recorder can only say it was called. The presence comes from a setup
  whose change no update pass had reached when the recorder read its first state.
- **Fix.** Expect the modifier's own input. Await `screenPasses(page)` after a setup and before
  `uxRecorder.start`.

## A recorded state before an input already shows the input's effect

- **Symptom.** A trace records an Escape that closed a menu with no menu open before it, or a
  Space release with `canvases[n].spaceDown` already false before it.
- **Cause.** A window runs its capture listeners in the order they were added. The menu wrangler
  adds its keydown listener when FrameManager loads, and the canvas adds its Space listeners when
  it starts, so both ran ahead of a recorder that added its own listeners at `start()`.
- **Fix.** Hear inputs through scripts/uxadapter/input_tap.ts, and import it on the first line of
  the page that records, before path.ux. Its listeners are added at evaluation, ahead of every
  other.

## Reading a snapshot moves `ctx.canvas`

- **Symptom.** With two canvases, a key or a View menu command after a snapshot acts on the
  canvas the snapshot read last, not the one last used.
- **Cause.** Answering an instance's commands calls `push_ctx_active`, which moves the context
  wrangler's `lasts` and `lastArea`, and `pop_ctx_active` does not move them back. UIBase's
  `pushModal` also replaces the wrangler that `findInstance()` returns.
- **Fix.** Ask through `withAreaContext` (scripts/uxadapter/area_context.ts), which saves the
  wrangler's state and restores it, and makes the earlier wrangler current again.

## A recorded key runs a command its keymap does not have

- **Symptom.** A paint spec recorded with `UXMODEL_RECORD_SPECS=1` has a `key F7` or a menu's
  `key Escape` with `command: shape.copy()` and `ran: true`, where the test ran that tool from
  code just after the key. Run three times, it is there in some runs and not in others.
- **Cause.** The recorder gave a tool to the input whose dispatch window was open, and the window
  closed on a `setTimeout(0)`. Chrome runs a DevTools task, such as the test's `page.evaluate`,
  ahead of that timer, so a tool the next line of the test started landed in the window.
- **Fix.** A tool with the route `code` belongs to the input only while the event's
  `eventPhase` is not `NONE` (scripts/uxadapter/recorder.ts, `inDispatchOf`). A posted message in
  place of the timer did not help: the evaluate came first as well.

## A paint spec presses a field and gets the wrong part of it after a widget change

- **Symptom.** After the curve widget was rebuilt from bound controls, U27 in
  playwright/paint/uxmodel_review_sessions.spec.ts recorded the radius drag as a typed value, and
  then missed the falloff press altogether. Nothing about the radius field had changed.
- **Cause.** Paint's panels pass `PackFlags.FORCE_PROP_LABELS` down to every container built
  inside them, the curve widget's included. The old widget's controls had no datapath and named
  themselves. The bound ones each gained a label wrapper, and the Degree row grew from 261 to 335
  pixels. The panel's column widened to match, so the middle of the radius field fell on its text
  box. Moving Degree to a row of its own made the widget taller, and its middle fell below the
  canvas, which the old layout had held by 1.5 pixels.
- **Fix.** The widget's body sets `PackFlags.NO_PROP_LABELS` (scripts/widgets/ui_curvewidget.ts),
  and the controls keep the old rows, so every control has the old size and position.
  tests/curveWidget.test.ts holds that no label wrapper appears inside the widget.
- **How it was found.** The stage 4 commit was checked out detached, with
  `git submodule update`, and built. A scratch spec then listed the tag, datapath and rectangle of
  every control inside `CURVE-WIDGET-X` on both builds. Restore `dist/` before
  checking the branch out again, because a build changes them.

## `window.visualViewport.addEventListener is not a function` in a unit test

- **Symptom.** Every test that starts a screen throws from `KeyboardViewport.listen`
  (scripts/screen/keyboard_viewport.ts) under vitest.
- **Cause.** happy-dom has no `visualViewport`, so path-controller's polyfill
  (util/polyfill.ts) installs one. The polyfill has the sizes and no events.
- **Fix.** Code that listens to `visualViewport` checks for `addEventListener` first and goes
  without the event when it is missing.

## A test that waits for the active area hangs with frames held

- **Symptom.** A test that holds animation frames waits forever for an area under the mouse to
  become the active one.
- **Cause.** The active area is set by a `mouseover` on the `ScreenArea`, by a split the user
  makes, for the area it adds, or now and then by the screen's own `mousemove`. Before stage 5.7
  a tab took the focus whenever its bar opened it, because `focus-on-tab-click`'s default
  `"false"` was read as true, and that focus made an area active as a side effect.
- **Where to look.** A synthetic `mousemove` dispatched on `document.elementFromPoint` lands on
  the screen's shadow host and reaches nothing inside. Find the target through the shadow
  roots and send it a `mouseover`, as playwright/paint/faults_pinned.spec.ts does.

## A row's theme colour is missing until the next css pass

- **Symptom.** On the phone layout the canvas's status line was white instead of `StatusBG`,
  while the desktop's was right. A `screen.completeSetCSS()` from the console put it right.
- **Cause.** `splitArea` copies the canvas, and the copy builds its rows in `init`, at its first
  update. A colour set through `setCSSAfter` lands only at the row's next `setCSS`, and the
  layout's one `completeSetCSS` ran before that first update. The desktop layout gets a later
  css pass from `ensureMenuBar`, which hid the order.
- **Fix.** `buildPhoneLayout` runs `completeUpdate` before `completeSetCSS`.
- **How to check.** Read `getComputedStyle` of the status row's `rowframe-x` on a fresh page.

## A bound icon check that a key or `click()` toggles keeps its old value

- **Symptom.** Enter on an `iconcheck-x`, or code calling its `click()`, draws it checked while
  the datapath keeps the old value. The tool picker's tiles, which forward a tap on their word
  to the check, showed this first.
- **Cause.** The write was in `_on_press`, which only a pointer press reaches. `click()` flipped
  `checked`, which only redraws.
- **Fix.** `click()` calls `_on_press`, so every route writes and makes its own undo step.

## An undoable write to `path == value` fails with "Expected NUM"

- **Symptom.** A check bound to `tools.mode == 1` with undo on draws checked, and the value
  stays. The console shows `Parse error at end of input: Expected NUM, not end of input`.
- **Cause.** `DataPathSetOp.create` cut the enum selector at the last `=`, which in `==` is the
  second one, and resolved `tools.mode =`. The desktop never met it: `prop()` turns undo off for
  a `noUndo` path, and the icon strips it builds inherit that.
- **Fix.** The cut steps back over a second `=` (path-controller, controller_ops.ts).

## A Playwright run on port 5060 fails every test with `ERR_UNSAFE_PORT`

- **Symptom.** Every spec fails at its first `goto` with `net::ERR_UNSAFE_PORT`, while the server
  answers on that port from Node.
- **Cause.** Chromium refuses ports it treats as belonging to other protocols, such as 5060 and
  5061 (SIP), whatever is listening.
- **Fix.** `pnpm run uxmodel` searches from 5070 and skips Chromium's blocked ports, and refuses a
  blocked `--port`.

## Killing `pnpm run uxmodel` leaves its server running

- **Symptom.** After the command is killed from Task Manager or with `Stop-Process`, the next run
  exits 3, naming a `node serv.js` that is still listening.
- **Cause.** On Windows, Node puts its children in a job object that dies with it, so Playwright
  goes too, but Playwright's webServer runs under `cmd.exe` and escapes the job.
- **Fix.** None in the command: the lock records the port, and the next run names the pid to stop.
  Ctrl-C stops everything cleanly.

## A redo does nothing after an undo that reloads the document

- **Symptom.** A tool whose undo restores a snapshot of the whole document works and undoes, but its redo
  changes nothing on screen, and nothing is logged.
- **Cause.** A redo runs with the locked context made when the tool first ran. `toLockedImpl` skipped the
  app's `saveProperty` for a property without a `_save` or `_load` method, so the context still held the
  document from before the undo.
- **Fix.** `toLockedImpl` saves every such property through `saveProperty` (path-controller, contextNew.ts).
- **How to check.** In the tool's `exec`, compare the document on `ctx` with the one on `ctx.state`. If they
  differ during a redo, the property has no saved form that is looked up again. A one-shot iterator is a
  related case: it is empty by the time of the redo unless `saveProperty` copies it.

## An app that builds declarations from path.ux fails with TS4094 or TS4058

- **Symptom.** path.ux compiles, but an app that emits `.d.ts` files from its source stops on
  `Property '_ended' of exported anonymous class type may not be private or protected`, or on a return
  type that "cannot be named".
- **Cause.** An exported function returns a class expression and has no return type of its own. The
  declaration has to spell the class out, and a type literal cannot hold a private member or a name that
  its module does not export. `TempGeometry` was one.
- **Fix.** Give the function a return type. For a mixin that is `Base & (new (...args: any[]) => Added)`,
  where `Added` lists the members it adds. Write `Added` as a type literal that uses only exported names.
  With an unexported interface in it, an app that emits declarations for a subclass of its own gets the
  error instead.
- **How to check.** `pnpm run typecheck` runs its first pass with `--declaration`, which reports both errors.

## A uxmodel spec passes alone and fails under parallel workers

- **Symptom.** `uxmodel_read_unchanged` fails 1 to 3 of 18 tests when run in parallel, and passes serially.
  A control run with the read removed fails too.
- **Cause.** The screen runs its own update passes on a timer. A pass pushes every area's context in
  turn, so `activeArea`, `lastArea` and the wrangler's `stack` move while it runs. A pass that starts between
  two fingerprints looks like a change.
- **Fix.** Pause the passes around the comparison with `pausePasses` and `resumePasses`, which finish the
  pass in progress first.
- **How to check.** Run the spec with `--repeat-each=3 --workers=12`, and again with the read made a no-op.
  If the control fails, the spec is racing something other than the code under test.

## `pop_ctx_area called in error` during a slider drag

- **Symptom.** A drag test that asserts no page errors fails about once in 30 runs under load, with
  `pop_ctx_area called in error`.
- **Cause.** Each modal handler call restored the wrangler snapshot taken at `pushModal` and left it.
  A screen pass suspended between its `push` and `pop` then found its stack empty.
- **Fix.** `pushModal` puts the live wrangler back after each call (`AreaWrangler.replaceWith`). See
  [the record](migrations/modal-wrangler-restore.md).
- **How to check.** `tests/modalWrangler.test.ts` makes a push after `pushModal`, sends a modal move and
  pops.

## `uxmodel --traces` is ended partway on a machine short of memory

- **Symptom.** The record step, which runs 551 specs, stops with the background task reported as ended
  for low memory, after about ten minutes. Two runs in a row ended the same way.
- **Cause.** Playwright starts half the cores as workers, each with its own Chromium, while vitest's pool
  runs beside them. With 16 logical cores and about 14 GB of memory, the free physical memory fell to
  about 2 GB, and the commit limit left under 500 MB.
- **Fix.** Cap both pools: `UXMODEL_WORKERS=4 VITEST_MAX_WORKERS=4 pnpm run uxmodel --traces --serial`.
  A larger fixed page file (10 GB here) raised the commit limit as well. The run then passed in 24 m 48 s.
- **How to check.** `UXMODEL_WORKERS=4 pnpm exec playwright test …` prints "Running N tests using 4
  workers".

## `util.parseArgs` in non-strict mode takes the next argument as a value

- **Symptom.** `--config --update` gave `--config` the value `--update`, where the old parser said
  `--config needs a value`.
- **Cause.** With `strict: false` Node accepts any next argument as a string option's value, whatever it
  looks like. In strict mode the same input is an error, but strict mode gives one error code for a
  missing value, a value on a flag and an unknown option, and only the message text tells them apart.
- **Fix.** The engine in `buildtools/uxmodel/options.ts` uses `tokens: true` with `strict: false`, judges
  each token against the option spec, and refuses a next argument that starts with `--`.
- **How to check.** `tests/buildtools/uxmodel/options.test.ts`, the "a value may start with one dash, and
  not with two" test.

## A closed screen or document is never garbage collected

- Hold the object in a `WeakRef`, run with `--js-flags=--expose-gc`, call `gc()` a few times with a pause
  between the calls, and check `deref()`. Growth of the process alone does not show a leak.
- Take a heap snapshot over CDP (`HeapProfiler.takeHeapSnapshot`) and follow the shortest strong path from
  the roots. `v8.writeHeapSnapshot` writes an empty file in NW.js.
- An object can have several holders, and each one alone keeps it alive. Remove one holder at a time and
  measure again. A fix that changes nothing on its own may still be needed.
- The browser console keeps every object passed to `console.log` or `console.warn` alive, with DevTools closed
  as well. The snapshot names these edges "DevTools console". Log a name or an id in place of the object.
- Class names in a snapshot of a bundle can start with `_`, and an element appears under its tag.

## Playwright says `Cannot use import statement outside a module` for a file under `scripts/`

- **Symptom.** `pnpm run uxmodel` reports "specs FAIL, exited with 1 and wrote no report". The specs log
  names `scripts/uxmodel/check.ts`, which is an ES module and has not changed.
- **Cause.** The fault is in the file that imports it. Playwright decides how to load a TypeScript file from
  the `type` of the nearest `package.json`. `paint/package.json` had none, so `paint/uxmodel/rules.ts` was
  loaded as CommonJS, and its import of `path.ux/uxmodel` failed one module further in.
- **Fix.** Give the importing folder's nearest `package.json` `"type": "module"`. `uxmodel init` writes
  `uxmodel/package.json` for this.
- **How to check.** `pnpm exec playwright test --list` loads every spec without running one.
  `PLAYWRIGHT_FORCE_ASYNC_LOADER=1` gives a clearer message, that the file "does not provide an export
  named" one it does export.

## An image in a browser test has the wrong size

- **Symptom.** The image resize test read a width of 124 where it expected 51.
- **Cause.** The image did not load. The browser then lays out the `alt` text, and its width was measured.
- **Fix.** Use an image the test supplies, such as a data URI. The test host does this with `resolveSrc`.
- **How to check.** `img.naturalWidth` is 0 for an image that did not load.

## A command acts on the wrong editor, or on a closed one, when the app is busy

- **Symptom.** `Area.getActiveArea(cls)` returns an editor that was closed. It happens in some runs only, and
  more often on a slow machine.
- **Cause.** The screen's update pass pauses after 20 ms. It used to pause with its area still pushed on
  `contextWrangler.stack`, and a `completeUpdate()` during the pause ended the pass before it popped the area.
- **Fix.** The pass pops its areas before it pauses and pushes them again when it goes on. It also pops them
  when it ends early or a widget throws.
- **How to check.** Between events, `contextWrangler.stack` is empty. `tests/updatePassContext.test.ts` pauses a
  pass inside an area by making that area's `update()` take 25 ms.

## A browser test gets slower with each tool it runs

- **Symptom.** A test that runs a tool with `page.evaluate` in a loop times out when other tests run beside it.
- **Cause.** The callback returned what `execTool` resolves to, which is the tool op. Playwright copies the
  returned value out of the page, with all of the op's undo data.
- **Fix.** End the callback with `.then(() => undefined)`.
- **How to check.** Log the time of each `page.evaluate`. It grows with the document.

## Dragging a border moves one tile and not its neighbor

- **Symptom.** After some layout change, the border between two tiles moves only one of them, or a gap opens.
- **Cause.** The screen's mesh finds a shared vert by its position, under a key made when the vert was. Code that
  moves verts without rebuilding the mesh, as `snapScreenVerts` and `moveBorder` do, leaves the keys out of date.
  The next tile to look for its corner then gets a vert of its own.
- **Fix.** End a layout operation with `commitLayout(screen, complete)` from `scripts/screen/frame/commit.ts`.
  Code outside `scripts/screen` calls `screen.regenBorders()` after it moves verts.
- **How to check.** `expectCommitted` in `tests/frameManager/commit.test.ts` compares the tiles, the verts and the
  keys. `cconst.DEBUG.screenborders` draws the mesh.

## Three specs in `playwright/uxmodel` fail in a plain Playwright run

- **Symptom.** `check.spec.ts`, `model.spec.ts` and `export.spec.ts` fail with "UXMODEL_ROOT is not set" or
  "UXMODEL_READER_PAGE is not set".
- **Cause.** They get their input from the environment that the uxmodel runner sets.
- **Fix.** None is needed. `pnpm run uxmodel` runs the ones that apply. Leave them out of a plain run with
  `--grep-invert`.

## Markdown tests about overlapping bold and italic fail after a pull

- **Symptom.** Two tests in `tests/richtext/markdown.test.ts` and the fences at lines 122 and 128 in
  `markdownSyntax.test.ts` fail. No source file has changed.
- **Cause.** `node_modules` holds an `mdast-util-to-markdown` older than the 2.2.6 in `package.json`.
- **Fix.** Run `pnpm install`.
- **How to check.** `grep '"version"' node_modules/mdast-util-to-markdown/package.json`.

## Every test passes but vitest fails with `window is not defined`

- **Symptom.** The run reports 1 unhandled error, a `ReferenceError` for `window` or `document`
  below `listOnTimeout`. It comes and goes, mostly on a loaded CI machine.
- **Cause.** Under vitest `window.setTimeout` and `window.setInterval` are Node's own, so removing
  the happy-dom window at the end of a file does not clear them. A timer that is still pending
  throws if it fires before the worker ends.
- **Fix.** Stop what the test started. `startApp` in tests/fixedLayout/app.ts stops its screens after
  each test. A file whose widgets start short timers calls `clearTimersAfterFile` from
  tests/support/fileTimers.ts. A timer that runs for the whole page has no owner that could stop it,
  so its callback stops it when there is no window.
- **How to reproduce it.** Write a vitest environment that wraps
  `builtinEnvironments["happy-dom"]` from `vitest/runtime` and waits a second at the end of its
  `teardown`. Name it as `environment` in a temporary config. Every timer left behind then fires.

## `pnpm run format` marks hundreds of files as changed on Linux

- **Symptom.** After a format run, `git status` lists some 700 files, and `git diff` shows every line of them.
- **Cause.** `.editorconfig` sets `end_of_line = crlf`, which prettier follows. Most files are committed with LF.
- **Fix.** Undo it, and format only the files you changed, with the line ends each of them has:
  `pnpm exec prettier --write --end-of-line auto <files>`.

## `barrelSurface.test.ts` fails and the migration check said "No change"

- **Symptom.** A type added to a module that `pathux.ts` reaches passes `pnpm run lint:check`, then fails the unit
  suite.
- **Cause.** The migration check reads the barrel's names from `tests/fixtures/barrel-surface.json`. It sees a
  new name only once the fixture has it, and the test is what compares the fixture with the code.
- **Fix.** Run `tests/barrelSurface.test.ts` after moving exports between modules. A name that should not be
  public is imported from its own module, which nothing in the barrel re-exports.

## A tool started from a menu row ends at once

- **Symptom.** A row that starts a screen tool closes the menu and nothing else happens. The same call works
  from a button or a hotkey.
- **Cause.** A menu row acts on `pointerdown`, so the tool is running when the release of that press arrives.
  `ScreenTool.on_pointerup` ends the tool.
- **Fix.** A tool that picks with a later press overrides `on_pointerup` to do nothing, as `SplitTool` does. One
  that needs releases ignores that of a press it did not hear, as `ToolTipViewer` does. One that may
  also start in a drag, as `AreaDragTool` may, takes the release once `ScreenTool.dragged` is set.
- **How to check.** Send the row's `pointerdown` and then `pointerup` to the window, as
  `tests/frameManager/menuTool.test.ts` does. The border menu hides the fault from a mouse, since its
  `ignoreFirstClick` makes the row act on the release.

## A widget hears `pointerdown` and `pointerup` but no `click` or `dblclick`

- **Symptom.** In Chromium a double click on a widget does nothing. The window hears both presses and releases.
- **Cause.** The element pressed left the document before its `click` was due. `regenBorders` replaces every border,
  and each screen tool that commits the layout on its release calls it.
- **Fix.** Commit only when something changed. `AreaResizeTool` commits once `dragged` is set.
- **How to check.** Keep a reference to the element before the press, and see whether it is still connected after
  the release.
