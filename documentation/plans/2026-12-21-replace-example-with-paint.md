# Replace `example/` with paint

- **Decided by:** the owner, 2026-12-21. "Replace example with the test app, add an item to todos.md to create a replacement showcase app that's written from scratch."
- **Branch:** `replace-example`, in the worktree C:\dev\path.ux-replace-example. It starts one commit ahead of master (adc1948b, the stage 8 write-up).
- **The todos item** for the from-scratch showcase is already the last line of todos.md.
- **Status of the plan:** the owner accepted every recommendation on 2026-12-21. Stages are marked as they land.

## What this plan does

- It deletes `example/`.
- paint takes every role `example/` plays for the library: the consumer type-check, the default app for the launchers, the data-path generator's default, the root page of the dev server, and the pointers in the root CLAUDE.md.
- The library's own tests that ran against `example/` keep running with the same number of tests. They run against a small test-only page (the test host, described below) and against test-support modules moved out of `example/`.
- Features that only `example/` showed have no demonstration until the showcase exists. The docs say so and point at the library source and its tests.
- paint's source does not change at all. Nothing from `example/` moves into paint, and nobody working on paint reads `example/`.
- `pnpm run build` gains one test-only bundle, the test host's, written to a git-ignored folder.

## Facts, checked against the worktree

The stage 8 write-up's list was checked again, and corrected or extended where it was wrong or short.

### Builds, checks and tools

- `pnpm run typecheck` has three passes: the library, example/tsconfig.json and paint/tsconfig.json.
- The root tsconfig.json includes `playwright/**/*.ts` and `tests/**/*.ts` but excludes `tests/*.ts`. The first pass therefore type-checks every spec and fixture, tests/richtext/ and a new tests/support/, but not the top-level unit tests. It does not include `playwright/**/*.tsx`.
- The first pass compiles all of playwright/ as one program, so a `declare global` in one spec applies to every other file there. richtext.spec.ts declares `Window._appstate`, and markdown.spec.ts declares `Window.__loadMarkdown` as `(text: string) => void`.
- buildtools/esbuild.mjs bundles example/core/app.ts to dist/example/app.js and copies it to example/dist/app.js. example/dist/app.js and its map are tracked. dist/pathux.js, its map and dist/pathux.meta.json are tracked too.
- paint's bundle goes to paint/dist/app.js, which .gitignore excludes.
- `format` and `format:check` cover `{scripts,example,paint}/**/*.{ts,js}`. They do not cover tests/ or playwright/.
- eslint.config.js lists `example/*.cjs` among the Node scripts and `.tmp-types-example/**` among the ignores.
- pnpm-workspace.yaml lists `example` as a workspace package, and pnpm-lock.yaml has an `example` importer (pngjs and pngjs-nozlib, used only by example/icogen.cjs).
- .gitignore has `dist/example`, `.tmp-types-example/` and `example/myicon2.png`.
- .github/workflows/claude-code-review.yml has `example/dist/**` under `paths-ignore`.
- buildtools/render_icons.sh does `cd ../example` and renders example/assets/iconsheet.svg into the PNG sheets beside it. The `cd` works only when the script runs from buildtools/. The package script `render-icons` runs `bash render_icons.sh` at the root, where no such file exists, so it is already broken.
- GettingStarted.md tells consumers to run node_modules/path.ux/buildtools/gen-datapaths.mjs, but build_package_new.sh ships only buildtools/eslint-rules. That path does not exist in the published package. This predates the plan, and stage 6 adds a todos.md line for it.
- buildtools/build_package_new.sh copies all of dist/ into the package's bundle folder, so a local dist/example/ build ships today.
- tsconfig.structcatalog.json includes `example/**/*.ts` and generated/struct-catalog.ts. No package script uses it.

### Launchers and generators

- buildtools/nwjs.mjs and electron.mjs default to `appName = "example"` and take `--app=<folder>`. buildtools/cdp.mjs names the example only in its doc comments.
- paint already has the NW.js manifest (paint/package.json), nwjs_app.html, electron_app.html and electron_app.cjs, so it gains nothing here.
- `gen:paths` defaults to example/api/api_define.js with output in generated/. `gen:paths:paint` passes paint/core/api_define.ts and writes generated/paint/. So paint also gains no data-path factory.
- The eslint `valid-datapath` rule reads generated/api-paths.json for every file outside paint/, and does nothing when that file is missing. Files under paint/ read generated/paint/api-paths.json. In a fresh clone, generated/ does not exist.

