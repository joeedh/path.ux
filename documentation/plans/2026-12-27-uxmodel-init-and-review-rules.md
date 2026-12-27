# UX model: `init` and library review rules

Two items deferred by [the consumer plan](2026-12-26-uxmodel-for-consumers.md).

## Goals

- **Review rules:** a consumer gets paint's app-independent review rules from `path.ux/uxmodel` instead of copying them.
- **`init`:** one command writes the files a consumer needs, for an existing app or one written model first.

## Status

Each stage is checked off here when it is done.

- [x] 1. Classify the rules (done 2026-12-27)
- [x] 2. Add the library rules (done 2026-12-27)
- [x] 3. Switch paint to them (done 2026-12-27; the trace rule run passed in stage 10)
- [x] 4. Use them in the fixture (done 2026-12-27)
- [x] 5. Rule docs (done 2026-12-27)
- [x] 6. `init` command (done 2026-12-27)
- [x] 7. Templates and the drift test (done 2026-12-27)
- [x] 8. Prove it in a scratch folder (done 2026-12-27)
- [x] 9. `init` docs (done 2026-12-27)
- [x] 10. Gate, `todos.md` and close (done 2026-12-27; `pnpm run uxmodel --traces --serial` passed in 24 m 48 s, with 551 of 551 record tests and the trace rule run's 3 of 3)

## Pressure test

A fresh-context agent read the first draft against the code. What it found, and what changed:

- **`init` cannot go through the normal path.** `main.ts` loads `uxmodel.config.ts` before it dispatches, and `parseArgs` rejects unknown flags. `init` is a branch in `main.ts` that runs before the config loads, with its own small parser.
- **The file list was short.** It left out `build.mjs` and the app's `tsconfig.json`.
- **`page.ts` and `declarations.ts` are partly the app's.** They import the app's entry, tool paths and kinds. They are templated as skeletons, and a test marks the app's regions.
- **The "throws if left" idea needed a design.** A throw at module scope breaks the page load and the spec times out with no message. The throw goes where the harness reports it. The marker is `INIT-TODO`, since `CLAUDENOTE:` is for scratch comments that must not ship.
- **Several rules were wrongly called generic.**
  - `refusalText`, `refusal-clears` and `quietPress` read paint's `lastRefusal` term.
  - `typedValueSteps` reads `toolstack.cur`, the recorder's wordings and `prop:` names.
  - `removalsUndoable` is a constant with paint's list, not a function.
  - `missingState` is a helper that only paint's staying rules use.
- **Name collision.** Paint has a private `reviewRules(model)`, so the library bundle needs another name.
- **Ids.** An `id` option keeps every id in paint's views, `FROM_REVIEW`, a waiver in `rules_touch.ts` and `uxmodel_review_static.spec.ts`.
- **Migration records.** None is forced: `path.ux/uxmodel` is `scripts/uxmodel/index.ts`, not the `pathux` barrel, the new names are additions, and the moved code is outside `scripts/`. The pressure test checked this.

## Part A: review rules in the library

### Classification

Final after stage 1. The first pass, from reading the check functions:

- **Generic as written:**
  - `distinctNames(text)`
  - `hotkeyText(text)`
  - `tooltipNamesHotkey(text)`
  - `boundKeysHeld(model)`, which rests on the recorder's "saw the key and did not prevent it" wording
- **Generic with a parameter:**
  - `removalsUndoable`, which becomes a function of the command ids, `removalsUndoable(ids)`
  - `refusalText`, `refusal-clears` and `quietPress`, with the refusal term's path as an option (`refusal`, no default) and the rule left out when the model has no such term. Stage 1 read all three: apart from the term's name they hold nothing of paint's. `quietPress` keeps its two ids as `<prefix>.quiet-press.*`, from an `id` prefix option
- **Stays in paint, decided in stage 1:**
  - `typedValueSteps`. Its logic is generic, but it reads the `toolstack.cur` term, the recorder's `by widget` and key wordings and `prop:` field names, and it is the largest and most delicate rule. Moving it is deferred until a second app needs it.
- **Stays in paint:**
  - the route rules that name paint's tools and scopes
  - `selectionSteps`
  - `brushSettingsUndoAlike`
  - `newBrushCopiesActive`
  - `blurHidesColor`
  - `paint-mode-hides-shape-edits`
  - `new-keeps-unsaved-work`
  - `target-size`
  - `missingState`, which only those use

### Decisions

- **Ids:** paint keeps its `paint.*` ids. A library rule takes an `id` option, defaulting to `house.<name>`.
- **Text:** a moved rule's `why` and `text` are copied byte for byte. Stage 3 diffs the rules text output before and after.
- **Opt in:** nothing is added to a consumer's rules unless it asks. The entry exports the rules and one bundle, `houseReviewRules(model, options)`, which returns the generic ones for a consumer to list. It takes the control texts, since some rules need them.
- **Helpers:** the shared helpers (`termOf`, `firstLine`, `list`, `ControlTexts`) move with the rules into `scripts/uxmodel/`. Paint imports `termOf` from the library, since the rules that stay use it too.
- **Where:** `scripts/uxmodel/review_rules.ts`, split by kind if it passes 35 KB. `tests/uxmodel/entry.test.ts` pins `Object.keys` of the entry exactly, so each new value name is added to its list. Type-only names do not appear there.
- **Paint's imports:** `tests/paint/typed_value_steps.test.ts`, `rules_touch.ts` and the review spec import from paint's rule files. Stage 3 updates each import. Paint's rule files keep no re-exports.
- **No migration record.**

### Stages

1. **Classify.** Read `typedValueSteps`, `refusal-clears` and `quietPress` against the fixture's model, finish the table above in this plan, and note which U-codes each library rule keeps.
2. **Add the library rules.** Create `review_rules.ts` and export the rules and `houseReviewRules` from the entry, with unit tests: one passing and one failing model for each rule. Paint is untouched, so this commit builds on its own.
3. **Switch paint.** Paint imports the library rules with its own ids, and its rule files shrink. Check:
   - `pnpm run uxmodel` (the full gate, 600000 ms timeout)
   - `tests/uxadapter/views/` unchanged
   - the rules text output the same before and after
   - paint's rule unit tests
4. **Use them in the fixture.**
   - `uxconsumer/uxmodel/rules.ts` replaces `notes.removals-undoable` with the library's `removalsUndoable`, and adds `distinctNames`, `hotkeyText` and `tooltipNamesHotkey`.
   - The fixture has no hotkeys and one control per command, so each of those gets a breakage that makes it fail: a duplicate label, a hotkey text with a mismatched join, and a tooltip that names no key. The notes app gets those temporarily, and they are not committed.
   - The fixture runs the `model` and `desktop` parts only, so the trace rules (`refusalText`, `boundKeysHeld`, the refusal rules) are covered by unit tests alone. The plan says so.
5. **Rule docs.** `consumers.md` § Rules and waivers lists the library rules and how to opt in, and no longer implies a consumer writes its own copies of them. § What it does not cover yet names which trace rules need `--traces`.

### Stage 4 findings

- **The rules needed the control texts.** `rules(model)` got none, so `defineUxRules` now passes `rules(model, side)`, where `side.text` comes from the reader's output (empty for the static model step). `ruleSetOf` takes it as a fourth argument, and the harness fills it in.
- **The text rules found real faults in the notes app on their first run:** the Add button's tooltip did not name its hotkey, which the fixture now fixes.
- **A library quirk:** `HotKey.buildString` in path-controller writes a chord with two modifiers as "Ctrl + Shift+N", so `hotkeyText` reads two styles and fails on the library's own redo key. It is left out of the fixture, with the reason in its rules file. A waiver cannot stand in for it, since the static model step has no texts and would call the waiver stale. Changing `buildString` is a library change that alters menu text in paint's views, so it needs the owner's say and is not part of this plan.
- **Mutation checks:** a tooltip without its key fails the fixture's spec, and so does a duplicate label (`menu.Notes label "Add Note"`). The trace rules are covered by unit tests only.

## Part B: `uxmodel init`

### Behaviour

- **Command:** `node <path.ux>/buildtools/uxmodel/main.ts init [--dir <folder>] [--name <app>] [--model]`.
  - `main.ts` checks for `init` first, before it loads a config, and runs it with its own parser. A `package.json` script `uxmodel:init` does the same for this checkout.
  - `--dir` is the app's root, default the current folder.
  - `--name` is the app's name, default the folder's name.
  - `--model` also writes an authored model and a `model` entry in the config.
- **Writes:**
  - `uxmodel.config.ts`
  - `build.mjs`, a copy of the fixture's with the path.ux location as its one setting
  - `tsconfig.json`, extending the checkout's
  - `uxmodel/page.ts`, `uxmodel/index.html`, `uxmodel/declarations.ts` and `uxmodel/rules.ts`
  - `uxmodel/model.ts`, with `--model`
  - `specs/smoke.spec.ts`, `specs/harness.spec.ts` and `playwright.config.ts`
- **Skeletons:** `page.ts` and `declarations.ts` import the app's own entry, tool paths and kinds, so each is written with the generic `installReader` and `readApp` wiring real and the app's parts (`states`, `kinds`, the entry import) left as marked regions.
- **Never overwrites.** A file that exists is left alone and listed as skipped, and the command exits 0 when the rest was written. There is no `--force`.
- **Marker:** an app-specific line is marked `INIT-TODO`. No explicit throw was needed: the page's import of the app's start function does not resolve until the app has one, so the build fails and names it. A test checks that no template contains `CLAUDENOTE`.
- **Prints what to do next:** the lines to fill in, and the command to run.

### Decisions

- **Templates:** files named `*.tmpl` under `buildtools/uxmodel/templates/`, with `{{name}}` and `{{pathux}}` placeholders, and `init:if model` lines for the parts only a model needs, so the typechecker and prettier skip them.
- **Kept in step with the fixture:** each template is filled with the fixture's values and compared with the fixture's real file. Both sides are masked between `// init:begin app` and `// init:end app` lines first, which the fixture's files carry around the app's own parts. The test is in `tests/buildtools/uxmodel/`.
- **Typechecks:** a second test fills the templates and runs `tsgo --noEmit` over the output, with and without `--model`. The tsconfig template cannot set `erasableSyntaxOnly`, because path.ux's own sources use enums, so that is not tested.
- **No `bin` entry and no npm package.** Unchanged from the consumer plan.

### Stages

6. **Command.** The `init` branch in `main.ts`, its parser, the write-without-overwrite logic and the report, with unit tests on a temp folder: files written, existing files skipped, `--model` adds the model, a bad flag is refused.
7. **Templates.** Write the templates from the fixture's files, add the `init:begin` and `init:end` markers to the fixture, and add the two tests.
8. **Prove it.** In a scratch folder, copy only the notes app's own sources, run `init --model`, fill in the marked lines, set `PATHUX` by hand, and run `--only model` and then the specs. Say in the stage whether the scratch folder is a copy or a link to the checkout. Playwright's handling of `.ts` files reached through a link is still unverified, so this may find a runner problem; if it does, fix it in this plan. Exit criterion: every hand fix is folded back into stage 7's templates and the drift test passes again.
9. **`init` docs.** `consumers.md` § The files starts from `init`, and `running.md` lists the command. `CLAUDE.md` changes only if its build list needs a line.

### Stage 8 findings

The scratch folder held only the notes app's own sources, a git repo, and junctions for the checkout (at `extern/path.ux` and in `node_modules`), Playwright and esbuild. It is a copy of the sources and links to the checkout. After `init --model` and filling the app's lines, the static model step, the build and three desktop specs passed. What it found, all fixed:

- **No git repository gave a raw stack trace.** The runner now says the root is not inside a repository, and exits 3.
- **A package that is not `"type": "module"` broke the static model step.** Playwright loads the app's modules as CommonJS, and a dynamic `import()` wrapped the default once more. `model.spec.ts` unwraps it.
- **The same package type broke `playwright.config.ts`** through `import.meta.dirname`, and then `path.ux/uxmodel/playwright`, which used `import.meta.url` to find `serve.ts` and imported `READY_PATH` from `serve.ts`. Playwright transpiles every file outside `node_modules`, `.mjs` included, so none can use `import.meta`. `uxmodelWebServer(root, serve)` takes the server script's path, `READY_PATH` has its own module, and the config templates pass the path.
- **`serve.ts` did nothing when started through a link.** Its "am I the main script" test compared `process.argv[1]` with the real path. It compares real paths now.
- **The template model was incomplete.** It lacked the `menu` and `menu.File` scopes and the node that opens the menu. A test now loads the written model and holds it to the static rules.
- **The tsconfig template** needs path.ux's `scripts/global.d.ts` and the library's `lib` settings, and cannot set `erasableSyntaxOnly`.

Not tried: another platform, a layout where the checkout is not at a fixed folder below the root, a package manager other than the junction setup used here, and the touch gate.

## Close

10. **Gate.**
    - Run `pnpm run typecheck`, `pnpm run lint:check`, `pnpm run test`, and the full `pnpm run uxmodel` with a 600000 ms timeout, since `--serial` hides load flakes.
    - Tick `todos.md` for anything this plan finishes.
    - Tick the stage boxes in Status.
    - Commits are terse bullets with the attribution lines. Every commit passes typecheck, test and lint, so stage 2 lands before stage 3.

### The `--traces` run

Two runs and an attempt at a third were killed by the memory reaper at the default worker count, which is half the logical cores. The fourth ran with `UXMODEL_WORKERS=4 VITEST_MAX_WORKERS=4` and a 10 GB pagefile, and passed. `UXMODEL_WORKERS` is read by `playwright.config.ts` and caps Playwright's workers; vitest's own `VITEST_MAX_WORKERS` caps its pool.

## Risks

- **Over-promoting:** a rule that reads paint's own terms ends up in the library and fails elsewhere. Stage 1 reads each, and stage 4 runs the rules on a second app.
- **Rule ids in views and waivers:** the `id` option avoids it, and stage 3 checks the views are unchanged.
- **Templates drift from the fixture:** the stage 7 tests.
- **`init` in a repo that has some of the files:** it skips and says what it skipped. Merging is out of scope.
- **Stage 8:** may find a runner problem with links, as above.

## Deferred

- Touch gates and `--traces` for consumers.
- `typedValueSteps` in the library.
- npm-installed consumers and a `bin` entry.
- `init` for an app whose files partly exist (a merge).
