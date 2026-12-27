# Showcase app

- **Source:** the todos.md item "write a showcase app from scratch to replace what `example/` showed", and the owner's instruction of 2026-12-27 to build it as a standalone app.
- **Constraint from the owner (2026-12-21):** do not copy the code of `example/`, which was deleted in fdaee552. Nobody working on this plan reads it from git history either. Every feature is rebuilt from the library's documentation and source.
- **Status:** done 2026-12-27, stages 0 to 10. Each stage's status line says what landed.
- **Pressure test:** run 2026-12-27 by a fresh-context agent. Its findings are folded into this version.

## Goal

- One app, `showcase/`, demonstrating the library features that paint does not use:
  - the node editor
  - widget dependencies (`dependsOn`)
  - the asset gallery
  - rich text with forms, and markdown
  - the theme editor
  - dock panels
  - xmlpage and JSX pages
  - a tool-event log
  - screen layout save and restore
- It is the worked registration that NodeEditor.md § Registering it in an app promises, and the demo the Readme dropped when `example/` went away.
- It is a consumer. It imports `path.ux` and `path.ux/uxadapter` the way paint does, never `scripts/` by relative path.

## Non-goals

- No painting, brush or image code. paint owns that.
- No UX model specs. Whether the showcase gets a UX model is a later decision, recorded in todos.md.
- No touch layout. Desktop web only.
- No change to the library. A stage that needs one stops and gets its own plan. A new barrel name needs only an entry in `documentation/migrations/additions.md`. A structural change needs a migration record, per the root CLAUDE.md.

## Facts the review checked

- `Area.register` feeds the editor switcher (`scripts/screen/ScreenArea.ts`, `area_base.ts`).
- Every name the plan uses is on the barrel: `NodeEditor`, `addNodeMenuTemplate`, `addGroupMenuTemplate`, `nodegraph`, `AssetGallery`, `pickAssetPopup`, `ThemeEditor`, `createThemeFile`, `PanelManager`, `mount`, `toolActivity`.
- The three group store seams exist (`scripts/graph/graph.ts`, NodeEditor.md § The store seams). `GroupDef` has a STRUCT.
- `UIBase.dependsOn` is public. It drops its `dstCallback` argument (`scripts/core/ui_base.ts`), so the showcase passes only the source callback.
- Nothing in the library evaluates a graph. `Node` has no `exec`. A graph gives a sort order and socket value resolution, so the app writes its own evaluator.
- `eventdag.ts` has no STRUCT and exposes a singleton that is UI update plumbing. It cannot be a document field.
- `AppState.screen` is singular, and `otherScreen` is the mobile layout. Split, join and area switching come with any `Screen`.
- "Log editor" and "workspace editor" are not library features. They were app code in the old demo.
- A subclass of `NodeEditor` needs its own STRUCT (`nstructjs.inherit` then `register`) and its own `areaname`, since the base uses `node_editor`. `Area.register` does not register nstructjs.

## Layout

- `showcase/index.html` loads `showcase/dist/app.js` and calls `start()`.
- `showcase/app.ts` builds one `simple.AppState` and imports the sections.
- `showcase/core/` holds the context, the data API factory, the document class, the app menu and the theme.
- `showcase/sections/<name>/` holds one folder per feature. A section is an `Area` subclass registered with `Area.register`, with a `showcase-` tagname prefix and a unique `areaname`.
- `showcase/tsconfig.json` extends the root one and includes `.ts` and `.tsx`.
- `showcase/dist/` and `dist/showcase/` are git-ignored.
- Every source file stays under 35 KB.

## Decisions

- **Sections are areas, not tabs.** Dock panels and the node editor each need an `Area` of their own, and one mechanism for all keeps the app uniform.
- **The document owns what is serializable.** The node graph, the group store and the text fields are fields of one `ShowcaseDoc`, so Save and Open restore them. Widget dependencies are not document state and stay in the section.
- **One data API.** `showcase/core/api_define.ts` maps every struct, per the rule that a `DataAPI` owns every struct it maps.
- **Name.** The folder is `showcase/` and the page title is "Path.UX Showcase". `pnpm serv 5050` already serves it at `/showcase/index.html`, so there is no package script.
- **File I/O.** The state overrides `saveFileSync` and `loadFileSync` to pass `[doc]`, as `paint/core/appstate.ts` does.

## Stages

### Stage 0: scaffold

- Status: done 2026-12-27. The typecheck (five passes), `lint:check`, the import test and the smoke spec in chromium all pass. `core/theme.ts` was left out; stage 5 adds it with the variable theme.
- Files: `showcase/` with `index.html`, `app.ts`, `tsconfig.json`, `core/context.ts`, `core/doc.ts`, `core/api_define.ts`, `core/menu.ts`, and one section, About, which lists the sections.
- App state requirements, from `documentation/simple.md`:
  - set `defaultEditorClass` to the About area, since otherwise the first registered area wins and that depends on import order
  - call `simple.Editor.registerAppMenu` with File (Save, Open) and Edit (undo, redo), so Save and Open are visible
  - override `saveFileSync` and `loadFileSync`
  - handle the start-up warnings the doc lists