### Tests

- Six specs open the server root, which servers/index.html redirects to /example/index.html. They are basic, gallery, richtext, theme_vars, richtext/composition and richtext/markdown. Some make tests in loops, so every count comes from stage 0's `--list`.
- **Four** unit test files import from example/editors/properties, not five: formAdapters, formControl, forms and textarea. They hold 127 tests.
- Four Playwright fixtures import from the same folder: external_fixture, forms_fixture, inline_fixture and plugins_fixture. Their specs run in chromium and firefox.
- The richtext fixture specs bundle their fixture with esbuild inside the spec and serve it through `page.route`. The test host copies that pattern.

### What the root-page specs need from the page

- **basic** checks the title "Path.UX", then clicks the tabs and the menus `menu-file`, `menu-edit` and `menu-session`.
- **gallery** needs the Gallery tab and reads `window.galleryEvents` and `window.rowCalls`.
- **theme_vars** needs a theme editor loaded with `setVarTheme(theme, themeVars)`, with `base.BoxHighlight` bound to `vars.accent`. It expected four variables; example/theme.ts gained two more in 1525760d, so Q4 decides the count.
- **richtext** and **composition** need the Rich Text tab and read `window._appstate.toolstack` and `window._appstate.viewctx.data.text`. One test hovers `tab-theme` and presses Ctrl+Z, and checks that only the document's own undo runs.
- **markdown** needs the Markdown tab, with its dialogs, views, outline, `window.__loadMarkdown` and a field bound to `data.markdown`.

### Documents

- Nine documents outside documentation/plans name `example/`: debugging, dock_panels, GettingStarted, jsx, jsx-plan, listbox, NodeEditor, richtext and richtext_plugins.
- Others that name it: the root CLAUDE.md (Build, the NW.js and Electron section, Theming), Readme.MD (a GitHub Pages demo link, "Running the example app", the typecheck comment), paint/CLAUDE.md, buildtools doc comments and specs/multiline-tab-bars.md.
- This plan leaves the historical records alone: documentation/plans, documentation/research and .port-scratch/.

### Icons

- The library's built-in icon sheet is an SVG string in scripts/simple/iconsheet.ts. example/assets/ holds an Inkscape SVG and nine PNG renders of it. Only example/index.html loads them. paint draws its own icons in paint/core/icons.ts.

## The test host

One test-only page for the six root-page specs, with no file format, icons or document of its own.

- **Files.** playwright/host/: index.html, host.ts (the entry, the context and the data struct), page.tsx (the tab layout, mounted with `mount()` so a browser test runs the JSX front end), open.ts (the spec helper), and tabs/ with gallery, richtext, markdown and theme.
- **Framework.** `simple.AppState`, with a context class whose static `defineAPI` maps one struct, `data`: `text`, `markdown` (the old starting text), `curvemap`, two angles, a vector, a bool and a colour.
- **Loading.** open.ts bundles host.ts with esbuild once per worker, with the JSX options of buildtools/esbuild.mjs, routes `**/playwright/host/dist/host.js` to it and opens `/playwright/host/index.html`. `pnpm run build` also writes playwright/host/dist/host.js for people (Q3).
- **Page head.** The `pathux-tag-prefix` script and the body styles of example/index.html, and the title "Path.UX".
- **Globals.** `window._appstate` holds `toolstack` and `viewctx`. host.ts declares neither it nor `__loadMarkdown`, since the specs already do in the same program (TS2717 otherwise).
- **Start.** `registerSaveOpenOps: false`, `mobile: false`, no `setTheme` (Q11).
- **Tabs and menus.** `tab-theme`, `tab-tab`, `tab-curve-mapping`, `tab-gallery`, `tab-richtext`, `tab-markdown` and `tab-last-command`. Three menus through `simple.Editor.registerAppMenu`, ids set with `.playwrightId`.

## Where each `example/` module goes

