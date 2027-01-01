# path.ux

HTML5 UI library with Blender RNA-style data binding.

## File Sizes

- **Source file size:** when a source file exceeds **35 KB**, split it, using an
  intelligent subdirectory layout as needed. This does not apply to auto-generated files.

## Debugging

- Keep a running debugging guide/lessons-learned in documentation/debugging.md

## Plans

- plans live in documentation/plans
- plans should always be committed to the repo
- plans should be pressure tested with an agent with fresh context when created,
  and the pressure tested results folded back into the plan
- when executing plans the status of each stage/task/phase/wave/etc
  should be written into the plan itself and marked as completed when done.
- **DO NOT use any pre-existing 'house style' for plans**. Do not read files simply to try
  and match their prose style or structure.

### Migration records

Apps pin path.ux as a submodule, and `documentation/migrations/` tells them what changed between two
pins. [Its README](documentation/migrations/README.md) has the template.

- A commit that adds a name to the `pathux` barrel adds an entry for it to
  `documentation/migrations/additions.md`. This needs no record, and any number of plans can do it at
  once.
- A plan that makes a structural change to a consumer-visible surface opens a record in
  `documentation/migrations/` before its first such commit and closes it in its last stage. Closing the
  record is one of the plan's tracked stages. A change that fits in one commit adds its record already
  closed. These are structural changes:
  - a barrel name removed, or one that loses its value or its type meaning;
  - a file under `scripts/` deleted or renamed, or an export moved to another file;
  - a `behaviour`, `dom`, `theme` or `struct` change that consumer code can notice.
- At most one record is open at a time, so two plans that make structural changes land one after the
  other.
- The record is written from the consumer's perspective: what the change means to code that uses
  path.ux, not a summary of the diff.
- The fresh-context pressure test of a plan reads its record too, and asks whether a missing one is
  needed.
- A shim is introduced only when the alternative is an atomic change across repos, and it names the
  record that removes it.
- `pnpm run lint:check` fails on a barrel name or a file under `scripts/` that is gone with no record,
  and on a new barrel name with no entry. It cannot see an export that moved between two files, or a
  `behaviour`, `dom`, `theme` or `struct` change, so the author decides those.
- Run `pnpm run lint:check` before committing, not only after. It checks the working tree, and a removal
  is easy to undo at that point.

## ToDos

- A todos list lives in `todos.md` and is committed to the repo. Check items off
  as they are completed.

## Comments

Comments are prose, so the Prose rules below govern them as well. The rules in this section
are the ones that apply only to code.

- **Inline notes and doc comments are punctuated differently.** An inline `//` note is a
  fragment with no terminal period; a `/** … */` doc comment is a punctuated sentence. One
  line each, unless the fact genuinely needs two.
- **Non-doc comments use `//`.** Doc comments use proper `/** … */` brackets. Don't use
  `/* … */` for ordinary inline commentary.
- **Non-doc comments are at most 3 lines.** A longer block comment is allowed sparingly —
  budget roughly one per 500 lines of a file — for genuinely load-bearing context that
  can't be stated in three lines.
- **Doc comments stay reasonably concise.** Say what the thing is and any non-obvious
  contract; don't restate the signature or narrate the implementation.
- **Temporary comments are marked `CLAUDENOTE:`.** Any scratch/working comment Claude
  writes gets that prefix, and all of them must be removed before the final commit of a
  plan (or at the end of the plan, whichever comes first).

### Prose

See ['documentation/proseStyle.md'](documentation/proseStyle.md).

## Build

This project uses pnpm as its package manager. Use `pnpm` (and `pnpm run …`)
rather than `npm`.

```bash
pnpm run build             # esbuild → dist/pathux.js, paint/dist/app.js
pnpm run typecheck         # the library, path-controller alone, paint/, buildtools/uxmodel/, uxconsumer/, showcase/
pnpm run test              # vitest
pnpm run format            # prettier --write
pnpm run format:check      # prettier --check
pnpm run lint:eslint       # pnpm exec @pathtx/eslint-dispatcher --fix
pnpm run lint:eslint:check # pnpm exec @pathtx/eslint-dispatcher
pnpm run lint:prose        # commentlint prose style linter
pnpm run lint:migrations   # checks documentation/migrations/ against the git history
pnpm run lint              # lint:eslint, lint:prose, then lint:migrations
pnpm run lint:check        # lint:eslint:check, lint:prose, then lint:migrations
pnpm run uxmodel           # the UX model checker's gate: build, specs on both projects, unit tests
pnpm run uxmodel --update  # rewrite stale views, then read the diff
pnpm run uxmodel --traces  # the rule run over recorded traces, about 25 minutes at 4 workers
pnpm run uxmodel:init      # init: write the files an app needs to use the checker
pnpm run uxmodel:fixture   # the notes fixture's gate (uxconsumer/), run through the same runner
```

