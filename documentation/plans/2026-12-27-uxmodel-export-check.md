# `uxmodel export` and `uxmodel check`

## Goal

- A consumer can save the model that a running app describes, and later hold that file to the app's rules with no browser.
- `export` runs the app's reader page in a browser and writes the model it reads to a JSON file.
- `check` reads that file and reports the checker's static findings against the app's rules, in Node alone.
- Both are commands of the CLI in [the CLI plan](2026-12-27-uxmodel-cli.md), and both use the runner's lock, port, steps and report.

## Why a file

- A committed export shows in a diff what the app's UX description changed.
- `check` can run in CI, or on a machine with no Chromium, against the last export.
- An export taken from a running app is the model the app really has, which an authored model only claims.

## Decisions

- **The export file holds `{ "uxmodelExport": 1, "name": <app>, "output": ModelOutput }`.**
  - `output` is what `readModel` returns: `schema`, `side` (which holds the control texts the text rules need) and `problems`. All of it is JSON-safe: `schemaToJSON` lists its non-finite numbers, and `side` is strings.
  - Two-space indentation and a trailing newline, so a diff reads well. There is no timestamp, so a re-export of an unchanged app is byte-identical.
  - `export` fails, naming the cause, when the reader reports no states, because a model read from no state would pass `check` for the wrong reason.
  - The write is atomic: a temporary file in the same folder, then a rename. A failed read leaves the previous export alone.
- **Each command has its own options type, parser and plan. `RunOptions` is not touched.**
  - `ExportOptions`: `config`, `out`, `port`, `dryRun`, `verbose`, `help`. `CheckOptions`: `config`, `from`, `dryRun`, `verbose`, `help`.
  - Each has its option spec in the engine of the CLI plan, so `--update`, `--traces`, `--only` and `--serial` are unknown arguments to both.
  - `commands.ts` and `main.ts` dispatch the two new words, and `masterUsage` is aligned for the longer name.
  - `main.ts` pre-parses each command with its own parser, so `export --out x` is not refused by the run parser.
- **The files are named in the config, and paths on the command line are resolved against the working folder.**
  - `reader?: { page: string; read?: string }`. `page` is relative to the app's root and may carry a query. `read` is the window function, `readAppModel` if omitted. `ReaderPage.ready` is a function and cannot be in a config, so `export` waits for the reader's own `readSnapshot`, which is the default.
  - `protocols?: string`, a module relative to the root that default-exports the `ProtocolDef[]` the app's claims name, as `rules` and `model` do. Without it `check` uses what `modelOf` uses when it is given none, `[Selection]`.
  - `exportFile?: string`, relative to the root. The default is `<artifacts>/export/model.json`. The artifacts folders of paint and the fixture are ignored by git, so an app that wants to commit its export sets `exportFile` or passes `--out`.
  - `--out` and `--from` are resolved against the working folder before they go into `UXMODEL_*`, posix-normalized, because the steps run with the root as their folder.
- **`export` is the build, then one Playwright step.**
  - The step is a library-owned spec, `playwright/uxmodel/export.spec.ts`, under a library-owned config, `export.config.ts`. The config reads `UXMODEL_ROOT` for the folder to serve and starts the server with `uxmodelWebServer(root, serve)`, where `serve` is `buildtools/uxmodel/serve.ts` found with `import.meta`. That is safe here because path.ux is a module package.
  - The step's environment is built by the same helper as the other Playwright steps, so it carries `PLAYWRIGHT_PORT` and `UXMODEL_OWN_PORT`.
  - The spec opens `<host>/<page>`, with a leading slash and backslashes removed, then reads with `openReader` and `readModel` from the harness.
  - It reuses the lock, the port choice, the git requirement and the restore of `run`, and has its own result file, `<run>/export-run.json`. It does not wipe the views folder, check stale views or write `last-run.json`.
- **`check` is one no-browser Playwright step, with no port, no build, no lock and no git requirement.**
  - It needs Playwright only. It runs under the library's no-browser config, whose `model.config.ts` moves `testMatch` into two projects: `model` and `check`. The `model` project runs the same spec as before.
  - The spec is built on `checkClaims`, which already passes `side.text` to the rules, so the harness does not change. It asserts what the fixture's harness spec asserts of the read model: `output.problems` is empty, the model's problems are empty, `notProved` is empty and no finding is violated.
  - It does not take snapshots, so the conformance rules are not run. The report says it checked the static tier.
  - A pre-check in Node, before Playwright starts, exits 3 with the fix for: a missing file ("run `uxmodel export` first"), a file with no `uxmodelExport` or a version this runner does not know, a `name` that differs from the config's, and a claim that names a protocol the config does not supply.
  - It warns, and does not fail, when the file is older than the newest source file under the config's build source folders, since the export may no longer describe the app.
- **`init` writes `reader` in the config and the `export` and `check` lines of its "Next" text.** The notes fixture's config gets the same `reader`, line for line, because a test compares the template with it.
- **No `bin`, no new barrel name, and nothing under `scripts/` changes.** CLAUDE.md is not edited; the commands are documented in `documentation/uxmodel/`.