- **Moved to tests/support/richtext/ with `git mv`, unchanged except for import paths.** These are form_adapters.ts, form_adapters_demo.ts, form_palette.ts, form_schemas.ts, form_yaml.ts, forms_demo.ts, external_demo.ts, note_plugin.ts and markdown_sample.ts.
  - Their names stay, including `exampleYamlCodec` and the record type `"example.note"`, which tests/fixtures/widget-envelopes.json and several spec sources also use. Renaming them would be a separate change; see Q9.
- **Moved into the test host as functions that take a `Container`.** These are the methods `buildRichText`, `buildMarkdown` and `buildGallery` from example/editors/properties/properties.ts, going to playwright/host/tabs/richtext.ts, markdown.ts and gallery.ts.
  - They move whole. Nothing that a spec reads is trimmed. Only `this` references are rewritten into parameters.
- **Written fresh for the host.** These are playwright/host/tabs/theme.ts (the variables Q4 settles, the `base` binding the spec checks, and nothing copied from the 15 KB example/theme.ts), the host's context and data struct, its three menus and its tab layout.
- **Dropped.** Everything else goes: example/api, core, draw, the editors other than the moved modules (eventgraph, log, menu, nodeeditor, workspace, screen.ts, editor_base.ts, icon_enum.ts), the rest of properties.ts (graph packing, theme export, page loading, the listbox label hook), page.tsx, page.xml, theme.ts, pathux.ts, global.d.ts, icogen.cjs, index.html, nwjs_app.html, electron_app.html, electron_app.cjs, package.json, package-lock.json, tsconfig.json and dist/.
- **Q8 answered as recommended.** This covers example/assets/.

## Stages

Each stage is one commit unless it says otherwise. Each commit passes `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:check` (prose lint at exactly 5 findings, exit 1), plus the Playwright specs the stage names.

### Rules that hold for every stage

- Playwright runs never overlap. Run one `npx playwright test ...` at a time.
- Set `PLAYWRIGHT_PORT=5051` for every Playwright run in this worktree. playwright.config.ts reuses a server already on its port, which could be serving the main checkout's files.
- `pnpm run build` rewrites tracked files in dist/ and example/dist/. Before each commit, restore them with `git checkout -- dist example/dist`. The library source does not change, so dist/ never needs committing on this branch. Stage 5 deletes example/dist.
- Never `git stash`. Never init submodules recursively. Do not touch C:\dev\path.ux.
- No file under scripts/ changes. If a stage finds that one must, stop and ask the owner (see Q10).
- paint's source does not change. If any stage does change it, stop. Run uxmodel_schema.spec.ts and uxmodel_snapshots.spec.ts, read the views they compare, and explain the differences before regenerating anything with `UPDATE_VIEWS=1`.

### Stage 0: record the baseline

- **Status:** done. The numbers are under "Baseline" below.
- No commit. The numbers go into this plan, under "Baseline" at the end.
- Run `pnpm exec vitest run` and record the counts of files and tests.
- Run `npx playwright test --list` and record the total (931 tests in 76 files when this plan was written). Record the per-file counts for the ten affected specs: basic, gallery, richtext, theme_vars, and richtext/composition, markdown, external, forms, inline and plugins.
- Run the ten affected specs once (chromium and firefox as configured) with `--reporter=json`, and keep the per-test result list (title, project, status) in the scratch folder. Copy into this plan the tests that fail or are skipped.
- Confirm whether theme_vars.spec's first test fails, as expected from the six-variable example theme, and record the result for Q4.
- Run uxmodel_schema.spec.ts and uxmodel_snapshots.spec.ts, and record that tests/uxadapter/views/ has no diff.

### Stage 1: move the rich text test-support modules

- **Status:** done, in the commit "Move the rich text test-support modules out of example/". The 182 tests of the six specs have the same status as at baseline, test by test, and the four unit files hold 127 tests.
- `git mv` the nine modules listed above into tests/support/richtext/.
- Repoint the imports in tests/richtext/formAdapters, formControl, forms and textarea, in the four playwright/richtext fixtures, and inside the moved modules.
- Repoint example/editors/properties/properties.ts at the new folder, so `example/` keeps building until stage 5.
- Update the doc references that name the moved files. In documentation/richtext_plugins.md, the note plugin link (l. 24) points at tests/support/richtext/note_plugin.ts. In documentation/debugging.md, "The example YAML codec" becomes "The YAML codec in tests/support/richtext/form_yaml.ts".
- Add `tests/support/**/*.ts` to the `format` and `format:check` globs, so the moved files stay formatted as they were under `example/`.
- **Checks:** the three gates. The four unit files still hold 127 tests. The external, forms, inline, plugins, markdown and composition specs pass in their configured browsers, with the same counts.