The runner is `node buildtools/uxmodel/main.ts [command] [options]`, and `pnpm run uxmodel` is that
with no command, which is `run`. The commands are `run` (the default), `init`, `export`, `check` and
`help [command]`; a command's options come after its word, and `--help` lists them. `export` saves
the model a running app describes and `check` holds that file to the app's rules with no browser,
for an app whose config names a `reader`. Paint's has none.

`pnpm run uxmodel` runs on every commit to paint and takes about five and a half minutes. An agent
gives it a 600000 ms timeout, and runs `--traces` in the background. On a machine short of memory,
`UXMODEL_WORKERS=4` caps Playwright's workers and `VITEST_MAX_WORKERS=4` caps vitest's, and both
are needed for `--traces` to finish. See
[documentation/uxmodel/running.md](documentation/uxmodel/running.md).

`format` and `format:check` cover `{scripts,paint}/**/*.{ts,js}`, `tests/support/` and
`playwright/host/` plus the markdown in
`documentation/`, `specs/` and the repo root — so a doc is formatted like any other file.
`pnpm run markdown-toc` hands its files back to prettier at the end, since `markdown-toc`
writes `*` bullets and prettier writes `-`; run either one and the tree stays clean.

Use `tsgo` to typecheck instead of `tsc`, e.g.
`pnpm exec tsgo --noEmit`.

That bare command is less than the first pass of `pnpm run typecheck`, which adds `--declaration`.
The flag reports an exported type that cannot be written to a `.d.ts` file, which breaks an app that
builds declarations from path.ux. The script also runs `tsgo --noEmit -p paint/tsconfig.json`. paint
imports only `path.ux` and `path.ux/uxadapter`, the way a consumer does, so it is the only thing that
type-checks the public surface — run the full script before calling a change green.

The path-controller pass reads the submodule with its own `tsconfig.json`. Nothing under
`scripts/path-controller/` may import a file outside it, and `tests/buildtools/pathControllerImports.test.ts`
checks that. What path.ux adds to a submodule type is merged in from path.ux, as
`scripts/core/context_base.ts` merges `screen` into `ContextLike`.

Run `pnpm run test:tracked` before committing a change to `scripts/path-controller/toolsys/`,
to `scripts/path-controller/controller/pathwatch.ts`, or to widget code that runs tools. It runs
the unit suite with tool-activity tracking on; see
[documentation/toolsystem.md](documentation/toolsystem.md) § Watching the tool system.

## Running paint (NW.js / Electron)

`pnpm nwjs` and `pnpm electron` launch the `paint/` app in NW.js (SDK
flavor, from the `nw` devDependency) or Electron respectively, with the
Chrome DevTools Protocol enabled on port 9222 (override with `--port=<n>`).
Both build `paint/dist/app.js` first if missing. `pnpm nwjs` also opens the
DevTools window automatically (pass `--no-devtools` to suppress it). Pass
`--app=<folder>` to launch another app folder.

`paint/package.json` doubles as the NW.js manifest: its `main` is
`nwjs_app.html`, which sets `window.haveNwjs` so the app picks the NW.js
platform backend (`scripts/platforms/nwjs/`). Electron ignores that field —
`pnpm electron` runs `paint/electron_app.cjs` directly, whose `electron_app.html`
sets `window.haveElectron`. Its `"type": "module"` is for Playwright, which loads paint's
rules from there and cannot load `path.ux/uxmodel` from a file it reads as CommonJS.

Drive the running app (either runtime) over CDP with `pnpm cdp` (each
invocation connects, acts, and disconnects; the app keeps running):

```bash
pnpm cdp pages                  # list debuggable pages
pnpm cdp eval "document.title"  # evaluate JS in the app page
pnpm cdp screenshot shot.png    # capture the window
pnpm cdp click 100 200          # click at viewport coordinates
pnpm cdp key Enter              # press a key (Playwright key names)
```

Screenshots are captured at the window's `devicePixelRatio` (often 1.25 on
Windows) while `click` takes CSS-pixel coordinates. Divide screenshot pixel
positions by `devicePixelRatio` before clicking.

For richer automation, import `connectApp()` from `buildtools/cdp.mjs`
in a Node script: it returns `{ browser, page }` where `page` is a Playwright
`Page` connected over CDP; `browser.close()` only disconnects.

The NW.js and Electron binaries are downloaded by their packages' postinstall
scripts (allowed via `pnpm.onlyBuiltDependencies`). If a launcher reports a
missing binary, run `pnpm rebuild nw` / `pnpm rebuild electron`.

## Vector classes

By design vectors do not have a simple index signature.
Instead, indices up to LEN type to number, while indices above
LEN type to number | undefined.

This is to prevent mixing of incompatible vectors.

This can create problems with iteration, for example:

