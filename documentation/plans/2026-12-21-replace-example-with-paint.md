# Replace `example/` with paint

- **Decided by:** the owner, 2026-12-21. "Replace example with the test app, add an item to todos.md to create a replacement showcase app that's written from scratch."
- **Branch:** `replace-example`, in the worktree C:\dev\path.ux-replace-example. It starts one commit ahead of master (adc1948b, the stage 8 write-up).
- **The todos item** for the from-scratch showcase is already the last line of todos.md.
- **Status of the plan:** the owner accepted every recommendation on 2026-12-21. Every stage below is "todo".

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
- Before this plan, `npx playwright test --list` reports 931 tests in 76 files.

### What the root-page specs need from the page

- **basic.spec.ts** checks the title "Path.UX", then clicks five tabs (`tab-tab`, `tab-graph-packing`, `tab-curve-mapping`, `tab-last-command`, `tab-theme`) and three menus (`menu-file`, `menu-edit`, `menu-session`).
- **gallery.spec.ts** needs the Gallery tab: a 200-item grid, a list-mode gallery, a pick button, three popup-mode buttons, and `window.galleryEvents` and `window.rowCalls`.
- **theme_vars.spec.ts** needs a theme editor loaded with `setVarTheme(theme, themeVars)`, and a `base` class that binds `BoxHighlight` to `vars.accent`.
  - Its first test expects exactly four variables in the order accent, background, radius, bodyFont (theme_vars.spec.ts:62), and its comment at :61 says the example theme authors four.
  - example/theme.ts has six. `borderColor` and `borderRadius` were added in 1525760d (2026-09-02), and `getThemeVars` copies every key (scripts/widgets/theme_editor.ts:454-462). So this test most likely fails today. A four-variable host theme would make it pass without anyone deciding that, so Q4 decides it.
- **richtext.spec.ts** and **richtext/composition.spec.ts** need the Rich Text tab: two editors sharing a document on their own toolstack, a third on the app's toolstack, and a field bound to `data.text` through the container. They read `window._appstate.toolstack` and `window._appstate.viewctx.data.text`, through the global type richtext.spec.ts:34-42 declares.
- One richtext test hovers `tab-theme` and presses Ctrl+Z. It checks that the document's own undo runs and the app's does not.
- **richtext/markdown.spec.ts** needs the Markdown tab: the sample document, wikilinks, the note plugin, the forms and external-data dialogs, a read-only view, a second view, the source view, an outline, `window.__loadMarkdown`, and a field bound to `data.markdown`.

### Documents

- Nine documents outside documentation/plans name `example/`: debugging, dock_panels, GettingStarted, jsx, jsx-plan, listbox, NodeEditor, richtext and richtext_plugins.
- Others that name it: the root CLAUDE.md (Build, the NW.js and Electron section, Theming), Readme.MD (a GitHub Pages demo link, "Running the example app", the typecheck comment), paint/CLAUDE.md, buildtools doc comments and specs/multiline-tab-bars.md.
- This plan leaves the historical records alone: documentation/plans, documentation/research and .port-scratch/.

### Prose lint

- `pnpm run lint:prose` reports 5 findings, none under `example/`, so deleting it does not change the count.

### Icons

- The library's built-in icon sheet is an SVG string in scripts/simple/iconsheet.ts. example/assets/ holds an Inkscape SVG and nine PNG renders of it. Only example/index.html loads them. paint draws its own icons in paint/core/icons.ts.

## The test host

The test host is one test-only page for the six root-page specs, with no file format, icons, document or docs of its own.