### Stage 2: build the test host and move the six specs onto it

- **Status:** done, in one commit, "Run the root-page specs on a test host". Stage 1 landed as 52018735.
  - The 112 tests of the six specs keep their baseline status, test by test, except theme_vars' first test, which now passes (Q4).
  - example's properties editor now calls the builders in playwright/host/tabs/, so they moved rather than being copied.
  - **The host passes `useNativeToolTips: false`** to `start`, as example's constants did. markdown.spec's tooltip test reads path.ux's own tooltip element, which native tooltips never make.
  - **gallery.spec changed one locator.** The dismissal test found the popup as the last child of body. Once the popup closed, that locator fell through to the screen. Example's screen measured 0×0 and counted as hidden; the host's screen does not. The popup is now named by its tag, `pathux-screen-popup-x`. The assertions are unchanged.
  - The Ctrl+Z test over the tab bar passes on `simple.AppState` without a keymap of the host's own, so Q10 did not arise.
  - No spec's result depends on example's theme, so the host loads none (Q11).
  - playwright/screenshots/tab-graph-packing.png is tracked and no spec writes it any more. It is left in place for the owner.
- Possibly two commits: 2a for the host with basic, theme_vars and gallery, and 2b for the rich text tabs with richtext, composition and markdown.
- Write playwright/host/ as described above, and add its build to buildtools/esbuild.mjs with `outdir: "playwright/host/dist"`. Add `playwright/host/dist/` to .gitignore, and add `playwright/**/*.tsx` to the root tsconfig.json.
- In each of the six specs, replace `page.goto(PLAYWRIGHT_HOST)` with the host helper. Change no assertion. The only expected spec edit beyond the helper is basic.spec's tab list, if Q2 drops Graph Packing.
- Add `playwright/host/**/*.{ts,tsx}` to the format globs.
- Change the comment at theme_vars.spec.ts:61, which names "the example theme", to name the host theme with the count Q4 settles.
- **Known risk.** The Ctrl+Z test over the tab bar depends on how the screen routes keys. `simple.AppState` binds undo through its own ops and keymap, not through a keymap like example's AppScreen. If that test fails only on the host, first give the host's screen a keymap matching example's. If the fix would need a change under scripts/simple, stop and ask (Q10).
- **Checks:** the three gates. Run the six specs with `--reporter=json` and compare the per-test results with stage 0's list. Every test has the same status as at baseline, except where Q4's answer changes theme_vars, and that change is written into this plan. The per-file counts and the Playwright total match `--list` at stage 0. Opening /playwright/host/index.html by hand after `pnpm run build` shows every tab.
- After this stage, no spec or test loads anything from `example/`. Check with `git grep -n "example/" -- tests playwright`, which should print nothing but URLs and record types.

### Stage 3: point the tools at paint

- **Status:** done, in "Point the launchers, the server root and gen:paths at paint". Stage 2 landed as 5b9462e2.
  - `pnpm nwjs` and `pnpm electron` start paint with no `--app`, and `pnpm cdp eval "document.title"` prints "Paint" in both.
  - `node buildtools/gen-datapaths.mjs` with no factory prints its usage and exits 1. `pnpm run gen:paths` writes 416 paths to generated/paint/.
  - **tsconfig.structcatalog.json was deleted (Q7).** paint/core/api_define.ts maps no struct itself, so the generator writes no struct-catalog.ts for paint and the config had nothing to check. todos.md has a line for it.
  - eslint, run without its cache, gives the same 18 warnings with generated/paint/ present and with generated/ absent, none of them from valid-datapath.