```ts
let v = new Vector3();
for (let i = 0; i < 3; i++) {
  // will not work
  v[i] = i;
  // will work
  v[i] = i as Number3;
}

//alternative with IndexRange:
for (const i of IndexRange(3)) {
  v[i] = i;
}
```

## Project Structure

`scripts/` — main source (TypeScript, converting from JS)
`scripts/path-controller/` — git submodule (data binding, tool system, math)
`scripts/core/` — UIBase, Container, theme, animation
`scripts/core/base/` — the UIBase implementation, split by concern (DOM, css, datapath, theme, savedata, …)
`scripts/widgets/` — UI widget classes (extend UIBase)
`scripts/screen/` — FrameManager, ScreenArea, area management, dock panels
`scripts/menu/` — Menu, DropBox and the menu wrangler
`scripts/graph/` — node-graph data model and the node editor
`scripts/gallery/` — asset gallery and the thumbnail cache
`scripts/xmlpage/` — the xmlpage template builder
`scripts/jsx/` — the JSX front end that serializes to xmlpage
`scripts/platforms/` — platform abstraction (web, electron, nwjs)
`scripts/simple/` — simple app framework
`documentation/` — documentation source (markdown)
`dist/` — built output
`generated/` — auto-generated catalogs: data paths (`pnpm run gen:paths`) and theme keys (`pnpm run gen:themes`)

## Data API paths

See [documentation/controller.md](documentation/controller.md) for the datapath
controller overview: how model classes are wrapped (`DataAPI` / `DataStruct` /
`DataPath`), how the UI references values by path, and how to look up structs by
name (`getStructByName`).

**A `DataAPI` owns every struct it maps.** Two APIs that map the same class get one
struct each and neither can reach the other's, so each api must run its own
`defineGraphAPI` / `buildToolSysAPI` / `defineAPI` for everything it will resolve. An api
that skips one gets a `DataPathError` naming the class, recorded on `lastResolveError`,
and the path answers `undefined` — a bound widget disables rather than reading another
api's data. `getStructByName` is per api for the same reason. Structs are shared only
within one api, by passing a name it already registered. Full rule:
[documentation/controller.md](documentation/controller.md) § Who Owns a DataStruct.

See [documentation/container.md](documentation/container.md) for how `Container` binds those
paths. Note: many pathux widgets will modify the data model through an undoable
DataPathSetOp unless you explicitly disable this.