- **Where it lives.** playwright/host/: index.html, host.ts (the entry), page.tsx (the tab layout), open.ts (the spec helper), and tabs/ with one module per tab. The host's theme lives in tabs/theme.ts, beside the Theme tab that loads it.
- **What it is built on.** It uses `simple.AppState`, the library's own app framework (documentation/simple.md), with a context class whose static `defineAPI` maps one data struct. That struct holds `text` (a rich text string), `markdown` (a markdown string, with the same starting text as today), `curvemap` (a Curve1D), and a few numbers and a vector for the widget tab.
- **How specs load it.** A helper, playwright/host/open.ts, bundles host.ts with esbuild once per worker. It routes `**/playwright/host/dist/host.js` to the bundle and opens `/playwright/host/index.html`. The six specs call it in place of `page.goto(PLAYWRIGHT_HOST)`.
  - The bundle options match buildtools/esbuild.mjs, including `jsx: "transform"`, `jsxFactory: "jsx"` and `jsxFragment: "Fragment"`, because page.tsx is JSX. The richtext fixture specs (external.spec.ts:7-15) set none of these, so open.ts does not copy their options.
- **For people.** buildtools/esbuild.mjs also builds the host to playwright/host/dist/host.js, which .gitignore excludes. With `pnpm run build` and `pnpm serv`, the page opens at /playwright/host/index.html, which is what richtext.md's console snippet and its Android check need.
- **The page head.** It copies what example/index.html sets: the `pathux-tag-prefix` script and the body styles. The prefix renames only widgets registered with `UIBase.internalRegister`, such as ThemeEditor (theme_editor.ts:1251). Button uses `UIBase.register` (ui_button.ts:403), so `button-x[...]` locators do not depend on it.
- **Window names.** The host sets `window._appstate` to an object with `toolstack` and `viewctx` (the context), so the specs' reads stay as they are.
  - host.ts does not redeclare `Window._appstate` or `Window.__loadMarkdown`. Both are already declared by specs in the same program, and a second declaration with a different type fails with TS2717.
  - The value host.ts assigns must fit richtext.spec.ts's declared type, and `__loadMarkdown` must be `(text: string) => void`.
- **Theme.** The host does not call `setTheme`, so its widgets draw with path.ux's DefaultTheme. example/theme.ts changed the `richtext` and `popup` classes among others. Stage 2 compares those classes with DefaultTheme before moving the specs, and lists any spec whose result changes.
- **Start arguments.** The host calls `start` with `registerSaveOpenOps: false`, so its screen gets no Ctrl+S or Ctrl+O bindings (scripts/simple/app.ts:285-290).
- **Tabs.** The `data-testid` values match today's: `tab-theme`, `tab-tab` (a widget sampler over the host's struct), `tab-curve-mapping`, `tab-gallery`, `tab-richtext`, `tab-markdown` and `tab-last-command`. Graph Packing and ListBox are dropped; see Q2.
- **Menus.** The host registers three menus through `simple.Editor.registerAppMenu`, whose callback receives a container (scripts/simple/editor.ts:225). Each menu gets its id with `.playwrightId("menu-file")` and so on, as example/editors/menu/menu.ts:50 does today.
- **The page uses JSX.** page.tsx mounts `<tabs>` with `mount()`, as example/page.tsx does, so a browser test still runs the JSX front end. The root tsconfig.json gains `playwright/**/*.tsx` in `include`, so the first typecheck pass covers it.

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

- **Status:** todo
- No commit. The numbers go into this plan, under "Baseline" at the end.
- Run `pnpm exec vitest run` and record the counts of files and tests.
- Run `npx playwright test --list` and record the total (931 tests in 76 files when this plan was written). Record the per-file counts for the ten affected specs: basic, gallery, richtext, theme_vars, and richtext/composition, markdown, external, forms, inline and plugins.
- Run the ten affected specs once (chromium and firefox as configured) with `--reporter=json`, and keep the per-test result list (title, project, status) in the scratch folder. Copy into this plan the tests that fail or are skipped.
- Confirm whether theme_vars.spec's first test fails, as expected from the six-variable example theme, and record the result for Q4.
- Run uxmodel_schema.spec.ts and uxmodel_snapshots.spec.ts, and record that tests/uxadapter/views/ has no diff.

### Stage 1: move the rich text test-support modules