- Set the default in buildtools/nwjs.mjs and electron.mjs to `appName = "paint"`, and update their usage comments. Change "example app" in cdp.mjs's comments to "the app".
- Change servers/index.html to redirect to /paint/index.html.
- `gen:paths` runs the paint factory with `--out generated/paint`. `gen:paths:paint` stays as an alias with the same command, because paint/core/api_define.ts:3 names it, and removing it would mean editing paint's source. The CLI's own default factory follows Q5.
- Retarget tsconfig.structcatalog.json to `paint/**/*.ts` and generated/paint/struct-catalog.ts, and check it with `pnpm run gen:paths && npx tsgo --noEmit -p tsconfig.structcatalog.json`. If it does not pass, ask (Q7) rather than fixing paint.
- Update the text these defaults make false.
  - The root CLAUDE.md's "Running the example app" section becomes "Running paint (NW.js / Electron)". It says that paint/package.json is the NW.js manifest, and that paint/electron_app.cjs is what `pnpm electron` runs.
  - The root CLAUDE.md's Data API paths section moves every generated name to generated/paint/: API_PATHS.md, api-paths.json, and datapaths.ts with its `KnownDataPath` union and `IndexedDataPathRegistry`.
  - Readme.MD's "Running the example app" section names paint. It says the server root opens paint only after `pnpm run build`, because paint/dist/ is git-ignored. (Before, the tracked example/dist/app.js made a build unnecessary.) See Q6.
  - GettingStarted.md's generator defaults (two places) name the paint factory or the required argument, following Q5.
  - paint/CLAUDE.md drops `--app=paint` from its commands, since it is now the default.
- **Checks:** the three gates. `pnpm nwjs --no-wait` and `pnpm electron --no-wait` start paint. `pnpm cdp eval "document.title"` prints "Paint". `pnpm run gen:paths` writes generated/paint/. Run `pnpm run lint:eslint:check` once with generated/paint/ present and once without, and confirm that the valid-datapath warnings outside paint/ are the same as before.

### Stage 4: rewrite the documents that point at `example/`

- **Status:** done, in "Point the documents at paint, the test host and the tests". Stage 3 landed as 387c4137.
  - jsx.md's codemod command uses placeholder paths under `src/`, and NodeEditor.md's struct name in the sketch became `app.ModelData`.
- It lands before the deletion, so every new link resolves. A document points at paint where paint shows the feature, and otherwise says the showcase is pending (todos.md) and points at the library source and tests.
- **documentation/debugging.md (l. 588).** "Restore dist/ and example/dist/" becomes "Restore dist/".
- **documentation/dock_panels.md (l. 10-11).** paint has no dock panels. Replace the WorkspaceEditor pointer with tests/dock_panels.test.ts and scripts/screen/dock_panels.ts, and say the showcase will hold a converted editor.
- **documentation/GettingStarted.md (l. 55).** paint's `defineAPI` lives in paint/core/context.ts (with paint/core/settings.ts and the canvas editor), and paint/core/api_define.ts is the factory. Point at both.
- **documentation/jsx.md (l. 116-117, 135-136).** The xml-to-tsx command uses a placeholder file name. The "reference port" bullet points at tests/xml_to_tsx.test.ts and tests/jsx_compile.test.ts, and at playwright/host/page.tsx as JSX that runs in a browser.
- **documentation/jsx-plan.md.** This is a finished plan outside documentation/plans. Leave its history as written and add one line at the top saying `example/` was removed on 2026-12-21.
- **documentation/listbox.md (l. 272-273).** paint has no listbox. Point at tests/ui_listbox.test.ts and tests/ui_listbox_datalist.test.ts, and say the showcase is pending.
- **documentation/NodeEditor.md.**
  - Lines 343 and 641 describe how "the example app" backs the group store. Rewrite them to say what an app supplies, without naming one.
  - Lines 824 and 1261-1262 point at the example's tab. Point at the node editor and graph unit tests (the files named `nodeeditor_*.test.ts` and `graph_*.test.ts` in tests/), and say the showcase is pending.
  - Lines 882-914 explain how the example wired the editor into its context, state and menu. Keep the explanation of the pattern and drop the file references. Say the showcase will carry the worked wiring.