Valid `path` strings for `container.prop("...")`, related widget methods, and
`<prop path="...">` xmlpage tags are catalogued in `generated/paint/API_PATHS.md`
(human/LLM-readable) and `generated/paint/api-paths.json` (machine-readable), with each
path's type, UI name, range, unit, and enum items. `generated/paint/datapaths.ts` exports
a `KnownDataPath` union of the valid non-indexed paths, plus an
`IndexedDataPathRegistry` holding the `foo[n].bar` ones that a data-path prefix
needs. Regenerate after changing any `api_define` with `pnpm run gen:paths`
(walks paint's `defineAPI()` in `paint/core/api_define.ts`).

### Data-path prefixes

A container built under a prefix declares it with `withDataPrefix<Prefix>()`,
which lands the literal in `Container`'s third type parameter and its phantom
`__dataPathPrefix` property. The `pathux/valid-datapath` ESLint rule reads that
tag off the receiver's type and checks prefix + path exactly, instead of falling
back to suffix matching. See
[documentation/container.md](documentation/container.md) § Path prefixes.

The prefix earns its keep at lint time, not in the editor. `prop` and the other
path methods are typed `PathsUnderPrefix<Prefix>`, but that resolves to `string`
unless something augments the `DataPathRegistry` seam, and an app large enough to
want the checking is the one whose compiler the generated union chokes — so no
consumer augments it. Read the type parameter as what feeds the lint rule; do not
expect completions from it.

**TODO: the prefix parameter dies at every child container.** `row()`, `col()`,
`panel()`, `twocol()` and `table()` return `RowFrame` / `ColumnFrame` /
`PanelFrame` / `TwoColumnFrame` / `TableFrame`, none of which take a `DataPrefix`
type parameter, so `con.row().prop("size")` drops back to loose suffix
validation — even though `_container_inherit` does copy `dataPrefix` to the child
at runtime, making the type wrong rather than merely absent. Migrating means
adding `DataPrefix extends string = ""` to those five classes, threading it
through their impls in `core/utils/container_layout.ts`, and returning
`RowFrame<CTX, SELF, DataPrefix>` (and so on) from the `Container` methods that
build them. Until that lands, call `withDataPrefix` again on the child.

## Datapath updates (push + coalesced)

Widgets subscribe to their datapaths instead of re-reading them per frame; the
old per-widget `updateDataPath()` protocol is removed. The runtime lives in
`scripts/path-controller/controller/pathwatch.ts`.

**Widget protocol** (both overridable on `UIBase`):

- `watchPath()` — declare bindings once by calling
  `this.addPathWatch(pathOrAttr, opts?)` (idempotent per path; the base
  implementation watches the `datapath` attribute when present). Runs
  automatically from `update()` once `ctx` exists, and re-runs when the
  `datapath` attribute changes. `opts.onChange` routes a binding somewhere
  other than `updateFromPath` (multi-path widgets).
- `updateFromPath(value, info)` — the reaction, called only when the value
  actually changed. `info = { resolved, path, prop, source }`;
  `info.resolved === false` replaces the old `val === undefined →
internalDisabled` check. The watcher owns read + snapshot + prop-aware
  compare (including in-place vector mutation), so do **not** re-diff, but a
  widget-side no-op guard is fine.
- `refreshPathWatches()` re-delivers current values past the diff — call it
  when a widget stops gating reactions (e.g. textbox blur).

**Write side**: `api.setValue` (and everything through it — `setPathValue`,
tool ops, mass-set, undo/redo) notifies automatically. For raw model writes,
call the typed `api.updateFrom<T>(path, prop)` / `api.updateChanged<T>(prop)`
(checked against the generated `StructCatalog`, `pnpm run gen:paths`), or
`api.notifyChange(path)`. `api.notifyChange()` with no arguments bumps the
structural epoch and wakes every watcher — use after tree-shape changes
(active-object switch, list insert/remove, context swap).

**Delivery**: notifications coalesce onto one `requestAnimationFrame` flush
(1000 sets in a frame → one reaction). Per-binding debounce via
`addPathWatch("datapath", { debounce })`: `"raf"` (default), `"immediate"`, or
`{ trailing: ms }` for heavy widgets (Curve1DWidget uses 200, ColorPicker 100).
In tests, drive the flush synchronously with `flushPathNotifications()`.

**Compat safety net**: `UIBase.dataPathPolling` (static, default `true`) keeps
every watcher also polling from `update()` — same cadence and diff as the old
protocol — so un-instrumented raw writes are still caught. Per-widget
`pollDataPath: boolean | "auto"` overrides it in either direction. Widgets
must keep chaining `super.update()` (or drive `this._updatePathWatchers()`
directly, as `Label` does) or their watchers neither build nor poll.

Lifecycle: watchers are removed in `remove()`/`removeChild()` and rebuilt on
the next `update()` if the widget is reused; the registry holds only weak
refs (a `FinalizationRegistry` prunes anything missed). See
`tests/pathWatch.test.ts` for the behavioral contract.

## Theming

See [documentation/theming.md](documentation/theming.md) for the full write-up:
theme variables, the generated theme file, the editor widget and its variable
mode, and the export button a client app wraps it in.

A theme is a record of style classes, each mapping keys to values (colors,
numbers, booleans, `CSSFont`, `ThemeScrollBars`, and nested sub-records such as
`disabled`/`highlight`). Widgets read values with `UIBase.getDefault(key)`,
which searches the widget's own style class (from `define().style`), then
`parentStyle`, then `base`.

- `scripts/core/theme.ts` holds path.ux's `DefaultTheme`. `setTheme(record)`
  (in `scripts/core/base/ui_theme_key.ts`, re-exported from `ui_base.ts`) merges an app theme into the live global
  `theme` object rather than replacing it, so an app only supplies the keys it
  overrides. After a runtime change call `flagThemeUpdate()` and repaint with
  `screen.completeSetCSS()` / `screen.completeUpdate()`.
- An app's theme file is the source of truth for its theme values. It is a
  TypeScript module holding a `themeVars` block and a `theme` record referencing
  those variables through `getVars`, loaded with
  `setTheme(instanceThemeVars(theme, themeVars))`.
  `paint/core/theme.ts` is a working one; `paint/app.ts` loads it through
  `simple.AppState.start({ theme })`. paint has no theme editor or export button;
  `playwright/host/tabs/theme.ts` loads the editor with a variable theme.
- The variable system lives in `scripts/core/ui_theme_utils.ts`
  (`getVars`, `instanceThemeVars`, `createThemeFile`, `parseVarComments`), the
  color and export helpers in `scripts/core/ui_theme.ts`, and the editor widget
  (`theme-editor-x`) in `scripts/widgets/theme_editor.ts`. All of it is
  re-exported from the `pathux` entry point.
- The editor edits the live theme in place; the edits are runtime-only until an
  app-supplied Export button regenerates the theme file with `createThemeFile`.

### Theme typing (`getDefault`)

The theme file governs values; the keys widgets read are typed separately. The
keys are catalogued so `getDefault` can be type-checked, mirroring the data-path
catalog above.

- **Declare** the keys a widget uses in its `static define().theme`, mapping each
  to a `t.*` token from `scripts/core/theme_schema.ts` (`t.number`, `t.color`,
  `t.font`, …; nest an object for sub-records like `disabled`/`highlight`).
  Declare the returned type — a `"12px"` value reads back as a number, so use
  `t.number`. A widget inherits its parent class's declarations; only list what
  it adds or overrides. Annotate the migrated `define()` with the exported
  `UIBaseDefinition` return type so subclasses that omit `theme` still satisfy
  the static-side variance check.
- **Opt in** to typed lookups by passing the class name as `UIBase`'s third type
  param: `class Button<CTX…> extends ButtonEventBase<CTX, "Button">` (thread a
  `SELF extends string = "UIBase"` param through any intermediate base class).
- **Regenerate** with `pnpm run gen:themes` (walks the registry, resolves
  inheritance + `theme.ts` in JS, emits flat per-class types). It writes
  `generated/themes.ts` (augments the `ThemeKeyRegistry` seam) and
  `generated/themes.json`. `generated/` is gitignored — it's a build artifact.
- **Strict check**: the default `pnpm run typecheck` keeps `getDefault` loose
  (empty seam) so the library builds standalone; existing `as number`/`as CSSFont`
  casts stay load-bearing there. Run `pnpm run gen:themes && pnpm run
typecheck:themes` (includes the catalog) to type-check `getDefault` against the
  per-class keys for migrated widgets.
- **CI**: run `pnpm run gen:themes --strict` (fails on a `define().theme` key
  absent from `theme.ts` — i.e. a typo) followed by `pnpm run typecheck:themes`.
- An **optional**, opt-in ESLint rule (`buildtools/eslint-rules/valid-theme-key.mjs`)
  flags literal `getDefault("…")` keys absent from the whole catalog. It is not
  wired into `eslint.config.js` by default (it currently surfaces ~15 legitimately
  un-themed keys read with runtime defaults); enable it as a `pathux/valid-theme-key`
  warning if you want typo coverage.

## Creating widgets

`UIBase.constructElement(tagname, ctx)` is how external code builds a widget. It assigns
`ctx` and calls `checkInit()` before returning, so the widget is fully initialized on
arrival.

`UIBase.createElement` is the internal half. It leaves `init()` to the element's first
`update()`, so a caller that touches the widget in between races with it — a `setValue`
overwritten by the widget's own `init()`, a child added to a container that has not built
its DOM yet. path.ux's own widget layer calls it deliberately; consumers should not.

`buildtools/eslint-rules/prefer-construct-element.mjs` flags a literal `-x` tag passed to
`createElement`, and is for consumers rather than for this repo — `eslint.config.js` does
not enable it, and `eslint.config.js.example` shows an app how to. It takes `suffix` (the
tag suffix that marks a custom element, default `-x`) and `allow` (tags to leave alone).
Only a literal tag is checked; a tag computed at runtime is left alone rather than guessed
at. The receiver is not checked, because `createElement` is a static every subclass
inherits and `document.createElement` leaves the widget in the same state.

`buildtools/eslint-rules/no-raw-input-listeners.mjs` reports `addEventListener` calls and `on*`
handlers (assigned, declared as class fields, or passed to `Object.assign`) for the DOM's pointer,
mouse, wheel, click, touch, key, drag and drop, and input events, matched by exact name. Those
listeners take input past every route path.ux can describe. A listener that is meant carries
`// raw-listener: <reason>` on its line, or alone on the line above. It is also for consumers; this
repo enables it only for `paint/`, as a warning.

`package.json`'s `exports` routes `path.ux/eslint/<rule>` to
`buildtools/eslint-rules/<rule>.mjs`, so a consuming app imports a rule by name rather than
by a path into the checkout; a trailing `.mjs` resolves too. The map keeps a `./*`
catch-all, because adding `exports` at all would otherwise close off the deep imports
consumers already rely on. `package_dist.json` carries the same map, and
`build_package_new.sh` copies the rules into the published package.

## Conventions

Do not add type annotations if types can be inferred from the assignment.
Annotate function parameters, return types where the type is non-obvious, and
variables whose inferred type would be too wide (`unknown` out of `JSON.parse`).
Leave `const x = 5`, `let s = "hello"` and the like to inference.
The same rule applies to agents delegated conversion work — tell them.
TypeScript: `strictNullChecks: true` in all tsconfigs
No `any`: except at `JSON.parse` boundaries, immediately narrowed
Formatting: prettier (see `.prettierrc`)
Tests: vitest for unit tests, Playwright for DOM widget tests
Modules: ES modules (`"type": "module"` in package.json)
Entry point: `scripts/pathux.ts` → re-exported from root `pathux.js`

### The `pathux` barrel

Splitting a module that `pathux.ts` re-exports must not add any name to the barrel
unless the original module already exported it. `pathux.ts` re-exports with
`export *`, so a name exported from any module in that chain silently becomes
public API, and a `.d.ts` diff does not catch it — the leak arrives through an
`export * from "…"` line that reads identically either way.

Keep an internal helper unexported inside a module the barrel reaches. Put a
helper two modules share in a module that is imported but never `export *`-ed.
Verify by diffing the sorted `Object.keys()` of the built `dist/pathux.js`
against a pre-refactor baseline.

## DOM events (future direction)

Historically widgets signal value/selection changes through bespoke
`on_change`-style callback properties; very few use real DOM events. We are
moving towards standard DOM events (e.g. `dispatchEvent(new
CustomEvent("change", { detail }))`) so consumers can use
`addEventListener`. `scripts/widgets/ui_listbox.ts` is the first widget
converted: it dispatches a `"change"` event (`detail = { id, item }`) and keeps
its `on_change` callback only as a deprecated backwards-compat shim. New
widgets should prefer DOM events; convert existing callbacks opportunistically,
leaving the old callback in place and `@deprecated`.

## Widgets

- [Containers and property binding](documentation/container.md) — how `Container.prop`
  and the other build methods (`slider`, `check`, `listenum`, `colorbutton`, …) turn a
  datapath into a widget: which widget each property category gets, the
  category fields and `PackFlags` that steer the choice, the three slider styles, path
  prefixes, virtualized panels (`PanelContents.virtualize` / `rebuild`), mass set,
  and undo.
- [Menus](documentation/menus.md) — `Menu`, `DropBox` and the menu wrangler
  (`scripts/menu/`; `scripts/widgets/ui_menu.ts` is a deprecated re-export
  shim): menu templates (tool paths, separators, custom entries, submenus),
  `container.menu`, `createMenu`/`startMenu` for context menus, enum
  dropdowns, and `Editor.registerAppMenu` for the app menu bar.
- [ListBox](documentation/listbox.md) — scrollable single-select list, in
  either manual (`addItem`) or `DataList`-backed mode, with a typed `"change"`
  event and user-resizable corner grip.
- [Asset gallery](documentation/gallery.md) — searchable, virtualized grid of
  thumbnails (`AssetGallery`, `AssetGalleryGrid`, `AssetThumb`), the shared
  `ThumbnailCache` behind it, and `pickAssetPopup` for choosing one item.
- [Rich text](documentation/richtext.md) — `rich-text-x` edits a document through a
  `DocumentProvider` (`scripts/widgets/richtext/`): the provider contract, `DocumentSession`
  and the per-document or shared toolstack, the editing loop over `beforeinput`, sessions and
  history engines, render-only mode, link clicks, and composition (IME), which is diffed at
  `compositionend` into an ordinary edit. `RichTextArea` is the datapath-bound form that
  `Container.textarea` builds for a string property with `text.ui.richText`, with a `plain` format built
  in and `markdown` registered by importing `scripts/widgets/richtext/markdown.ts`.
  [Markdown syntax](documentation/markdown_syntax.md) is the reference for the markdown
  format: what `MarkdownProvider` reads, what it writes back and what it drops; every sample
  in it is a test fixture (`tests/richtext/markdownSyntax.test.ts`).
- [Dock panels](documentation/dock_panels.md) — dockable/floatable editor
  panels (`PanelManager` in `scripts/screen/dock_panels.ts`): editors declare
  panels in `definePanels()`, users drag them between edge regions, float
  them, or collapse regions to edge-aligned tab rails; layouts serialize via
  `Area.STRUCT`'s `panelLayout` field.
- [Meta tags](documentation/meta_tags.md) — machine-readable records of what a control is
  (`scripts/core/base/ui_meta_tags.ts` and `ui_meta_walk.ts`): `StdUXMeta`, the structural
  `MetaOwner` bound that covers a raw DOM node, `UXToolMeta.identity()`, the
  scope-plus-segment `widgetPath`, `readMetaJSON`, and the two builders that write a tag.
  `ui_meta_tags.ts` imports nothing at runtime but nstructjs, deliberately, so a node
  process with no DOM can build the same record; a test pins that.
- [Node editor](documentation/NodeEditor.md) — the node-graph data model
  (`scripts/graph/`, exported as the `nodegraph` namespace: node/socket
  types, groups, DSL, ToolOps, data API) plus the editor layer:
  `NodeGraphView` is a hostable graph widget, and `NodeEditor` is an Area
  shell shipped unregistered for the consumer to `Area.register`.

## The UX model

[The UX model guide](documentation/uxmodel/index.md) explains how to describe an app's UX in the
model (`scripts/uxmodel/`), declare what the adapter (`scripts/uxadapter/`) cannot read, run the
checker with `pnpm run uxmodel`, and read and fix or waive its findings, with
paint as the worked example. [Using the UX model in your own app](documentation/uxmodel/consumers.md)
covers a repo that pins path.ux: `init` writes its files, `run` checks it, `export` and `check` save
and re-check the model its running app describes, and an app can start from its model.

## Context

Children of `UIBase` should all take a `CTX` generic parameter that extends
`IContextBase` and defaults to `IContextBase`. They should pass this parameter
up the inheritance chain, e.g.:

```ts
class MyWidget<CTX extends IContextBase = IContextBase> extends UIBase<CTX> {}
```

## Widget values

If widgets implement `getValue` with a specific type they should pass that to UIBase, e.g.

```ts
class MyNumberWidget<CTX extends IContextBase = IContextBase> extends UIBase<CTX, number> {
  value = 1.0;
  getValue(): number {
    return this.value;
  }
  setValue(value: number) {
    return this.value;
  }
}
```

## ToolOp

ToolOp has a strongly typed property system. Properties are created
at runtime in the tooldef static method, and their types are declared in parameters
that are passed up the inheritance chain to ToolOp.

A property takes its value and then an object of options, which are the fields of its categories
(`prop.access`, `prop.numeric`, `prop.units`, …). `prop.has(Numeric)` tests for a category. There are
no setters; assign the field, as `prop.numeric.range = [0, 1]`. See
[documentation/toolprop.md](documentation/toolprop.md).

For example:

```ts
class Tool extends ToolOp<
  {
    input1: FloatProperty;
    input2: IntProperty;
  },
  {
    output1: StringProperty;
    output2: BoolProperty;
  }
> {
  static tooldef() {
    return {
      toolpath: "tool",
      // inputs must match input list in generic parameters
      inputs: {
        input1: new FloatProperty(2.0, { range: [0, 10], step: 0.1 }),
        input2: new IntProperty(1, { uiname: "Count", saveLastValue: false }),
      },
      // outputs must match output list in generic parameters
      outputs: {
        output1: new StringProperty("out1"),
        output2: new BoolProperty(false),
      },
    };
  }
}
```

To handle inheritance, do this:

```ts
class Tool1<Inputs extends PropertySlots, Outputs extends PropertySlots> extends ToolOp<
  Inputs & {
    input1: FloatProperty;
    input2: IntProperty;
  },
  Outputs & {
    output1: StringProperty;
    output2: BoolProperty;
  }
> {
  // the return type lets a subclass return other slots
  static tooldef(): ToolDef {
    return {
      toolpath: "tool1",
      // inputs must match input list in generic parameters
      inputs: {
        input1: new FloatProperty(2.0, { range: [0, 10], step: 0.1 }),
        input2: new IntProperty(1, { uiname: "Count", saveLastValue: false }),
      },
      // outputs must match output list in generic parameters
      outputs: {
        output1: new StringProperty("out1"),
        output2: new BoolProperty(false),
      },
    };
  }
}

// Tool2 has its parent class's properties as well as its own
class Tool2 extends Tool1<
  {
    input3: FloatProperty;
    input4: IntProperty;
  },
  {
    output3: StringProperty;
    output4: BoolProperty;
  }
> {
  exec() {
    const { input1, input2, input3, input4 } = this.getInputs();
  }

  static tooldef() {
    return {
      toolpath: "tool2",
      // inputs must match input list in generic parameters
      inputs: {
        input3: new FloatProperty(2.0),
        input4: new IntProperty(1),
      },
      // outputs must match output list in generic parameters
      outputs: {
        output3: new StringProperty("out1"),
        output4: new BoolProperty(false),
      },
    };
  }
}
```

### Registration and registries

`ToolOp.register` / `unregister` / `isRegistered` act on a **default registry**, and the
module exports `ToolClasses`, `ToolPaths`, `MacroClasses` and `SavedToolDefaults` are that
registry's own tables by identity — writing to one writes to `defaultRegistry`.

A subsystem that needs its own tool namespace builds a `ToolRegistry` and lists it in
`api.registries`, an ordered list so it keeps the built-ins; `api.registry` is an alias for
the first entry. The api merges the list into `api.toolPaths`, and everything reached through
`ctx.api` is one lookup in that. Because a `ToolOp` constructor has no ctx, `register` also
stamps the registry on the class, and subclasses inherit that through the static prototype
chain.

**Within one api a toolpath names one tool.** Two registries offering the same one throw,
naming both. Macro keys are the exemption and first wins, since the key is structural — `macro.` prefixed,
`$` between parts and `$$` between sections, so the whole key is one JS identifier and a
macro's defaults bind through a datapath like any other tool's.

**Saved values are per registry; the binding is the api's.** `ToolPropertyCache` is a flat map
from toolpath to values. The tree `ctx.toolDefaults.<prefix>.<tool>.<prop>` walks is built by
the api from the merged table, each leaf being the owning registry's own record — so a prefix
two registries share is one node, and a write still lands in the right registry.

**nstructjs registers by class name globally, and saved files in consumer projects depend on
those names.** Registries are a runtime concept; struct names are never namespaced by one.

Full write-up, including the macro defaults policy:
[documentation/toolsystem.md](documentation/toolsystem.md) § Registration.

### Modal drag gestures

Editors and widgets do not implement modal dragging behaviours themselves —
no `_dragging` flags, no pointermove/pointerup listeners tracking a drag.
A pointerdown handler decides that a gesture has started and runs a ToolOp
that names a `ToolHandler` class (`modal: MyHandler` in its tooldef), via
`ctx.toolstack.execTool(ctx, new Op(), event)`. Passing the event routes the
pointer capture to the handler, which then receives `on_pointermove` /
`on_pointerup` / `on_pointercancel` and keyboard events until it calls `end`.
Pass `{ handler }` as the fourth argument when the handler needs constructor
arguments. The node editor's `scripts/editors/nodeeditor/gesture_ops.ts` and
`PanZoomPanOp` in `scripts/widgets/ui_panzoom.ts` are the reference
implementations for gestures that preview or move a view, and `StrokeOp` in
`paint/ops/stroke.ts` for one that applies its own op.
[documentation/toolsystem.md](documentation/toolsystem.md) § Modal tools is the
full write-up.

The op holds the inputs, `undoPre`, `exec` and `undo`. Except in a preview, the
handler changes the model only by writing the op's `inputs` and calling
`apply()`, which runs the op again.

Every ToolOp must be properly undo/redo-able. A gesture op that only
previews (or changes pure view state such as selection or the camera)
carries `UndoFlags.NO_UNDO` and commits any document change on release by
dispatching a separate, undoable op — for the node editor, through the
view's delegate — so the committed op is the single entry the gesture
leaves on the undo stack. Escape cancels the gesture and restores whatever
its preview changed. Per the rules at the top of
`scripts/path-controller/toolsys/toolop.ts`, an op never holds direct pointers
to widgets or app state. A handler may hold them during the drag, and drops them
in its `end`.

Client apps often layer a toolmode system on top of an editor, where the
active toolmode's pointerdown decides which ToolOp to spawn. Not all
clients do this; path.ux's own editors spawn their ops directly and leave
any toolmode layer to the client.

## Submodule

The `scripts/path-controller/` directory is a git submodule. Commit changes there separately before updating the parent repo's submodule pointer.

```bash
cd scripts/path-controller && git add -A && git commit -m "msg"
cd ../.. && git add scripts/path-controller && git commit -m "update submodule"
```

**Commit a parent repo and its submodules together** whenever their branch names
match, or both are on their default branches: make the submodule commit, then bump
the parent's gitlink, as one logical change. This applies both to
`path-controller` under path.ux and to path.ux itself under any superproject that
embeds it. (Pinned third-party submodules — e.g. a parent's `extern/imgui`
— are the exception and are bumped deliberately, not auto-co-committed; path.ux has
no such pinned submodules.)

**Parent on a branch, submodule on its default branch:** do not silently commit or
advance the submodule's shared default branch. Ask the user whether they want to
commit and/or push the submodule's default branch (and bump the gitlink) before
doing so. This applies to `path-controller` under path.ux and to path.ux itself
under any superproject.

**Worktree teardown:** before removing a worktree, every submodule sitting on its
default branch (path.ux has no pinned exceptions) must be committed and pushed, so
no work is lost when the checkout goes away.

## Git history

`master` is linear from here on. Existing merge commits stay; no new ones are added.

- A branch lands by rebasing onto `master` (`git rebase master`, or `git pull --rebase`
  where a remote is involved), then fast-forwarding from the `master` checkout with
  `git merge --ff-only <branch>`. If `--ff-only` refuses, rebase again rather than
  falling back to a plain `git merge`.
- Keep `pull.rebase` set to `true` in every clone so a routine pull cannot introduce a
  merge commit.
- Squash a branch that is one idea; keep the stages of a branch that is several. `wip`,
  `fix typo` and `address review` commits are folded into the commit they repair with
  `git commit --fixup <sha>` and collapsed before landing with
  `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash master`.
- Every commit on `master` passes `pnpm run typecheck`, `pnpm run test` and
  `pnpm run lint:check`, so `git bisect` always lands on a buildable tree.
- Only rewrite history nobody else has pulled. Once a commit is on `origin/master`, treat
  it as append-only.
- A migration record's commit range (see `documentation/migrations/`) is read along the
  first-parent line of whatever commit is being checked, which is why new merge commits
  are not allowed: a range has to name a straight line of commits.

## Commit Messages

Commit messages should be terse and use bullet points. The message should lead with
what the purpose of the commit is and high level information.