- **Status:** todo
- `git mv` the nine modules listed above into tests/support/richtext/.
- Repoint the imports in tests/richtext/formAdapters, formControl, forms and textarea, in the four playwright/richtext fixtures, and inside the moved modules.
- Repoint example/editors/properties/properties.ts at the new folder, so `example/` keeps building until stage 5.
- Update the doc references that name the moved files. In documentation/richtext_plugins.md, the note plugin link (l. 24) points at tests/support/richtext/note_plugin.ts. In documentation/debugging.md, "The example YAML codec" becomes "The YAML codec in tests/support/richtext/form_yaml.ts".
- Add `tests/support/**/*.ts` to the `format` and `format:check` globs, so the moved files stay formatted as they were under `example/`.
- **Checks:** the three gates. The four unit files still hold 127 tests. The external, forms, inline, plugins, markdown and composition specs pass in their configured browsers, with the same counts.

### Stage 2: build the test host and move the six specs onto it

- **Status:** todo
- Possibly two commits: 2a for the host with basic, theme_vars and gallery, and 2b for the rich text tabs with richtext, composition and markdown.
- Write playwright/host/ as described above, and add its build to buildtools/esbuild.mjs with `outdir: "playwright/host/dist"`. Add `playwright/host/dist/` to .gitignore, and add `playwright/**/*.tsx` to the root tsconfig.json.
- In each of the six specs, replace `page.goto(PLAYWRIGHT_HOST)` with the host helper. Change no assertion. The only expected spec edit beyond the helper is basic.spec's tab list, if Q2 drops Graph Packing.
- Add `playwright/host/**/*.{ts,tsx}` to the format globs.
- Change the comment at theme_vars.spec.ts:61, which names "the example theme", to name the host theme with the count Q4 settles.
- **Known risk.** The Ctrl+Z test over the tab bar depends on how the screen routes keys. `simple.AppState` binds undo through its own ops and keymap, not through a keymap like example's AppScreen. If that test fails only on the host, first give the host's screen a keymap matching example's. If the fix would need a change under scripts/simple, stop and ask (Q10).
- **Checks:** the three gates. Run the six specs with `--reporter=json` and compare the per-test results with stage 0's list. Every test has the same status as at baseline, except where Q4's answer changes theme_vars, and that change is written into this plan. The per-file counts and the Playwright total match `--list` at stage 0. Opening /playwright/host/index.html by hand after `pnpm run build` shows every tab.
- After this stage, no spec or test loads anything from `example/`. Check with `git grep -n "example/" -- tests playwright`, which should print nothing but URLs and record types.

### Stage 3: point the tools at paint

- **Status:** todo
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

- **Status:** todo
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

- **Status:** todo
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

- **Status:** todo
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

- **Q1. Is one test host under playwright/host/ built on `simple.AppState` the right shape?**
  - Per-spec pages would each repeat the app toolstack, screen keymap and bound fields that three of the specs need.
  - Recommendation: one host page, test-only, undocumented except in richtext.md's manual checks.
- **Q2. What does basic.spec click on the host?**
  - The host keeps the widget sampler, Curve Mapping, Last Command and Theme tabs, which are each a few lines over library widgets.
  - The Graph Packing tab is about 240 lines of example code that animates the library's graphpack solver. The solver keeps its coverage through the node editor's auto-arrange unit test.
  - Recommendation: drop the Graph Packing and ListBox tabs, and keep basic.spec's three tests with one tab fewer. The menus keep the ids `menu-file`, `menu-edit` and `menu-session`.
- **Q3. May `pnpm run build` build a test-only bundle?**
  - The test host is built so that people can open it by hand, which richtext.md's console snippet and Android check need.
  - Recommendation: yes, into the git-ignored playwright/host/dist/. The alternative is a separate `build:host` script.
- **Q4. theme_vars.spec expects four variables and example's theme has six. Which is right?**
  - The spec was written when the theme had four. `borderColor` and `borderRadius` were added later without updating it. Stage 0 confirms whether the test fails today.
  - Recommendation: the spec is stale. The host's theme authors six variables (the same six names, written fresh), and the spec's expected list and its comment at :61 are updated to six in stage 2. The changed assertion is recorded in this plan.