- **documentation/richtext_plugins.md (l. 25-26).** "The Markdown example provides an Insert note widget button and two views" becomes a sentence about the test host's Markdown tab (playwright/host/tabs/markdown.ts).
- **documentation/richtext.md (l. 403, 464, 540, 614, 687, 723).** Each "example's Markdown tab" or "Rich Text tab" becomes the test host's tab, with the path tests/support/richtext/ or playwright/host/tabs/. The console snippet (l. 614) and the Android check (l. 687) open /playwright/host/index.html after `pnpm run build` and `pnpm serv`.
- **specs/multiline-tab-bars.md.** It records how a past change was verified against the example app's tab bars. Leave it, and add one line saying `example/` has since been removed.
- **Root CLAUDE.md.** Only parts that stay true while `example/` exists change here. The Theming bullet names paint/core/theme.ts as a working theme file, loaded by paint/app.ts through `simple.AppState.start({ theme })`. It also says that paint has no theme editor or export button, and that playwright/host/tabs/theme.ts shows the editor.
- **Checks:** the three gates. Prettier on every edited document. Prose lint at exactly 5.

### Stage 5: delete `example/`

- **Status:** done, in "Delete example/". Stage 4 landed as 0d5165b7.
  - The full Playwright run lists 931 tests in 76 files, as at baseline. Test by test, two changed, both to passing: theme_vars' first test (Q4) and paint/canvas_in_use.spec.ts's load-flake test.
  - The five UX model specs pass, and tests/uxadapter/views/ has no diff.
  - dist/pathux.js and dist/pathux.meta.json are byte-identical to the stage 0 build.
  - The lockfile lost only the `example` importer and pngjs and pngjs-nozlib.
  - Q8: assets/iconsheet.svg; the nine PNGs deleted; `render-icons` runs buildtools/render_icons.sh, which renders assets/ from the repo root. It was not run, since it needs Inkscape.
  - `git grep -n "example/"` outside the historical records prints only `simple_example/`, two `evil.example` URLs, todos.md, and the notes of stage 4, jsx-plan.md and multiline-tab-bars.md.
- `git rm -r example/`. This removes the tracked example/dist/app.js and its map too. Delete the untracked example/node_modules and dist/example/ by hand.
- Remove example's entry from buildtools/esbuild.mjs and its pass from the `typecheck` script. Change the format globs from `{scripts,example,paint}` to `{scripts,paint}`, keeping the globs stages 1 and 2 added.
- Remove `example/*.cjs` and `.tmp-types-example/**` from eslint.config.js.
- Remove `example` from pnpm-workspace.yaml, then run `pnpm install` so pnpm-lock.yaml drops the `example` importer.
- Remove the three `example` lines from .gitignore and `example/dist/**` from .github/workflows/claude-code-review.yml.
- Handle example/assets/, buildtools/render_icons.sh and the `render-icons` package script as Q8 decides.
- Update the text that the deletion makes false.
  - In the root CLAUDE.md's Build section, the comment on `pnpm run build` lists dist/pathux.js and paint/dist/app.js, and the comment on `pnpm run typecheck` says "the library, then paint/".
  - The root CLAUDE.md's paragraph on the second pass says that paint/tsconfig.json type-checks the public surface, because paint imports only `path.ux` and `path.ux/uxadapter`.
  - The root CLAUDE.md's Theming section drops the `example/` pointers.
  - In Readme.MD, the typecheck comment and the Demo link follow Q6.
  - In paint/CLAUDE.md, the opening line says paint replaced `example/` on 2026-12-21. The "What not to read" bullet keeps `simple_example/` and drops `example/`. The typecheck comment says "the library and paint/".
- Run `pnpm run build`, then `git status`. Expect no change to dist/pathux.js or dist/pathux.meta.json, since the library is unchanged. If they differ, find out why before committing.
- **Checks:** the three gates. Every Playwright spec, run once in full. Its total equals the baseline (931 tests in 76 files, or the stage 0 number). The two UX model specs pass with no diff in tests/uxadapter/views/. Outside the historical records, `git grep -n "example/"` prints only URLs, record types and stage 4's notes.

### Stage 6: close out