- Build and gate wiring:
  - an entry in `apps` in `buildtools/esbuild.mjs`
  - a fifth pass in the `typecheck` script (the library, paint, uxmodel and uxconsumer already run)
  - `showcase` and `.tsx` in the `format` and `format:check` globs
  - `showcase/dist` and `dist/showcase` in `.gitignore`
  - a `gen:paths:showcase` script, and an `eslint.config.js` override whose `catalogPath` points at its output, because `pathux/valid-datapath` does nothing without a catalog
  - a vitest check modelled on `tests/buildtools/uxmodel/consumerImports.test.ts` that fails when a showcase file imports `scripts/` by relative path
  - specs in `playwright/showcase/`, a `SHOWCASE_PAGE` constant in `playwright/location.ts`, and a spec helper that bundles the app the way `playwright/host/open.ts` does, so a stale `showcase/dist/app.js` cannot pass
- Exit criteria:
  - `pnpm run build`, `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:check` pass.
  - A smoke spec opens the page, finds no console error, and finds About in the area switcher.

### Stage 1: node editor

- Status: done 2026-12-27. The three specs in `playwright/showcase/nodeeditor.spec.ts` pass in chromium: the evaluated starting graph, the Add menu with a link drag and undo and redo, and Save then Open. Differences from the stage as written:
  - The Display node reads its input live in its header, so the evaluator has no Display case.
  - The editor evaluates from its `update()` whenever `graph.dirtyNodes` is not empty, and again once `resolveGroups()` settles after a load.
  - The subclass also needed a static `defineAPI` (paint's `_area_id` mapping), because the data API calls it on every registered area.
- `sections/nodeeditor/nodes.ts` defines the node types:
  - Value (a float property, one float output)
  - Add and Multiply (two float inputs, one float output)
  - Vec3 Combine (three float inputs, one `Vec3Socket` output)
  - String Format (a float input, a `StringSocket` output)
  - Display (a float input, shows its result)
- `sections/nodeeditor/evaluate.ts` is the app's evaluator. It walks `graph.sort()` order, computes each node's outputs from its resolved inputs, and writes Display's result. It runs after every graph change, including undo and redo, so the displayed value never lags the model.
- `sections/nodeeditor/groups.ts` is a group store whose definitions are a serialized field of `ShowcaseDoc`. One prebuilt definition ships.
- `sections/nodeeditor/section.ts` subclasses `NodeEditor` with its own STRUCT and `areaname`, builds the Add menu from `addNodeMenuTemplate` and `addGroupMenuTemplate`, and reads the graph from `ctx.nodegraph`.
- `ShowcaseDoc.loadSTRUCT` wires the three store seams again after a load.
- `core/api_define.ts` mounts `nodegraph.defineGraphAPI(api)`.
- Exit criteria:
  - The editor opens with a starting graph of at least six nodes, one of them a group instance.
  - A spec adds a node from the Add menu, connects two sockets by dragging a `TerminalDot`, checks a Display value computed through an Add node, undoes, and redoes.
  - A Save and Open spec, using the stubbed file pickers from `playwright/paint/files.spec.ts`, restores the graph and the group definition.
  - NodeEditor.md § Registering it in an app and its other "pending" mentions point at these files.

### Stage 2: widget dependencies

- Status: done 2026-12-27, with a narrower scope than written. The section shows `dependsOn` driving `hidden`, an inverted `hidden` and an inverted `disabled` from one checkbox, and a spec clicks it. It does not show a converted value or a slider-driven dependent, because the library does not support them yet. The gaps are recorded in todos.md, and the section pushes the first state itself with `flagPropSocketUpdate`.
- A section showing `dependsOn` between widgets (a checkbox that hides a color field, a slider that drives a second slider), with a worked pattern like `playwright/host/host.ts`.
- Read `ui_base.ts` and `ui_base_graph.ts` first. The section's scope is what those expose to a consumer.
- Exit criteria: toggling the driving control changes the dependent one, and a spec checks it.

### Stage 3: asset gallery

- Status: done 2026-12-27. Four specs in `playwright/showcase/gallery.spec.ts` pass: the grid virtualizes 240 generated swatches, a click selects while a double-click confirms, the search box filters by tag, and the popup returns a choice. The list mode has a custom row renderer.
- A section over `documentation/gallery.md`: `AssetGallery`, the `ThumbnailCache`, and `pickAssetPopup`, with generated thumbnails so the app ships no images.
- Exit criteria: search filters the grid, selection fires the typed `change` event, and the popup returns a choice.

### Stage 4: rich text, forms and markdown

- Status: done 2026-12-27. Two sections, Rich Text and Forms, with three plus three specs in chromium: typing into the plain field writes the property and Undo restores it, the markdown field writes edits back as markdown and survives Save and Open, and `container.prop` builds a textbox, sliders, an enum, a checkbox and a color from property metadata. A consumer reaches the markdown module as `path.ux/scripts/widgets/richtext/markdown.ts`; the `.ts` suffix is needed for TypeScript to resolve it, and documentation/richtext.md shows the path without it (recorded in todos.md).
- Sections over `documentation/richtext.md`, `documentation/markdown_syntax.md` and the property categories of `documentation/container.md`: a plain rich text field, a markdown field, and a form.
- Exit criteria: edits undo through the toolstack, and the markdown field round-trips through Save and Open.

### Stage 5: theme editor

- Status: done 2026-12-27. `core/theme.ts` holds the app's variable theme (five colors and numbers plus a font), loaded through `start({ theme })`. The section hosts `theme-editor-x` in variable mode with an Export button. A spec edits the `radius` variable through the editor's slider, sees a live widget read the new `border-radius`, and checks that the downloaded `theme.ts` carries the new value.
- A section hosting `theme-editor-x` with the app's own variable theme, and the Export button that `documentation/theming.md` says a consumer wraps around it.
- Exit criteria: editing a variable repaints the live app, and Export writes what `createThemeFile` produced.

### Stage 6: dock panels

- Status: done 2026-12-27. The section declares a left Tools panel, a right Properties panel and a pinned Notes panel. Three specs pass: the declared placement, docking and floating through the manager, and the layout surviving Save and Open (the floated panel comes back floated, and Reset restores the defaults). `dock_panels.md` now points at the section. The specs drive the manager and read its layout state; they do not drag a title bar.
- A section whose area declares panels in `definePanels()`, over `documentation/dock_panels.md`.
- Exit criteria: a panel moves to another edge, floats, and collapses, and the layout survives Save and Open.
- The "pending" text at the top of `dock_panels.md` is updated.

### Stage 7: xmlpage and JSX pages

- Status: done 2026-12-27. The Pages section builds one form with `initPage` from a template string and with `mount` from a `.tsx` component, side by side. Three specs pass, and the edit-in-one, see-in-the-other specs repeat cleanly. A spec that clicks a freshly built checkbox must wait for its first value, or the click lands before the widget has read its datapath. I also restored a corrupted line in jsx.md (`b.dependsOn`).
- Two sections that build one small form, one from an xmlpage template and one from JSX through `mount()`.
- `showcase/tsconfig.json` already includes `.tsx` from stage 0.
- Exit criteria: both forms edit the same `ShowcaseDoc` fields and stay in step.

### Stage 8: tool-event log

- Status: done 2026-12-27. `startToolLog()` turns tracking on at startup and keeps the rows in a module list, so a tool that runs while another section shows is still listed. The Tool Log section lists each ended tool with its call, name, route and ending. One spec checks that a widget edit, an undo and a redo each add a row.
- A section that lists tool events as they happen, using `onToolEvent` and the tracking in `documentation/toolsystem.md` § Watching the tool system. `toolActivity` is a recorder hook, not a history list, so the section keeps its own list.
- Exit criteria: running a command in any section appends a row, and undo adds one.

### Stage 9: layout save and restore

- Status: done 2026-12-27. The spec splits an area, shows the tool log in the new one, saves, switches that area to About, opens, and finds Forms and Tool Log restored. A tab strip takes about a second to follow a programmatic `switchEditor`, and Save writes the strip as it stands, so the spec waits for the strip to show the new tab before it saves. A user cannot save that fast. The final switch goes through the strip's `select`, as a click does.
- No new section. A spec splits an area, switches the new area to another section, saves, opens, and finds the arrangement restored. Split, join and switching come with the library's `Screen`, so the About section only documents them.
- Exit criteria: the spec passes in chromium.

### Stage 10: close

- Status: done 2026-12-27. The todos item is checked off. The Readme has a "Running the showcase" section in place of the old Demo link, because there is no hosted copy to link. `dock_panels.md`, `NodeEditor.md` and `jsx.md` point at their sections. `listbox.md` now names the Tool Log section as a live manual-mode list and says a `DataList`-backed one still has no demo. The gate ran: typecheck (five passes), lint:check, vitest (431 files, 5228 passed) and the showcase specs (24 in chromium, repeated three times).
- Check off the todos.md item, restore the Readme's Demo link, and update the "pending" text in `listbox.md`, which promises a live data-bound demo, and in every other doc that mentions the showcase. Add a listbox section if that promise needs one.
- Run the full gate: build, typecheck, test, lint:check and the showcase specs.

## Migration records

- No stage is expected to change the barrel or `scripts/`, so no record opens.
- A stage that adds a barrel name adds its `additions.md` entry. A structural change stops the stage and opens its own plan.

## Risks

- A section needs a library change. Mitigation: the non-goal above.
- `ctx.nodegraph` is `undefined` until the document exists. Mitigation: the section builds its graph view in a `doOnce` that retries until the document is there.
- Area tagnames clash. Mitigation: the `showcase-` prefix and unique `areaname` values.
- The consumer typecheck exposes an internal name the barrel lacks. Treat each as a finding, not a workaround.
- Playwright runs only the chromium project for these specs, so firefox behavior goes unchecked.
