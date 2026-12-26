# UX model for consumer repos

Status: pressure tested 2026-12-26 by a fresh-context agent; findings folded in below. All stages are done. The plan opened no migration record.

## Goals

- A repo that pins path.ux can describe its UX in the model, set up rules, and run the checker with one command, without copying paint's `buildtools/uxmodel/`, `playwright/paint/` or `paint/uxmodel/`.
- **Retrofit mode**: the app exists, and the model is read out of it (paint's way today).
- **From-scratch mode**: the model is written first, checked with no app and no browser, and the app is then built to match it. The authored model stays the source of truth.
- Paint is the first consumer of the same surface, so there is one code path.

## Decisions (stage 0, confirmed by the owner)

- **Submodule only.** Consumers pin path.ux as a submodule, as the root CLAUDE.md says.
  - `package_dist.json` and `build_package_new.sh` ship only `scripts`, `package.json`, `types`, `dist` and `buildtools/eslint-rules`. The npm package has no runner, harness or views helper, and this plan does not add them.
  - Node refuses type stripping under `node_modules`, so `node main.ts` cannot run from an npm install anyway.
  - No `bin` entry. Invocation is `node <path.ux>/buildtools/uxmodel/main.ts --config <file>`, as `migration.mjs` is run today.
  - Consumers need Node 24 (type stripping on by default). Config files are erasable-syntax only: no enums, namespaces or parameter properties.
- **Out of v1:** touch gates, `--traces` and recorded-trace rules for consumers, `uxmodel init`, promoting paint's review rules into the library. Each is a later plan.
- **In v1:** the desktop snapshot gate, static model checks, rules and waivers, saved views, and the from-scratch mode.

## Findings (verified against source)

### Runner

- `plan.ts` hardcodes:
  - `RUN_DIR`, `VIEWS_OUT` and `SPEC_TRACES` under `paint/` and `playwright/paint/`;
  - the Playwright, vitest and esbuild entry paths (`node_modules/...`, relative to the root);
  - the build step `esbuild.mjs --paint`;
  - `UNIT_FILTERS` (`tests/uxmodel`, `tests/uxadapter`), `NOTIFICATION` and `SCHEMA_VIEW`;
  - the spec lists, and `playwright/paint` for the record run.
- `views.ts` hardcodes `VIEWS_DIR` (`tests/uxadapter/views`) and the `paint.*` trace view names. `git.ts` hardcodes the restored paths (`dist/`, `playwright/screenshots/`). `report.ts` prints `paint/artifacts/...` and `tests/uxadapter/views` in several messages, and `args.ts` USAGE says "Builds paint".
- `results.ts` is generic (`readPlaywright` takes a `testDir`). `run.ts` and `lock.ts` carry no paint paths.
- **`main.ts` roots itself at the path.ux checkout** (`dirname(import.meta.url)/../..`). A consumer would run the checker against path.ux itself.
  - It is a script with top-level await and is not importable. A `--config` option and a separate consumer root have to be built first.
  - `choosePort` and `servesCheckout` identify a server by checkout path. How `servesCheckout` fingerprints a consumer's server is unverified.
- The runner finds Playwright and vitest by walking up from the consumer's root, because the consumer's specs import `@playwright/test` themselves and two copies cannot be mixed. A consumer installs them at or above its root. This replaces the plan's first choice, which was path.ux's own copies.

### Playwright

- `playwright.config.ts` is path.ux's: its `testDir` is `./playwright`, its server is `pnpm serv <port>`, and its Mobile Chrome `testMatch` is a regex of paint spec names. A consumer needs its own config, so the harness ships a config fragment (`uxmodelPlaywrightConfig`) that carries the `PLAYWRIGHT_PORT` and `UXMODEL_OWN_PORT` handling.
- `playwright/paint/app.ts` and `build_guard.ts` import `PAINT_BUNDLES`, `RUN_DIR` and `servesCheckout` from `buildtools/uxmodel/`, and hardcode the source dirs for the "bundle newer than source" guard. Playwright workers do not receive the runner's parsed config, so the guard reads its settings from a JSON file the runner writes, named by an env var.
- Specs import `../../scripts/uxmodel/*`, `../../paint/*` and `../../tests/support/views` by relative path. Harness specs cannot.

### Specs

| Spec                                              | Verdict                                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `uxmodel_claims` (2.5 KB)                         | Mostly generic; hardcodes `"paint"` and `gotoApp`. First harness spec.                                        |
| `uxmodel_presence` (3.5 KB)                       | Generic in idea, paint-bound in content.                                                                      |
| `uxmodel_snapshots` (28 KB)                       | Mixed, mostly paint. The generic part is the check-each-snapshot loop and `findingsText` / `sizesText`.       |
| `uxmodel_requires`, `uxmodel_canrun_reads`        | Generic shape, bound to paint's `STATES` and expectations. The read-and-diff logic can move; the tables stay. |
| `uxmodel_schema` (27 KB)                          | Paint's hand tables. Stays in paint.                                                                          |
| `uxmodel_touch`, `_touch_sessions`, `_two_shells` | Paint-specific. Stay in paint; out of v1 for consumers.                                                       |

- The generic gate for a consumer is small: claims, presence, a snapshot-check loop, and `requires` over the consumer's own states.

### Surface

- `scripts/uxadapter/index.ts` exports `readApp`, `readSnapshot`, `Recorder`, `InUseTracker`, `ReadRecorder` and `schemaFromJSON`. It does not export `check`, `rulesFor`, `houseRules`, `schemaText` or `snapshotFromJSON`; specs import those by file.
- `houseRules` is in `scripts/uxmodel/mockapps/house_rules.ts` and is imported by `uxmodel_claims.spec.ts`, `uxmodel_rules.ts`, `uxmodel_run.ts`, tests and docs.
- `viewResult` (`tests/support/views.ts`) is generic apart from two hint strings that say `pnpm run uxmodel --update`. The views location is pinned by the runner and `views.ts`.
- Paint's rule files (`uxmodel_rules*.ts`) live in `playwright/paint/`, not under `paint/`.
- `paint/uxmodel/page.ts` mixes the generic `window` API (`readSnapshot`, `uxRecorder`, `readsNow`, `refusals`, `toolActivity`) with paint extras (`shapeTargets`, `measureTouch`, the clipboard). The ratio is unmeasured.

### Unverified, checked in stage 1

- Whether anything compares an authored model with a read one (drift). The from-scratch mode depends on it.
- Whether `esbuild.mjs`'s app list (`paint/app.ts`, `paint/uxmodel/page.ts`) needs a config route, or the consumer's own build command is enough.

## Design

### Config

A consumer writes `uxmodel.config.ts`, typed by `defineUxModelConfig` (imported with an explicit `.ts` specifier or a new `exports` entry, since `./*` needs the extension).

- `name`: used in view names (`<name>.schema.txt`) and artifact folders.
- `root`: defaults to the config file's folder.
- `build`: a command, plus the bundle paths it must leave newer than its start.
- `server`: a command with a `{port}` slot, or a static folder.
- `readerPage`: the page that loads the reader.
- `model`: for from-scratch mode, the module that exports the authored model.
- `rules`: a module exporting the rule list, the waivers and the profile.
- `protocols`: the protocols the app claims.
- `viewsDir`, `artifactsDir`, `restore`, `unit` (vitest filters; optional), `specs` (the consumer's own extra specs).

### Runner

- `main.ts` becomes importable (`run(argv, cwd)`), takes `--config`, and derives every path from the config's root.
- `plan.ts`, `views.ts`, `git.ts` and `report.ts` take their constants from the config. Paint's settings live in `uxmodel.config.ts` at the repo root, and `pnpm run uxmodel` keeps its output.

### Reader and harness

- `installReader({ ctx, states, declare, excludeTerms, stateExtras, protocols, snapshotExtras })` in `path.ux/uxadapter` installs the generic `window` API under its present names. Paint's `page.ts` shrinks to the extras.
- `path.ux/uxmodel/harness`: `openReader`, `readModel`, `takeSnapshots`, `checkSnapshots`, `viewResult` / `writeView`, and the Playwright config fragment.
- `path.ux/uxmodel` is a curated entry: `check`, `rulesFor`, `houseRules`, `schemaText`, the profiles, the predicate helpers, the library protocols and rules, and the JSON readers.

### From-scratch mode

- **Author first.** The consumer writes the model in the existing TypeScript language (`documentation/uxmodel/language.md` § A model by hand). The mock apps in `scripts/uxmodel/mockapps/` are the examples.
- **Static check, no browser.** `node <path.ux>/buildtools/uxmodel/main.ts --config ... --only model` loads the authored model and rules and runs `check` with no snapshot. This is the design loop: reachability, key conflicts, cancellable gestures, each proved or refuted over every state the model allows.
- **Drift, in two halves** (stage 1 found no model-against-model comparison; `sameShape` only merges declarations in `model.ts`).
  - **What the model declares and the app lacks or contradicts** already exists. `readSnapshot` takes a model, and the checker's `conformance.controls`, `conformance.keys`, `conformance.presence` and `conformance.requires` rules compare it with what the app shows. An authored model goes in where the read one goes in today, so this half needs wiring, not new checks.
  - **What the app has and the model never mentions** is new. `readApp` already lists registered tools no route names (`side.unrouted`) and controls it cannot describe (`side.undescribed`). The new step runs `readApp` against the authored model's commands, terms and controls and reports the read-only ones as `undeclared`. It compares only what an author can state (commands, terms, controls, keys, routes), not adapter detail such as `side.chrome`.
- **Building to the model.** The model's commands become the build list: each command is a ToolOp with the toolpath the model names. The scaffold step is documentation first, with a worked example, not a generator.
- **Handoff to retrofit.** Once the app is wired, the same config's `readerPage` and `states` turn on the snapshot gate, so the authored model and the read model are both checked in every run.
- The longer-term authoring language (`documentation/ux-authoring-language.md`) is a research report and out of scope. Its constructs would expand to this same model.

## Stages

Each stage is marked in place when done. No migration record is open; see stage 4 for when one is needed.

0. **Decisions** (done 2026-12-26). Owner confirmed the Decisions section as written.
1. **Audit remainder** (done 2026-12-26). Results:
   - Drift: see From-scratch mode. Half exists as snapshot conformance; the `undeclared` step is new.
   - `esbuild.mjs`: its app list is hardcoded to paint's two entries behind `--paint`. A consumer's `build` is its own command, so no config route is needed. Paint's config names `node buildtools/esbuild.mjs --paint`.
   - `servesCheckout`: writes a token file under `<root>/<runDir>/` and fetches it over HTTP from the port. A consumer's server must therefore serve the consumer's root, including its artifacts folder. Stage 3b states that as a rule for `server`, and fails with a message when the check fails.
   - `page.ts`: roughly half generic (`refusal`, `readsNow` and `termValue`, the tracker and recorder handling, tool activity, the `window` wiring). Paint's own are `shapeTargets`, the clipboard, `measureTouch`, the phone states, gesture notes and `appFingerprint`. `installReader` takes the generic half.
2. **Acceptance first** (done 2026-12-26).
   - Done 2026-12-26: baseline `pnpm run uxmodel` passed in 5 m 33 s at `d4246afd` (7 desktop tests, 4 touch tests, 172 unit files, notification). Paint's dry-run text for nine run variants is committed as `tests/buildtools/uxmodel/planGolden.test.ts` with its `golden/` files, which is the acceptance test for stage 3a.
   - Done 2026-12-26: `uxconsumer/` is a notes app (about 350 lines, three undoable ops, one editor, a menu, a hotkey) that imports only `path.ux` and `path.ux/uxadapter`. It has a copyable `build.mjs` (a consumer changes only its `PATHUX` line), a hand-written reader page that stage 5 replaces, a fourth typecheck pass in `pnpm run typecheck`, `format` globs, and `playwright/uxconsumer/smoke.spec.ts`, which reads the model and asserts no problems. `playwright.config.ts` needed no edit. `eslint.config.js` gained one block for the fixture's own data-path catalog, made by `pnpm run gen:paths:uxconsumer`.
   - Paint's gate after the fixture: PASS in 5 m 47 s, same counts. The fixture runs under `pnpm run uxmodel:fixture` and is not in the default gate.
   - What the fixture showed a consumer must do today, which stage 4a removes:
     - Declare each of the library's own tools as a `library only` sort. The fixture lists 34, from `graph.*` to `ui.marking_menu`, and two (`panzoom.pinch`, `ui.marking_menu`) were found only by a failing run.
     - Declare `app.undo()` and `app.redo()`: they have a `canRun` but no library declaration, and paint copies the library's unexported helpers in `paint/core/context.ts`.
     - Know to pass `excludeTerms: ["toolDefaults", "last_tool", "activeArea"]`, or the model fills with `toolDefaults.*` terms.
     - Expect the `simple` framework's "left alone" warnings for `saveFile` and `loadFile` when only `createNewFile` is overridden.
3. **Config and runner** (not started).
   - 3a (done 2026-12-26): `defineUxModelConfig` and `UxModelConfig` in `buildtools/uxmodel/config.ts`; the runner's files and `playwright/paint/build_guard.ts` read paint's settings from `uxmodel.config.ts` at the repo root. The config is at the root, not under `paint/`, because `paint/package.json` is the NW.js manifest and has no `"type": "module"`, so Node and TypeScript reject an ES module beneath it. Verified by the nine golden plans, byte-identical `--dry-run` output, typecheck, `lint:check` and `uxmodel_claims`.
   - 3b (done 2026-12-26): a consumer can run the checker from its own root.
     - `cli.ts` holds `runCli(argv, { config, root })`; `main.ts` is a thin loader with `--config <file>` (default `./uxmodel.config.ts`). The config's optional `root` is relative to the config file's folder. Lock, port, `servesCheckout`, spawn cwd, git, views and artifacts all use that root.
     - `tools.ts` finds Playwright and vitest by walking up from the root, and stops with a message naming what to install when one is missing. `plan.ts` takes them in its context, defaulting to the old paths so paint's output is unchanged.
     - A config may omit touch, unit, notification and trace parts. A part it lacks makes no step; `--traces` without a trace run is a usage error.
     - `build_guard.ts` is generic and takes its settings as a parameter. There is no JSON handoff, since Playwright workers import the config themselves. `playwright/paint/build_guard.ts` is a thin wrapper.
     - `serve.ts` is a generic static server on localhost only, since `servers/serv.js` is hardwired to path.ux's root. It answers `/__ready` with 200, which `uxmodelWebServer` waits on; Playwright's default `/` check waits 60 s when the root has no index page. `playwright.ts` holds `uxmodelPort`, `uxmodelHost` and `uxmodelWebServer`.
     - The fixture is a faithful consumer: its own root, `uxmodel.config.ts`, `playwright.config.ts` and `specs/smoke.spec.ts`; `pnpm run uxmodel:fixture` runs it through the runner.
     - Verified: the fixture passes through the runner in 4 s; 91 runner tests, including a golden for the fixture's plan; paint's dry-run output is byte-identical; typecheck and `lint:check` pass; paint's gate with `--serial` passed in 9 m 17 s (7 desktop tests, 4 touch tests, 172 unit files, notification). The default parallel gate was killed twice by the memory reaper, so run it in the foreground (`--serial`, with a 600000 ms timeout).
     - Gaps left for stage 4 and the docs: the fixture's configs and spec import the runner's helpers by relative path, which a real consumer needs a curated entry for; `config.restore` and the `changed` list line up only when the app root is the repo root; root-level `.ts` files in a consumer count as sources for the bundle guard; the consumer installs `@playwright/test` (and `vitest` for unit tests) at or above its root; the fixture's `sourceDirs` includes `../scripts` because it builds from path.ux's sources.
4. **Surface** (done 2026-12-26, with no migration record).
   - `scripts/uxmodel/index.ts` is `path.ux/uxmodel`, a list of named re-exports (about 70 names: the ones paint's own code imports from `scripts/uxmodel/`), pinned by `tests/uxmodel/entry.test.ts`. `package.json` exports `./uxmodel`, `./uxmodel/config`, `./uxmodel/playwright` and `./uxmodel/guard`.
   - `houseRules` is re-exported from `mockapps/house_rules.ts` and not moved. Moving it would be a structural change needing a record and edits to about 45 importers, to fix a folder name. Nothing structural happens in this plan so far, so no record is opened. Open one before the first commit that moves or deletes a file under `scripts/`, or moves an export between files.
   - The fixture now imports only `path.ux` entries, including its configs and spec; `tests/buildtools/uxmodel/consumerImports.test.ts` fails when it reaches path.ux by a path or by an export key that `package.json` does not name.
   - `viewResult` moved in stage 5 to `buildtools/uxmodel/view_file.ts`, and the harness re-exports it.
   - `documentation/uxmodel/index.md` no longer says the checker has no package entry.
   - 4a: **Library declarations** (done 2026-12-26, with no migration record).
     - `scripts/uxadapter/library_declarations.ts` exports `libraryToolSorts` (the 35 tools the barrel registers), `libraryAvailability` and `libraryFinishesLater` (undo and redo) and `LIBRARY_EXCLUDED_TERMS`.
     - The adapter applies the library's sorts to a registered, unrouted tool the app did not sort, and `readApp` always excludes the library's context terms. An app's own sort wins.
     - `simple.mapToolstack(api, st, extra?)` in `scripts/simple/toolstack_api.ts` maps the toolstack with `canUndo` and `canRedo` from `app_ops`. It needs no `additions.md` entry, since `simple` is already a barrel name.
     - Paint dropped its copied `canUndo` and `canRedo`, its 17 hand-listed library sorts, its undo and redo availability lines and its `excludeTerms`. It keeps `dropped` through `extra`. The fixture's declarations went from 76 lines to 22.
     - `tests/uxadapter/libraryDeclarations.test.ts` holds the sort list equal to the tools the library registers.
     - Results: typecheck and `lint:check` clean, 418 unit files pass, and the paint specs pass (7 desktop, 4 touch, notification) with `tests/uxadapter/views/` unchanged.
5. **Reader helper and generic specs** (done 2026-12-26, with no migration record).
   - `installReader(options)` in `scripts/uxadapter/reader.ts` installs `readsNow`, `toolActivity`, `refusals`, `readSnapshot`, `inUseNow`, `readLiveNow` and `uxRecorder` on the window, under the names paint already used. The app's own parts are options: `protocols`, `declared`, `snapshotExtras` and `noteRecording`.
   - Paint's `page.ts` lost about 200 lines to it and keeps `readPaintModel`, the state functions, the clipboard, `shapeTargets` and `appFingerprint`. The fixture's `page.ts` uses it too.
   - `path.ux/uxmodel/harness` (`playwright/uxmodel/harness.ts`, so the root typecheck pass covers it) has `openReader`, `readModel`, `checkClaims`, `takeSnapshots` and `checkSnapshots`, and re-exports `viewResult`. It imports no test framework. Each spec asserts with its own `expect`.
   - Paint's claims spec calls `readModel` and `checkClaims`. The fixture has `specs/harness.spec.ts`, which reads, checks claims, takes a snapshot in each state and checks them.
   - Not done here: the `requires` and presence specs stay paint's. The snapshot loop of paint's own spec is 28 KB of paint steps and is not generic, so the harness carries the loop a consumer needs and paint keeps its own. `PlaywrightConfig` stays in `path.ux/uxmodel/playwright`.
   - The harness spec's "no broken conformance" assertion was not shown to fail on a planted fault.
   - Results: typecheck clean, the related unit tests pass after the fixture's plan golden gained the new spec, the fixture passes (2 tests), and paint's specs pass (7 desktop, 4 touch, notification) with the saved views unchanged.
6. **Rules and waivers** (done 2026-12-26, with no migration record).
   - `scripts/uxmodel/rule_set.ts` gives `UxRules` (`rules`, `waivers`, `profile`), `defineUxRules` and `ruleSetOf(model, name, own)`, which puts the waivers on the model and adds the app's rules after the house rules and the claims' rules. All three are in the `path.ux/uxmodel` entry, and `tests/uxmodel/entry.test.ts` and `tests/uxmodel/ruleSet.test.ts` pin them.
   - The config gained an optional `rules`: the module that default-exports the app's `UxRules`. The harness takes it as `CheckOptions.rules`. The runner does not read it yet; the static `--only model` step in stage 7 will.
   - Paint's four rule files moved from `playwright/paint/` to `paint/uxmodel/` as `rules.ts`, `rules_custom.ts`, `rules_touch.ts` and `rules_touch_custom.ts`. They import only `path.ux/uxmodel` and `path.ux/uxadapter`, and the curated entry already held every name they need, so it did not grow. `paintDesktopRules` is built with `ruleSetOf`.
   - The fixture has `uxmodel/rules.ts` with one custom rule (`notes.removals-undoable`), and its harness spec checks that the rule is evaluated and proved.
   - Documentation paths in `documentation/uxmodel/` and `documentation/uxrecorder.md` follow the move. How a consumer writes a rule is for stage 8's guide.
   - Results: typecheck (four passes) and `lint:check` clean, 206 unit files in `tests/paint`, `tests/uxmodel` and `tests/buildtools` pass, the fixture passes, and paint's specs pass (7 desktop, 4 touch, notification) with the saved views unchanged. `--traces` was not run; the moved files are checked by the typecheck and their unit tests.
7. **From-scratch mode** (done 2026-12-26, with no migration record).
   - **Authoring.** The `path.ux/uxmodel` entry grew by the names a model is written with: `Model`, `scope`, `kind`, `state`, `fact`, the type builders, the predicate builders and `schemaToJSON`. `tests/uxmodel/entry.test.ts` pins them. The fixture's `uxmodel/model.ts` is a full authored model of the notes app.
   - **Static step.** The config's optional `model` names the module, and the run gains a part `model`. Its step runs `playwright/uxmodel/model.spec.ts` under a config of its own with no browser, no build and no server, and `--only model` runs nothing else. A config with no `model` makes no step, and paint's dry-run plans are byte-identical.
   - **Drift, both ways.** `undeclaredIn` lists what the app has and the model lacks, and `unbuiltIn` what the model declares and the app lacks, each by kind (command, term, control, key) with waivers named `undeclared` and `unbuilt`. `undeclaredText` leads with the count by kind. The harness has `undeclaredFor`, `unbuiltFor` and `againstAuthored`, which puts the authored schema where the read one goes, so the snapshot conformance rules judge the app against the design.
   - **Why `unbuilt` was added.** `conformance.keys` is a trace rule, so the snapshot half does not catch a key the model declares and the app lacks. A planted `ctrl+K` was missed by the snapshot check and caught by `unbuiltFor`.
   - **Shown to bite.** A model lacking a button fails the `undeclared` assertion, a declared key the app lacks fails `unbuilt`, and a design with commands that have no menu or button fails the static step with `house.every-command-is-visible`.
   - **Not done:** the scaffold generator, which the plan already left as documentation. The design-first workflow is written up in stage 8's guide. The `undeclared` count for a young app is shown by `undeclaredText` and not yet by the runner's report.
   - Results: typecheck and `lint:check` clean, 103 runner tests and the new unit tests pass, the fixture passes with the model step and 3 specs, and paint's desktop gate passes (7 tests, notification) with the saved views unchanged.
8. **Docs** (done 2026-12-26).
   - `documentation/uxmodel/consumers.md` covers what a consumer needs, the files, the config, the reader page, what to declare, the specs and harness, rules and waivers, starting from a design, and what is not covered. It is linked from `index.md`, `running.md` and `CLAUDE.md`.
   - The consumer gaps found along the way are in its last two sections: no touch or trace gates, keys judged only by traces, no npm package, `restore` and the changed list lining up only at the repo root, root-level `.ts` files counting as sources, and the checkout's `scripts` in `sourceDirs`.
   - Not verified: a consumer outside the path.ux checkout. The guide says so, and names how Playwright transpiles files reached through a link as the likeliest surprise.
9. **Close a migration record** (done 2026-12-26). None was opened. No file under `scripts/` was deleted or renamed, no export moved between files, and no barrel name was removed. `houseRules` stayed in place, and the files that moved (`tests/support/views.ts`, paint's rule files) are outside `scripts/`. `lint:migrations` passes.

## Deferred

- Touch gates and `--traces` for consumers.
- `uxmodel init` and a `bin` entry.
- Promoting paint's generic review rules into the library.
- An npm-installed consumer, which needs a compiled runner.

## Risks

- The generic spec part is small, so stage 5 is mostly new harness code rather than a split.
- The `window` API is a contract between the reader and paint's specs and recorder; stage 5 changes no names.
- The `undeclared` step may flood on a young app, since everything registered is undeclared at first. It reports a count by kind first and lists on request, and the model can waive a tool with a reason.
- Adding `uxconsumer/` to the gate adds minutes to a 5.5-minute run, so it starts on demand.
- A consumer in a worktree, or on a busy port, relies on the lock and port logic keying on the consumer's root rather than path.ux's.