- **Status:** done, in "Close out the plan to replace example/ with paint", except the landing, which waits for the owner. Stage 5 landed as fdaee552. No `CLAUDENOTE:` comment was committed.
- Mark each stage done, fill in "Baseline" and "After", and note any test whose status or count changed, with the reason.
- Add todos.md lines for what this plan found but did not fix: GettingStarted's node_modules/path.ux/buildtools/gen-datapaths.mjs path, missing from the published package, and Q12's app bundles in the package.
- Leave the todos.md showcase item unchecked. This branch does not build the showcase.
- Remove every `CLAUDENOTE:` comment.
- Land the branch by rebasing onto master and running `git merge --ff-only replace-example` from the master checkout, after the owner agrees.

## Checks that show nothing lost coverage

- The vitest and Playwright totals, and the ten affected specs' per-file counts in each browser, match stage 0.
- Totals alone would hide a test that became skipped or started passing. Stages 2 and 5 compare the per-test JSON results with stage 0's list, test by test.
- basic, gallery, richtext, theme_vars, richtext/composition and richtext/markdown opened / (redirected to /example/). Afterwards they open /playwright/host/index.html.
- richtext/external, forms, inline and plugins keep their own fixture pages. Their fixtures import tests/support/richtext/ in place of example/ modules.
- No spec opens the server root afterwards. The root redirect to paint is for people, and no test depends on it.
- basic.spec keeps its three tests. If Q2 drops Graph Packing, it clicks one tab fewer.
- The graph packing solver is library code (scripts/path-controller/util/graphpack.ts, which nodegraphview.ts imports). tests/nodeeditor_edit.test.ts runs it through `arrangeNodes`, so only the animated demo is lost.
- The features that lose their demo keep their unit tests: the node editor (`nodeeditor_*`, `graph_*`), dock panels (dock_panels), JSX and xmlpage (jsx_compile, xml_to_tsx, xmlpage_*), the theme editor (theme_editor, theme_editor_widget), the listbox (ui_listbox, ui_listbox_datalist), the curve widget (curveWidget and others) and the last-command panel (lasttool_paths). None of those tests imports `example/`.

## Risks

The risks below are the ones not already handled by a rule or a stage above.

- **Key routing on the host.** The Ctrl+Z test over the tab bar may behave differently on `simple.AppState` than on example's hand-built screen. Stage 2 says what to try first, and Q10 covers a library fix.
- **The lockfile.** `pnpm install` after removing the workspace package can move other entries in pnpm-lock.yaml. Review the lockfile diff, and expect only the `example` importer and its pngjs packages to go.
- **Valid-datapath warnings.** Moving `gen:paths` output to generated/paint/ means a stale generated/api-paths.json from an old run can linger. Stage 3 checks eslint both with and without it.

## Questions for the owner

The owner accepted every recommendation on 2026-12-21. Each question is kept with its answer.

- **Q1. One test host or a page per spec?** One host page under playwright/host/, built on `simple.AppState`, test-only, and documented only in richtext.md's manual checks.
- **Q2. What does basic.spec click?** The Graph Packing and ListBox tabs are dropped. basic.spec keeps its three tests and clicks one tab fewer. The graphpack solver keeps its coverage through the node editor's auto-arrange test. The menu ids stay `menu-file`, `menu-edit` and `menu-session`.
- **Q3. May `pnpm run build` build a test-only bundle?** Yes, into the git-ignored playwright/host/dist/, so the page can be opened by hand.
- **Q4. theme_vars.spec expects four variables and example's theme has six.** The spec is stale. The host's theme authors the same six names, written fresh, and stage 2 updates the spec's expected list and its comment to six.
- **Q5. What does `gen-datapaths.mjs` do with no factory?** It requires the factory and prints its usage. `gen:paths` passes paint's factory and `--out generated/paint`, and `gen:paths:paint` stays as an alias. The output default stays generated/.
- **Q6. The Readme's Demo link and the root page.** Remove the Demo link until the showcase exists, do not track paint's bundle, and have the Readme say to build first.
- **Q7. tsconfig.structcatalog.json.** Retarget it to paint in stage 3. If it does not pass without app changes, delete it and add a todos.md line.
- **Q8. The icon sheet source and render scripts.** Move example/assets/iconsheet.svg to assets/iconsheet.svg and delete the nine PNG renders. `render-icons` runs `bash buildtools/render_icons.sh` from the root, and the script renders assets/ by a path from the repo root.
- **Q9. The `example` names in the moved modules.** `exampleYamlCodec` and `"example.note"` stay on this branch, so the move shows as a rename and no fixture data changes.
- **Q10. A library change for the host.** Try a host-level keymap first. Any change under scripts/ waits for the owner.
- **Q11. Should the host call `setTheme`?** No, unless stage 2 finds a spec whose result depends on example's theme. Then the host sets only the keys that spec needs, and the plan lists them.
- **Q12. App bundles ship in the package.** build_package_new.sh copies all of dist/, including dist/paint/. Leave it, and add a todos.md line.