- **Q5. What should `node buildtools/gen-datapaths.mjs` do with no factory argument?**
  - Today it defaults to example/api/api_define.js. A consumer running it always passes their own factory.
  - Recommendation: the CLI requires the factory and prints its usage when none is given. The `gen:paths` package script passes paint's factory and `--out generated/paint` explicitly, and `gen:paths:paint` stays as an alias. The CLI's output default stays generated/.
- **Q6. What happens to the Readme's Demo link and the root page in a fresh clone?**
  - paint/dist/app.js is git-ignored. GitHub Pages cannot serve paint without tracking it, and a fresh clone's root page needs `pnpm run build` first.
  - Recommendation: remove the Demo link until the showcase exists, do not track paint's bundle, and have the Readme say to build first.
- **Q7. Should tsconfig.structcatalog.json be kept?**
  - No script uses it. It exists to check the typed `updateFrom<T>()` catalog against a real app.
  - Recommendation: retarget it to paint in stage 3. If it does not pass against paint without app changes, delete it and add a todos.md line.
- **Q8. What happens to the icon sheet source and the icon render scripts?**
  - The library ships its sheet as the SVG string in scripts/simple/iconsheet.ts. example/assets/iconsheet.svg is the editable Inkscape file, and the nine PNGs are renders that nothing else loads.
  - buildtools/render_icons.sh works only from buildtools/, and the `render-icons` package script points at a root render_icons.sh that does not exist.
  - Recommendation: move iconsheet.svg to assets/iconsheet.svg and delete the PNGs. Fix `render-icons` to run `bash buildtools/render_icons.sh` from the root, with the script rendering assets/ by a path relative to the repo root.
- **Q9. Should the moved modules keep their `example` names?**
  - These are `exampleYamlCodec` and the record type `"example.note"`.
  - Recommendation: keep them on this branch, so the move shows as a rename in git and no fixture data changes. A rename can come later, on its own.
- **Q10. What happens if the host needs a library change?**
  - None is planned. The likely place is scripts/simple's undo keymap, if the Ctrl+Z test fails on the host.
  - Recommendation: try a host-level keymap first. Any change under scripts/ waits for the owner's approval, because other apps built on `simple` may rely on today's behaviour.
- **Q11. Should the host load a theme with `setTheme`?**
  - Recommendation: no `setTheme`, unless stage 2 finds a spec whose result depends on example's theme. In that case the host sets only the keys that spec needs, and the plan lists them.
- **Q12. dist/paint/ ships in the package.**
  - build_package_new.sh copies all of dist/, so the published bundle carries paint's app build, as it carried the example's. This predates the plan.
  - Recommendation: leave it for now and add a todos.md line to exclude app bundles from the package.

## Not settled here

- The exact Playwright pass and fail list at baseline has not been recorded yet. Stage 0 records it.
- Whether DefaultTheme changes any of the six specs' results has not been tried. Stage 2 finds out.

## Baseline

- To be filled in by stage 0.

## After

- To be filled in by stage 6.

## Pressure test

A fresh-context review of the first draft (2026-12-21) led to these changes, each checked first.

- theme_vars.spec expects four variables and example's theme has six; stage 0 checks the failure, and Q4 asks which is right.
- The host must not redeclare `Window._appstate` or `Window.__loadMarkdown`, and open.ts needs the JSX options of buildtools/esbuild.mjs.
- The host theme has one location, playwright/host/tabs/theme.ts.
- Facts corrected: the `tests/*.ts` exclude, counts taken from `--list`, the tag prefix scope, the menu ids (settled through `.playwrightId`), and graphpack's library coverage.
- Dependents added: the broken `render-icons` script, richtext_plugins.md l. 25-26, the theme_vars.spec comment, the generated names in the root CLAUDE.md, and the root page needing a build.
- Coverage is compared test by test from JSON results.
- Decisions added: `gen:paths:paint` stays as an alias, the host bundle in `pnpm run build` (Q3), no `setTheme` (Q11), `registerSaveOpenOps: false`, and a todos.md line for the published package's missing gen-datapaths.mjs.