## Stages

- [x] 1. Config, options and plans (done 2026-12-27)
  - `reader`, `protocols`, `exportFile` in `UxModelConfig`, and a helper that gives the export file's path.
  - `ExportOptions`, `CheckOptions`, their option specs and parsers, and `planExport` and `planCheck` as pure plans, with `--dry-run` text.
  - Gate: unit tests of the parsers and the plans, including a config with no `reader`.
- [x] 2. The specs (done 2026-12-27; the fixture exported and its export checked through Playwright)
  - `export.config.ts`, `export.spec.ts`, `check.spec.ts`, and the `check` project in `model.config.ts`.
  - The atomic write, the empty-states refusal and the export file's format live in one small module that the spec and the pre-check share.
  - Gate: the notes fixture exports, and the file checks, through a Playwright run.
- [x] 3. The runners and the commands (done 2026-12-27)
  - `runExport` and `runCheck`, the pre-checks and the staleness warning, and dispatch in `commands.ts` and `main.ts`.
  - Gate: subprocess tests of the usage errors, of a missing file and of a config with no `reader`.
- [x] 4. The fixture, `init`, docs and the gate (done 2026-12-27; the gate passed with 4 workers, the suite has 430 files, and the scratch consumer outside the checkout exported and checked)
  - The fixture config and the template get `reader`. The docs describe the workflow and its limits.
  - Gate: typecheck, `lint:check`, `pnpm run test`, `pnpm run uxmodel` with 4 workers, and the scratch consumer outside the checkout.

## Not changing

- The flags and the steps of `run`, and `RunOptions`.
- `model.spec.ts`, and what the `model` project runs.
- What `readApp`, `readModel`, `modelOf` and `checkClaims` return.
- Paint's own config gets no `reader`: its rules live in its specs, so a `check` there would run the house rules only, and no parity is claimed.

## Risks

- **A `.ts` rules module cannot be imported by plain Node,** because `scripts/uxmodel` imports without extensions. `check` runs as a Playwright spec, which transpiles, so it needs Playwright but no browser.
- **The exported schema depends on the states the reader drove,** so it records what was read and `check` takes no snapshots.
- **Playwright loads the app's `rules`, `protocols` and `model` modules as CommonJS** when the app's package is not a module, and the spec unwraps a doubled `default`, as `model.spec.ts` does.
- **A `protocols` module and the library's `Selection` must be the same module instance.** Under a linked checkout `path.ux/uxadapter` and a relative import could be two copies. The scratch consumer checks it.
- **A stale export passes `check` for the wrong reason.** The mtime warning covers the common case. A rebuilt app with an unchanged source would not warn, and the docs say to export first.
- **A `retries` setting under `CI` re-runs the export spec.** The write is atomic and idempotent, so a retry is safe.

## Migration record

- **None needed.** The new config fields are optional, `scripts/` does not change, and the commands are run by path. A rename of a config field or a change to `ModelOutput` would need one.

## Pressure test

A fresh-context review found 4 high, 7 medium and several low findings. Each is folded in above:

- **`mode` on `RunOptions` did not fit.** Each command has its own options and plan, and the run parser does not pre-parse them.
- **`check` asserted less than the harness.** It builds on `checkClaims` and asserts `output.problems`, the model's problems, `notProved` and no violation, so `checkModel` does not change.
- **The `protocols` default and wiring.** The file's claims are checked against the supplied protocols before Playwright starts, and the module-instance risk is listed.
- **`check` clobbered `last-run.json` and needed git and the lock.** It has its own result file, or none, and takes no lock and no repo.
- **The export step's wiring.** `UXMODEL_ROOT`, the port variables, the URL form and `ready` are stated.
- **`model.config.ts` does change.** `testMatch` moves into two projects.
- **Paths, atomic writes and a committable default.** Resolved in the CLI, written atomically, and `exportFile` names a committed path.
- **Bad and stale files, and an empty `states` list.** Pre-checks exit 3, and `export` refuses an empty list.
- **Tests that need a browser.** The unit tier tests the parsers and plans, and the browser path is in the Stage 2 and Stage 4 gates.

## Findings while building

- **A mutation that changes nothing passes.** The first duplicate-label test edited a control with no command, which `distinctNames` skips. The check failed correctly once two commands in one scope shared a label, and the failure named the rule and the subject.
- **The report shows only the first line of an error,** so `check.spec.ts` throws one message that names the first three faults, where `expect(...).toEqual` gave "deep equality".
- **The tool lookup came before the file pre-check,** so a missing or bad file reported "cannot find @playwright/test" in a folder with no Playwright. The file is checked first now.
- **`markdown-toc` rewrites the TOC of unrelated documents,** so the two it touched were restored before the commit.
- **`model.config.ts` changed,** as the review said: `testMatch` moved into two projects.