## Baseline

Recorded 2026-12-21 on 3a2b3151 after `pnpm run build`; the per-test lists are kept outside the repo.

- **vitest:** 389 files, 4385 passed and 1 skipped (4386).
- **Playwright `--list`:** 931 tests in 76 files.
- **Full Playwright run:** chromium 712 passed, 9 failed, 9 skipped; Mobile Chrome 94 passed, 2 skipped; firefox 105 failed.
  - **Firefox does not run on this machine.** Every firefox test fails at launch, because the Playwright firefox build (firefox-1543) is not installed. The firefox half of each count below is therefore launch failures, at baseline and after.
  - paint/canvas_in_use.spec.ts failed one test in the full run and passed alone; it is a flake under load.
- **The ten affected specs, per file (chromium unless named):**
  - basic 3 passed; gallery 14 passed; richtext 25 passed; richtext/composition 14 passed.
  - theme_vars 1 passed, 1 failed. The failure is "the theme editor lists its variables": the editor lists six variables and the spec expects four, as Q4 predicted.
  - richtext/markdown 26 passed, 1 failed ("the image handle resizes with Escape restoring…", expects 51 and reads 124), firefox 27.
  - richtext/forms 20 passed, 6 failed (each reports `unencodable` where it expects `ready` or `applied`), firefox 26.
  - richtext/external 15 passed, firefox 15; richtext/inline 9 passed, firefox 9; richtext/plugins 7 passed, firefox 7.
  - The 7 chromium failures in markdown and forms also fail when rerun alone, so they predate this plan.
- **UX model checker:** uxmodel_schema (2) and uxmodel_snapshots (1) pass on chromium; uxmodel_touch, uxmodel_touch_sessions and uxmodel_two_shells (4) pass on Mobile Chrome. tests/uxadapter/views/ has no diff.
- **Lint:** `lint:eslint:check` exits 0 with 18 warnings. `lint:prose` reports 5 findings.
- **The tracked dist/ is stale.** `pnpm run build` on the unchanged source rewrites dist/pathux.js, so stage 5 compares the build with a stage 0 build rather than with the tracked file.
- **The tracked screenshots change on every run.** basic, gallery and theme_vars write into playwright/screenshots/, which git tracks. They are restored before each commit.

## After

Recorded 2026-12-21 on fdaee552, after `pnpm run build`.

- **vitest:** 389 files, 4385 passed and 1 skipped (4386), as at baseline. The four moved-module test files hold 127 tests, as before.
- **Playwright `--list`:** 931 tests in 76 files, as at baseline.
- **Full Playwright run:** chromium 714 passed, 7 failed, 9 skipped; Mobile Chrome 94 passed, 2 skipped; firefox 105 failed at launch, as at baseline.
- **Tests whose status changed, test by test against baseline:**
  - theme_vars "the theme editor lists its variables" now passes, because the spec expects the six variables the host theme authors (Q4).
  - paint/canvas_in_use.spec.ts's "a closed canvas in use…" passed; it was the baseline's load flake.
- **The ten affected specs** keep their per-file counts. The seven chromium failures in markdown and forms are the baseline's own.
- **UX model checker:** the five specs pass, with no diff in tests/uxadapter/views/.
- **Lint:** eslint exits 0 with 18 warnings; prose lint reports 5 findings.
- **Flakes rerun alone during the work:** tests/nodeeditor_lazy.test.ts (5 s timeout under load, at stage 1) and paint/canvas_in_use.spec.ts (baseline).

## Pressure test

- A fresh-context review of the first draft (2026-12-21) was folded into the sections above: the theme_vars variable count (Q4), the global declarations and JSX options the host needs, corrected facts, extra dependents, test-by-test comparison, and the decisions behind Q3, Q11 and the `gen:paths:paint` alias.
