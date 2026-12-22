# One command for the UX model checker

A design for `pnpm run uxmodel`, a single command that builds paint, runs the UX model checker's
specs and tests, and reports which views changed and what to do next. Nothing here is built yet.

## Contents

<!-- toc -->

- [Why](#why)
- [Measurements](#measurements)
- [The design in brief](#the-design-in-brief)
- [Behaviour](#behaviour)
  - [Where it runs from](#where-it-runs-from)
  - [Default steps](#default-steps)
  - [The parts `--only` selects](#the-parts---only-selects)
  - [Concurrency and the port](#concurrency-and-the-port)
  - [Ctrl-C and hard kills](#ctrl-c-and-hard-kills)
  - [`--update`](#--update)
  - [`--traces`](#--traces)
- [Reporting](#reporting)
  - [What the terminal shows](#what-the-terminal-shows)
  - [What agents read](#what-agents-read)
  - [Exit codes](#exit-codes)
- [Stages](#stages)
  - [Stage 1. One view helper, and LF views](#stage-1-one-view-helper-and-lf-views)
  - [Stage 2. A paint-only build](#stage-2-a-paint-only-build)
  - [Stage 3. The command's frame](#stage-3-the-commands-frame)
  - [Stage 4. The default run](#stage-4-the-default-run)
  - [Stage 5. The report](#stage-5-the-report)
  - [Stage 6. `--traces`](#stage-6---traces)
  - [Stage 7. A guard for hand-typed spec runs](#stage-7-a-guard-for-hand-typed-spec-runs)
  - [Stage 8. Documentation](#stage-8-documentation)
- [Pressure test](#pressure-test)
- [Questions for the owner](#questions-for-the-owner)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

## Why

- The checker runs inside five Playwright specs on two projects and about 170 vitest files.
  Running it by hand took four commands, each with a pitfall that fails silently:
  - Two Playwright runs at once compete for the dev server and write the same views.
  - `reuseExistingServer` can test another checkout's server on the same port without saying so.
  - `pnpm run build` rewrites the tracked `dist/pathux.*` files.
  - `UPDATE_VIEWS=1` wrote LF over CRLF views, marking unchanged files modified.
  - `tests/paint/notification.test.ts` can pass against a stale committed `paint.schema.txt`.
  - vitest started from the wrong directory runs another checkout's tests.
  - Without a build, the specs load an old `paint/dist/uxmodel.js`.
  - The `html` reporter opens a browser on failure, and an agent's shell waits on it.
  - The specs print several kilobytes of JSON to stdout, which buries the result.

## Measurements

Taken on 2026-12-22 in this worktree on a 16-core Windows machine, one Playwright run at a time,
all passing on a clean tree.

| Step                                                            | Wall time | Notes                                   |
| --------------------------------------------------------------- | --------- | --------------------------------------- |
| `pnpm run build` (no `paint/dist` yet)                          | 2 s       |                                         |
| vitest, `tests/uxmodel tests/uxadapter` plus notification, cold | 3 m 59 s  | 173 files, 1599 tests                   |
| the same, run again                                             | 4 m 01 s  | a second run is no faster               |
| vitest, `tests/paint/notification.test.ts` alone                | 11-18 s   | 2 tests                                 |
| desktop gate specs, `--project=chromium`                        | 2 m 03 s  | longest `uxmodel_snapshots`, 1.9 m      |
| touch gate specs, `--project="Mobile Chrome"`                   | 4 m 58 s  | longest `uxmodel_touch_sessions`, 4.9 m |
| all five specs in one run, both projects                        | 4 m 55 s  | longest `uxmodel_touch_sessions`, 4.8 m |
| that run with vitest (172 files, no notification) beside it     | 5 m 00 s  | vitest finished in 4 m 09 s             |
| the five other single-declaration specs (question 10)           | 8 m 15 s  | `writes` 8.1 m; others 2-9 s            |

- The build is cheap enough to run every time, so the command never decides whether it is stale.
- One Playwright run over both projects costs 4.9 minutes; two in a row cost 7.0, because each
  spec is one long test and the desktop ones fit inside the touch sessions.
- Running vitest beside Playwright added about 5 seconds to each and every test passed, so the
  default run takes about 5 minutes instead of 11. That is one sample; the touch sessions are
  timing-sensitive, so `--serial` stays.
- No paint spec writes `playwright/screenshots/`. Paint's two screenshots go to `test-results/`;
  only `basic`, `gallery` and the richtext specs write the tracked folder.

## The design in brief

- **Name.** `pnpm run uxmodel`, mapped to `node buildtools/uxmodel/main.ts`.
- **Default run.** Build paint, then the gate specs (both projects, one invocation) beside the
  vitest uxmodel and uxadapter tests, then the notification test. About 5 minutes.
- **Flags.** `--update`, `--traces[=all]`, `--only desktop|touch|unit`, `--port <n>`,
  `--serial`, `--dry-run`, `--verbose`.
- **Safety.** A per-checkout lock; a port nothing answers on, or a busy one only if it proves it
  serves this checkout; restore of `dist/` and `playwright/screenshots/` files the run dirtied.
- **Report.** A step table, the stale views, numbered next steps, and the same facts in
  `paint/artifacts/uxmodel/run/last-run.json`.

## Behaviour

### Where it runs from

- The command finds the checkout root from `import.meta.url` (two folders up), not the current
  directory, and starts every child with that `cwd`. vitest also gets `--root <root>`.
- Children are spawned as `process.execPath` with the tool's entry file
  (`node_modules/vitest/vitest.mjs`, `node_modules/@playwright/test/cli.js`,
  `buildtools/esbuild.mjs`; all three exist), never through `pnpm exec` or a shell. So
  `"Mobile Chrome"` needs no quoting, and the child pid is the real process.
- Each child gets the parent's environment plus what its step needs, including
  `PLAYWRIGHT_HTML_OPEN=never` and `--reporter=list,json`.
- When `CI` is set, the config uses retries and one worker, which is much slower; the command
  warns.
- The command imports only Node built-ins and its own folder. Node does not strip types under
  `node_modules`, where the `path.ux` self-link resolves, and the library uses extensionless
  imports and enums that Node cannot run. The view comparison is reimplemented in a few lines.

### Default steps

1. **Preflight.** Take the lock and choose the port (below). Empty
   `paint/artifacts/uxmodel/views/`, so a fresh copy from an earlier run is never reported.
   Record `git status --porcelain` for the tree and hash every file under `tests/uxmodel/` and
   `tests/uxadapter/`.
2. **Build.** `node buildtools/esbuild.mjs --paint` (stage 2) writes only `paint/dist/` and the
   ignored `dist/paint/`. Then `paint/dist/uxmodel.js` and `paint/dist/app.js` must both be newer
   than the step's start, or the run exits 3.
3. **Specs and unit tests, side by side** (after one another with `--serial`).
   - Playwright runs the gate specs with `--project=chromium --project="Mobile Chrome"` and
     `--output=paint/artifacts/uxmodel/run/<step>-results`, since each invocation empties its
     output folder and a shared `test-results/` would lose a first run's error context.
   - vitest runs `tests/uxmodel tests/uxadapter` with `--includeTaskLocation`, so its JSON has
     line numbers.
   - They share no files. The desktop specs write `paint/artifacts/uxmodel/paint.schema.json`
     and `snapshots/`, the touch specs `paint/artifacts/uxmodel/touch/`, and vitest writes
     nothing except under `-u`. No vitest test opens a port.
4. **Notification test**, after Playwright, since it reads `paint.schema.txt`.
   - Skipped, with the reason, when the fresh `paint.schema.txt` differs from the working-tree
     file.
   - If the schema spec failed before writing its view, staleness is unknown; the test runs and
     the report says the schema was not checked.
   - Under `--update` the schema spec has already rewritten the file.
5. **Restore.** Paths under `dist/` or `playwright/screenshots/` that were clean and are now
   dirty get `git checkout --`, listed in the report. No step should touch them; this is a
   safety net. Any other tracked file the run dirtied is listed, not restored. Views are never
   restored, since a changed view is the result.
6. **Report**, then exit.

### The parts `--only` selects

| `--only`  | Playwright                                                                         | vitest                                        |
| --------- | ---------------------------------------------------------------------------------- | --------------------------------------------- |
| `desktop` | `uxmodel_schema`, `uxmodel_snapshots` on `chromium`                                | `notification.test.ts`                        |
| `touch`   | `uxmodel_touch`, `uxmodel_touch_sessions`, `uxmodel_two_shells` on `Mobile Chrome` | none                                          |
| `unit`    | none (and no build, no server)                                                     | `tests/uxmodel tests/uxadapter`, notification |

- `--only` takes a comma list (`--only desktop,unit`).
- The notification test goes with `desktop`, whose schema spec writes what it reads.
- If question 10 is accepted, `desktop` also gets four fast single-declaration specs.
- `--only` with `--traces` is a usage error; the record run covers every paint spec anyway.

### Concurrency and the port

- **The lock.** `paint/artifacts/uxmodel/run/lock`, created with `wx`, holds the command's pid,
  its start time, and the pid of each child as it starts. A second run exits 3 with "another
  `pnpm run uxmodel` is running in this checkout (pid N, started T)".
  - If the command's pid is gone and no child pid is alive, the lock is stale: say so, remove
    it, go on.
  - If a child pid is alive, the earlier run was killed hard and left Playwright or vitest
    running. Exit 3, naming the pids and `taskkill /pid <pid> /T /F`.
  - A lock older than 60 minutes is stale with a warning, since Windows reuses pids. The longest
    run is under 30 minutes.
  - Removed in a `finally` and on `SIGINT`. Hand-typed Playwright runs do not take it.
- **The port.** Without `--port`, search up from 5070 for a port nothing answers on. Chromium
  refuses 5060 and 5061 (SIP) with `ERR_UNSAFE_PORT`, found on the first real run; the search
  skips its blocked ports, and a blocked `--port` exits 3.
  - A bind test is not enough. `pnpm serv` listens on `localhost`, which resolves to `::1`
    here, and a bind to the default address or `127.0.0.1` succeeds while it holds the port
    (measured). The probe connects to `::1` and `127.0.0.1`, and the port is free only when both
    refuse and a bind to `localhost` succeeds.
  - The command passes `PLAYWRIGHT_PORT` and `UXMODEL_OWN_PORT=1`, which stage 3 makes turn
    `reuseExistingServer` off. If another checkout takes the port between the probe and
    Playwright's start, Playwright fails with "port already used" instead of reusing it.
  - Playwright starts and stops `pnpm serv` itself, as today.
- **A busy `--port`.** The command writes a random token to
  `paint/artifacts/uxmodel/run/server-id-<token>.txt` and fetches it through the port. `serv.js` serves
  any file under its checkout root, so only this checkout's server answers with the token. On a
  match the run goes ahead without `UXMODEL_OWN_PORT`; otherwise it exits 3 with "port N is
  served by another checkout or program; pass a different --port or leave it out".
- After the last Playwright step the port is probed again. If something still answers, the
  report names the pid (`netstat -ano` on Windows, `lsof` elsewhere).

### Ctrl-C and hard kills

- **Ctrl-C.** On Windows the console sends it to every attached process, so Playwright and
  vitest start their own teardown.
  - The command waits up to 10 seconds for its children, since killing at once races
    Playwright's server shutdown. A second Ctrl-C skips the wait.
  - It then runs `taskkill /pid <pid> /T /F` on any child still alive. `/T` misses a grandchild
    whose parent already exited, which is why the port is probed afterwards.
  - Then restore, release the lock, exit 130.
  - Elsewhere children start with `detached: true` and are killed by process group. On Windows
    they are not detached, which would open a console window each.
- **A hard kill** (an agent's shell timing out, `Stop-Process`) runs no handler, so the children
  keep running. The next run finds their pids in the lock.
- **Agents.** A default run takes about 5 minutes and `--traces` about 20. The documentation
  tells agents to set a 600000 ms timeout and to run `--traces` in the background.

### `--update`

- Sets `UPDATE_VIEWS=1` for Playwright and the notification test, and passes `-u` to vitest so
  the mock-app file snapshots in `tests/uxmodel/views/` regenerate.
- `-u` also rewrites inline snapshots in test source (`tests/uxmodel/tracerules.test.ts` and
  `tests/uxmodel/pressure-claude/c/probes.test.ts` today). The report lists every file under
  `tests/uxmodel/` and `tests/uxadapter/` whose hash changed, with line counts.
- The stage 1 helper writes a view only when its content changed, so an `--update` that changes
  nothing leaves the tree clean.
- An `--update` run still fails when a check other than a view comparison fails.
- The next steps it prints: read `git diff tests/uxadapter/views tests/uxmodel`, decide for each
  changed line whether you meant it, and commit the views with the change that caused them.

### `--traces`

- `--traces` (or `--traces=desktop`) runs the desktop trace pair after the build and the unit
  tests. `--traces=all` adds the Mobile Chrome pair.
- First the command empties `playwright/paint/spec-traces/` (git ignores it). The record run
  never deletes traces, so a renamed spec would leave its old one behind. And `spec_traces.ts`
  writes `schema.json` and `text.json` only when they are missing, so without emptying, the
  trace run would read an older app's schema.
- **Record.** `UXMODEL_RECORD_SPECS=1` over `playwright/paint` on `chromium` (and `Mobile
Chrome` with `all`, in the same invocation; phone traces go to `spec-traces/phone/`).
  - It runs the gate specs too, so the separate gate step is dropped, once stage 6 shows the
    views match under recording.
  - It also runs `uxmodel_writes` and `uxmodel_canrun_reads`, so `--traces` is the run that holds
    `paint.writes_unseen.txt` and `paint.canrun_reads.txt`.
- **Trace run.** `UXMODEL_TRACE_RUN=1` over `uxmodel_trace_run.spec.ts` (plus
  `uxmodel_touch_trace_run.spec.ts` with `all`), in one invocation.
- A non-checker spec that fails while recording fails the command (exit 1), since its trace is
  partial. The report lists it under "recording", apart from checker findings.
- With `--update`, `UPDATE_VIEWS=1` goes to the trace run and to the record run's gate views.

## Reporting

### What the terminal shows

- One line per step as it starts and ends (`build ... ok (2 s)`). The children's output goes to
  a log per step under `paint/artifacts/uxmodel/run/`, or also to the terminal with `--verbose`.
- A step that fails without writing its JSON (missing browser, config error, port in use)
  prints its log's last 20 lines, since nothing else would say why.
- At the end, a block that starts with a fixed line an agent can search for:

```text
== uxmodel: FAIL (5 m 04 s) ==
build                        ok       2 s
desktop specs (chromium)     FAIL     2 m 01 s   1 of 2 tests failed
touch specs (Mobile Chrome)  ok       4 m 52 s
unit (vitest)                ok       4 m 08 s   172 files
notification                 skipped  paint.schema.txt is stale

Stale views (fresh copies in paint/artifacts/uxmodel/views/):
  tests/uxadapter/views/paint.schema.txt    +4 -1
  tests/uxadapter/views/paint.findings.txt  +2 -0   distinct findings by status: violated 3 -> 5

Other failures: none

Next:
  1. Read what changed:
       git diff --no-index tests/uxadapter/views/paint.schema.txt paint/artifacts/uxmodel/views/paint.schema.txt
  2. For each changed line, decide whether you meant it (documentation/uxmodel/running.md, Saved views).
  3. If you meant them all: pnpm run uxmodel --update, then git diff tests/uxadapter/views
Logs: paint/artifacts/uxmodel/run/
```

- Stale views come from the fresh copies stage 1 writes, compared with the working-tree files
  with line endings normalised. The counts come from the command's own line diff.
- A stale mock-app view is a vitest file-snapshot failure, read from `snapshot.filesUnmatched`
  in vitest's JSON and listed with the views.
- Findings views also show the `distinct findings by status` header before and after.
- Any other failure is listed with its spec, test title, first error line, and a rerun command:
  - Playwright: `pnpm exec playwright test <file>:<line> --project=<name> --reporter=list`, with
    `PLAYWRIGHT_PORT` in front. Without `--reporter=list` the `html` reporter can hang an
    agent. Playwright's JSON paths are relative to `testDir`, so `playwright/` is prefixed.
  - vitest: `pnpm exec vitest run --root . <file> -t "<name>"`, the name regex-escaped.
  - The environment prefix is in Git Bash form, or PowerShell form (`$env:X=...; `) on Windows
    outside Git Bash (no `MSYSTEM`). `--dry-run` follows the same rule.
- Next steps: none on a pass; other failures before stale views, since regenerating over a real
  failure hides it; a trace view's step says `--update --traces`; exit 3 names what blocked the
  run and the one fix.
- A step not run shows as `skipped` with the reason, never `ok`.

### What agents read

- `paint/artifacts/uxmodel/run/last-run.json`, written on every run:
  - the arguments, port, commit, dirty flag and whether `CI` was set;
  - per step its status (`pass`, `fail`, `skipped`), duration, log path and failures, each with
    file, line, project, title, first error line and rerun command;
  - `views` (changed views with fresh copies and line counts), `restored`, `changed` (other
    tracked files the run dirtied) and `exitCode`.
- The terminal block ends with this path, so a paint agent's brief can say "run
  `pnpm run uxmodel`; on failure read `last-run.json`".
- Results come from Playwright's `json` reporter (`PLAYWRIGHT_JSON_OUTPUT_FILE`) and vitest's
  (`--reporter=default --reporter=json --outputFile.json=<file>`), both checked against the
  installed Playwright 1.63 and vitest 4.1.11.

### Exit codes

| Code | Meaning                                                                 |
| ---- | ----------------------------------------------------------------------- |
| 0    | every step that ran passed                                              |
| 1    | a test failed or a view is stale (or a spec failed while recording)     |
| 2    | a usage error; prints the usage text                                    |
| 3    | could not run: the lock was held, the port refused, or the build failed |
| 130  | interrupted by Ctrl-C                                                   |

## Stages

Each stage is its own commit, passes `pnpm run typecheck`, `pnpm run test` and
`pnpm run lint:check`, and brings the unit tests for what it adds, in `tests/buildtools/uxmodel/`
with `// @vitest-environment node`. A folder named `tests/uxmodelCommand/` would be swept into
the command's own unit step, because vitest's file filters match by substring.

### Stage 1. One view helper, and LF views

Status: done (`edd2af70`).

- `view` (snapshots, touch) and `holdView` stay as two-line wrappers over `viewResult`, so callers
  did not change. `ViewRun` gained a `hint`; the touch sessions pass the default run's.
- All seven use `expect.soft`. In the schema spec that lets the drivers run against a changed
  schema, which reports more and depends on nothing in the view.
- Checked: the gate specs pass; two edited views are both reported in one run; `UPDATE_VIEWS=1`
  on the desktop specs and the notification test leaves `git status` clean.

- Seven places hold a view to its file. Three are helpers (`view` in `uxmodel_snapshots.spec.ts`
  and `uxmodel_touch_view.ts`, `holdView` in `uxmodel_trace_view.ts`); four are inline
  (`uxmodel_writes.spec.ts`, `uxmodel_canrun_reads.spec.ts`, the schema spec,
  `tests/paint/notification.test.ts`). Replace them with one helper in `tests/support/views.ts`
  that imports no test framework.
  - `viewResult(file, text, hint)` returns `{ file, fresh, committed, same }`. Callers assert
    with `expect.soft(fresh, message).toBe(committed)`, so every stale view in a test is
    reported in one run.
  - With `UXMODEL_VIEWS_OUT` set (an absolute path), it writes `fresh` to `<dir>/<basename>` on
    every call. The basenames are all distinct.
  - Under `UPDATE_VIEWS=1` it writes the file only when the content, line endings aside, changed.
  - A missing file is stale. Today the touch helper compares with `""` and the notification test
    writes the file; both change.
  - The message is `<file> is stale; rerun with UPDATE_VIEWS=1, or <hint>`, the hint being
    `pnpm run uxmodel --update`, or `--update --traces` for trace views. The schema spec's bare
    comparison gains it.
- Check that `expect.soft` does not change what each spec does after a stale view; keep a hard
  `expect` where a later step depends on it. The schema spec holds its view mid-test, before the
  per-control drivers.
- Add `tests/uxadapter/views/*.txt text eol=lf` to `.gitattributes`, as `tests/uxmodel/views/`
  has, and widen its comment.
  - The index already holds LF, so no blob changes. Prettier does not read `.txt`.
  - CRLF working copies keep working, since every comparison strips CR.
  - For LF working copies, delete then check out:
    `rm tests/uxadapter/views/*.txt && git checkout -- tests/uxadapter/views`. A bare
    `git checkout --` leaves files git sees as unmodified alone (checked in a scratch repo).
    Only with no uncommitted view edits.
- Acceptance: the gate specs and notification test pass; one edited line in each of
  `paint.findings.txt` and `paint.sizes.txt` makes the snapshots spec report both;
  `UPDATE_VIEWS=1` on a clean tree leaves `git status` clean.

### Stage 2. A paint-only build

Status: done. With `paint/dist/` deleted, the build wrote both bundles, left `git status`
clean, and the gate specs passed on them (`9b8e82d5`).

- Add `--paint` to `buildtools/esbuild.mjs`: build `paint/app.ts` (into the ignored
  `dist/paint/`, copied to `paint/dist/`) and `paint/uxmodel/page.ts` (into `paint/dist/`), and
  skip the library bundle, `dist/pathux.meta.json` and the Playwright host.
- Nothing under `paint/` or `playwright/paint/` loads `dist/pathux.js` or
  `playwright/host/dist/` (grep). Paint imports `path.ux`, which the `exports` map resolves to
  `scripts/pathux.ts`, so esbuild bundles source.
- Acceptance: on a clean tree the build leaves `git status` clean and the gate specs pass.

### Stage 3. The command's frame

Status: done.

- `git.ts` also hashes the test folders, and `spawn.ts` keeps the live children for Ctrl-C.
- Checked: both dry runs print the expected commands; a lock held by a live pid, and one left by
  a dead run with a live child, both exit 3 with the pids; a 404 server on `--port` exits 3, and
  this checkout's `pnpm serv` goes ahead without `UXMODEL_OWN_PORT`. (`63d1c435`)

- Files in `buildtools/uxmodel/`, TypeScript run by Node's type stripping:
  - `main.ts`, the entry; `args.ts`, arguments into a typed `RunOptions` plus the usage text;
  - `plan.ts`, pure, turning `RunOptions` into ordered `Step` records (name, argv, env, log,
    dependencies, whether it may run beside another), which the tests and `--dry-run` use;
  - `lock.ts`; `port.ts`, the probe and identity check, on `node:http` rather than `fetch`
    (vitest's default `happy-dom` environment replaces `fetch`); `spawn.ts`; `git.ts`.
- Node's limits, checked on 24.22: imports name the `.ts` file; a type-only import needs
  `import type`, or it fails at runtime; no `enum`, `namespace` or parameter properties; no
  `tsconfig` `paths`.
- Wiring, so the first `.ts` file in `buildtools/` is checked from the start:
  - `buildtools/uxmodel/tsconfig.json` with `allowImportingTsExtensions`, `erasableSyntaxOnly`,
    `verbatimModuleSyntax`, `noEmit`, `types: ["node"]` and no DOM lib, run as a third
    `typecheck` pass.
  - The root `tsconfig.json` gains `allowImportingTsExtensions` (it is `noEmit`). Its pass
    follows imports from `tests/`, and later `playwright/paint/`, into these files, and their
    `.ts` specifiers are an error there otherwise.
  - ESLint's `projectService` finds the nested tsconfig. Add `buildtools/**/*.ts` to the block
    giving `buildtools/**/*.mjs` Node globals.
  - Add `buildtools/uxmodel/**/*.ts` and `tests/buildtools/**/*.ts` to the `format` globs.
  - `"engines": { "node": ">=22.18" }`, the first release to strip types without a flag.
  - `playwright.config.ts`: `reuseExistingServer: !process.env.CI && !process.env.UXMODEL_OWN_PORT`.
  - `"uxmodel": "node buildtools/uxmodel/main.ts"`. pnpm 10 passes `--update` through without
    a `--`.
- Tests: `args` (each flag, comma lists, `--traces=all`, each usage error including `--only`
  with `--traces`); `plan` (default, `--serial`, each `--only`, `--update`, pinning `--root`,
  `--reporter=list,json`, `--output`, `--includeTaskLocation`, `PLAYWRIGHT_HTML_OPEN`,
  `PLAYWRIGHT_PORT`, `UXMODEL_OWN_PORT`); `lock` (free, live, dead pid, live child pid, age);
  `port` (a server on `::1` only is busy; the identity check against a test server answering
  the right token, a wrong one, and 404).
- Acceptance: `--dry-run` and `--dry-run --only touch --port 5070` print the expected commands;
  a second run during a first exits 3; `--port` on another checkout's server exits 3, and on
  this checkout's own `pnpm serv` goes ahead.

### Stage 4. The default run

Status: done.

- Without `--verbose` a child writes to its log file directly, not through a pipe.
- On Windows a hard kill takes Playwright with it (libuv's kill-on-close job), but its `pnpm serv`
  survives. So the lock also records the port: a run that finds a stale lock whose port this
  checkout still serves exits 3 naming the server's pid, and puts the stale lock back.
- Checked: default 5 m 31 s, exit 0, tree clean; `--only desktop` with `paint/dist/` deleted
  2 m 13 s; `--only touch` 4 m 55 s; `--only unit` 4 m 20 s. Ctrl-C (a console event sent to a
  run in its own console) exited 130 with the lock gone and nothing on the port. `Stop-Process`
  mid-Playwright made the next run exit 3 naming the orphaned server. (`404d1697`)

- Wire § Default steps and § Ctrl-C and hard kills. Restore runs in a `finally`.
- Tests: the Playwright and vitest JSON readers, on trimmed real reports saved as fixtures.
- Acceptance:
  - A clean tree exits 0 in about 5 minutes (9 with `--serial`) and leaves `git status` clean.
  - Each `--only` runs only its part. A deleted `paint/dist/` is rebuilt and the run passes.
  - Ctrl-C during Playwright exits 130, leaves nothing on the port, and removes the lock.
  - `Stop-Process` on the command during Playwright makes the next run refuse, naming the pids.

### Stage 5. The report

Status: done.

- A failure's error is its first error that is not a stale view, so a test that failed only on
  views is listed with the views, not under other failures.
- The headline is `PASS`, `FAIL`, `BLOCKED` (exit 3) or `INTERRUPTED`.
- Checked, on scratch edits since reverted: a changed `paint.schema.txt` plus a failing
  `expect` in the claims spec gave FAIL, listed the view, skipped the notification test, and gave
  a rerun command that reproduced the failure pasted into Git Bash and PowerShell. A generated
  vitest rerun with parentheses in the name ran that one test in both. `--only desktop --update`
  rewrote the view and left `git status` clean; then a plain `--serial` run passed in 9 m 01 s.
  (`820b8074`)

- `report.ts` formats a `RunResult` with pure functions; `views.ts` compares fresh copies with
  the working tree and counts lines.
- Tests: `views` (CRLF-only differences are the same, line counts, the header line); `report`
  fixtures for a pass, a stale view, a failure plus a stale view, a skipped step, a step with no
  JSON, and exit 3, pinning the terminal block.
- Acceptance, on scratch edits reverted afterwards: a schema change gives FAIL, lists
  `paint.schema.txt` and skips the notification test; a broken invariant is listed with a rerun
  command that works pasted into Git Bash and PowerShell; `--update` then a plain run passes.

### Stage 6. `--traces`

Status: done, except the timed run.

- With `--traces` (desktop) the record run covers only chromium, so the touch gate specs run as
  their own step after the trace run. `--traces=all` records them on Mobile Chrome instead.
- Checked: the nine gate specs, on both projects with `UXMODEL_RECORD_SPECS=1`, wrote all eight
  gate views identical to the committed ones (5.0 m), which settles question 5.
- Not run: `--traces` itself (about 17 minutes) and `--traces=all`. The brief for this work asked
  for `--dry-run --traces` only, so the acceptance timing and a clean-tree pass are still open.

- Wire § `--traces`. Tests: the `plan` cases for `--traces`, `--traces=all`, `--traces --update`.
- Acceptance: `--traces` on a clean tree exits 0 in about 17 minutes, keeps today's views, and
  leaves `git status` clean; the gate views under recording match a plain run's;
  `--traces=all` adds the Mobile Chrome pair.

### Stage 7. A guard for hand-typed spec runs

Status: done.

- The guard is a worker fixture in `playwright/paint/app.ts`, with the checks in
  `playwright/paint/build_guard.ts`. The identity check writes a token file per call, since the
  workers check at once.
- Checked: a touched `paint/core/theme.ts` failed the claims spec with "paint/dist is older than
  the source"; a server answering 404 on 5056 failed it naming the port; a richtext spec passed
  (9) with paint's build stale; the default run passed in 5 m 33 s with the guard in every worker.

- A worker-scoped automatic fixture in `playwright/paint/app.ts`, which 59 of the 62 paint specs
  import. A `globalSetup` would also fire for the richtext and gallery specs. The other three
  read traces and do not load the bundle.
  - It fails with "paint/dist is older than the source; run pnpm run build" when
    `paint/dist/uxmodel.js` or `app.js` is missing or older than the newest `.ts` or `.js` under
    `paint/` or `scripts/`, skipping `paint/dist/`, `paint/artifacts/` and `node_modules/`.
  - It runs the identity check from `port.ts`. Playwright starts the `webServer` before any
    worker, so the server is up.
- Acceptance: touching a source file after a build makes a paint spec fail with the message; a
  run against another checkout's server fails; a richtext spec run is unaffected.

### Stage 8. Documentation

Status: done.

- `running.md` opens on the command, with new sections for the report and for running a spec by
  hand; the root `CLAUDE.md` lists the three forms and the agent timeout; `debugging.md` has the
  unsafe port and the orphaned server.
- `findings.md` and `uxadapter.md` describe a spec's own `UPDATE_VIEWS=1`, which still holds.
- No brief for paint agents is in the repo; that rule lives in the owner's own notes.

- Rewrite running.md's opening and § On every commit to paint around the command, keeping the
  raw commands, labelled, for debugging one spec.
- Add it to `CLAUDE.md`'s Build block, with when to use `--update` and `--traces` and the agent
  timeout.
- Point the paint-agent brief at it: "run `pnpm run uxmodel` before every commit; on failure
  read `paint/artifacts/uxmodel/run/last-run.json`".
- Add what it handles and what it does not (hand-typed runs, shared CPU, orphans after a hard
  kill) to `documentation/debugging.md`.

## Pressure test

A fresh read on 2026-12-22 against the code, Playwright 1.63, vitest 4.1.11 and Node 24.22. Each
finding is folded into the sections above.

- The port probe missed `pnpm serv` on `::1`; now a connect probe to both addresses, and
  `UXMODEL_OWN_PORT` stops a port taken after the probe from being reused.
- No paint spec writes `playwright/screenshots/`; the restore stays as a safety net.
- The paint-only build is enough. Playwright and vitest share no files, but
  `tests/uxmodelCommand/` would match the unit filter, so the tests live in
  `tests/buildtools/uxmodel/`, and each Playwright step gets its own `--output`.
- Fresh copies from an earlier run would be reported, so preflight empties the folder.
- Node's type stripping is narrower than assumed (enums, untyped type imports, extensionless
  imports, nothing under `node_modules`); hence the limits, `verbatimModuleSyntax`, `engines` and
  the no-outside-imports rule. The root typecheck needed `allowImportingTsExtensions`.
- happy-dom replaces `fetch`, so `port.ts` uses `node:http`.
- `git checkout --` does not rewrite clean files, so the LF step deletes first.
- `-u` rewrites inline snapshots in test source; every changed file there is reported.
- `paint.writes_unseen.txt` and `paint.canrun_reads.txt` were outside the default run (question 10).
- The seven view copies differed on a missing file; the helper treats missing as stale.
- Playwright's JSON paths are `testDir`-relative and vitest's lines need `--includeTaskLocation`.
- Rerun commands pass `--reporter=list`, escape `-t`, and use the current shell's syntax.
- A `globalSetup` guard fires for every Playwright run, so the guard is a paint fixture.
- Ctrl-C and hard kills were underspecified; § Ctrl-C and hard kills covers them.

## Questions for the owner

The owner accepted every recommendation on 2026-12-22:

1. Name: `uxmodel`, matching the folder and the docs.
2. Vitest beside Playwright by default, `--serial` as the fallback; serial becomes the default if
   a touch session fails under load even once.
3. TypeScript rather than `.mjs`, so the report code is type-checked.
4. A lock per checkout, not per machine; revisit if load failures show up.
5. `--traces` drops the separate gate step once stage 6 shows the views match under recording.
6. A non-checker spec failing in the record run fails `--traces` (exit 1), listed apart.
7. Add `eol=lf` for `tests/uxadapter/views/`.
8. Leave the rest of `tests/paint` out of the default run.
9. Build stage 7's guard now, as a paint fixture.
10. Add `uxmodel_canrun_reads`, `uxmodel_requires`, `uxmodel_claims` and `uxmodel_presence` to
    `desktop`; leave `uxmodel_writes` (8.1 minutes) to `--traces`.
11. Accept `allowImportingTsExtensions` in the root tsconfig.
12. After a hard kill, refuse and print the `taskkill` command rather than stop orphans.
13. `--update` passes `-u` to vitest, with every rewritten file reported.
