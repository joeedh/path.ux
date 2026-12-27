# Running the UX model checker

The specs that run the checker, the commands to run on each commit, the saved views and when to
regenerate them, and traces. This page is part of [the UX model guide](index.md).

The checker runs inside Playwright specs and vitest tests, which read the app, run `check`, and
compare the findings with a committed view. `pnpm run uxmodel` runs all of them in the right order
and prints one report.

## Contents

<!-- toc -->

- [On every commit to paint](#on-every-commit-to-paint)
- [On a machine short of memory](#on-a-machine-short-of-memory)
- [Reading the report](#reading-the-report)
- [Running a spec by hand](#running-a-spec-by-hand)
- [The rule run over traces](#the-rule-run-over-traces)
- [In Node, without Playwright](#in-node-without-playwright)
- [The mock apps](#the-mock-apps)
- [Saved views](#saved-views)
- [Traces and recordings](#traces-and-recordings)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

## On every commit to paint

```bash
pnpm run uxmodel
```

- It builds paint, runs the gate specs on both projects, the checker's vitest files and
  `tests/paint/notification.test.ts`, and takes about five and a half minutes on a clean tree.
- It picks its own port and starts its own server, holds a lock so two runs in one checkout cannot
  overlap, and restores the tracked `dist/` and `playwright/screenshots/` files it touched.
- A repo other than path.ux runs the same runner with its own config: see [Using the UX model in your own app](consumers.md).
- `--only model`, `--only desktop`, `--only touch` or `--only unit` runs one part. `model` exists only for an app whose config names an authored `model`: it checks that model alone, with no build and no browser, and is the design loop of an app written model first. `--serial` runs the parts one
  after another, for a loaded machine (about nine minutes).
- `--update` rewrites the stale views and the mock apps' snapshots; read the diff afterwards, as
  [Saved views](#saved-views) says.
- `--dry-run` prints the steps and their commands without running them.
- The command line has a command word, `main.ts [command] [options]`, and `run` is the default, so `pnpm run uxmodel --traces` is `main.ts run --traces`:
  - `run` is everything above;
  - `init [--dir <folder>] [--name <app>] [--pathux <folder>] [--model]` writes the files an app needs, and loads no config. See [the files](consumers.md#the-files);
  - `export [--out <file>]` and `check [--from <file>]` save the model a running app describes and hold the saved file to the app's rules with no browser. See [Exporting the model, and checking it](consumers.md#exporting-the-model-and-checking-it). Each has its own options, so `--update`, `--traces` and `--only` do not apply to them, and each writes `export-run.json` or `check-run.json` in the log folder, not `last-run.json`;
  - `help [command]` shows the commands, or one command's options. `--help` and `-h` before any other argument are the master help, and `run --help` is the run help. Neither loads a config.
- An unknown option or command is a usage error: it exits 2 and prints the usage before any config is looked for. A word with no dash is a command or an error. `--traces all` is not `--traces=all`, and a command word after an option, as in `--update run`, is refused.
- The exit code is 0 for a pass, 1 for a failure or a stale view, 3 when the run could not start
  (a busy lock, a port another program holds), and 130 after Ctrl-C.
- An agent should give the command a 600000 ms timeout.

Then the usual gate: `pnpm run typecheck`, `pnpm run lint:eslint:check`, `pnpm run lint:prose`,
and `pnpm run test` for a library change.

## On a machine short of memory

- The record step of `--traces` runs 551 specs across as many Playwright workers as half the cores,
  each with its own Chromium, and the unit step runs vitest's pool beside them. On a machine with
  about 14 GB the operating system's memory pressure could end the run partway.
- `UXMODEL_WORKERS=4` caps Playwright's workers, and `VITEST_MAX_WORKERS=4` caps vitest's:

  ```bash
  UXMODEL_WORKERS=4 VITEST_MAX_WORKERS=4 pnpm run uxmodel --traces --serial
  ```

- `--serial` runs the steps one after another, which lowers the peak further. A 10 GB page file
  helped as well on the machine where this was found.
- With neither variable set, the worker counts are the defaults, and CI still runs one worker.

## Reading the report

The report starts with `== uxmodel: PASS ==`, `FAIL`, `BLOCKED` or `INTERRUPTED`, then a row per
step. Below that:

- **Stale views** lists each view whose fresh copy differs from the file, with its line counts and
  the change in the `distinct findings by status` header.
- **Other failures** lists each failing test with its first error and a command that reruns that
  test alone, written for the shell the command was started from.
- **Next** says what to do, in order.

Logs for each step and `last-run.json`, which holds all of the report, are in
`paint/artifacts/uxmodel/run/`.

## Running a spec by hand

- Run `pnpm run build` first. Each paint spec fails at once if `paint/dist/uxmodel.js` or
  `paint/dist/app.js` is older than the source under `paint/` or `scripts/`, or if the server on
  the port belongs to another checkout.
- Run one Playwright command at a time. Two at once compete for the server and write the same
  views and artifacts.
- `PLAYWRIGHT_PORT=<n>` moves the server off a port another checkout uses. The config starts
  `pnpm serv <port>` itself and stops it at the end, or reuses a server already listening there.
- The build rewrites the tracked `dist/pathux.*` files, and some specs rewrite
  `playwright/screenshots/`. Restore them with `git checkout -- dist playwright/screenshots` if you
  are not committing them.

The gate specs:

| Spec                             | Project       | What it checks                                                                                           | View it holds                                                                 |
| -------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `uxmodel_schema.spec.ts`         | chromium      | the schema against a walk of the page and tables written from source; one real input per writing control | `paint.schema.txt`                                                            |
| `uxmodel_snapshots.spec.ts`      | chromium      | 52 snapshots, each checked with the house rules, the `Selection` rules and the invariants                | `paint.findings.txt`, `paint.sizes.txt`                                       |
| `uxmodel_touch.spec.ts`          | Mobile Chrome | the touch shell's model, and the touch rule set on each phone state at two sizes                         | `paint.touch-schema.txt`, `paint.touch-findings.txt`, `paint.touch-sizes.txt` |
| `uxmodel_touch_sessions.spec.ts` | Mobile Chrome | recorded sessions through real touches                                                                   | `paint.touch-trace-findings.txt`                                              |
| `uxmodel_two_shells.spec.ts`     | Mobile Chrome | that one model serves both shells                                                                        | none                                                                          |

The views are in `tests/uxadapter/views/`. On a clean tree the two chromium specs take about two
minutes together, and the three Mobile Chrome specs about five; the command runs them side by side.

Other `uxmodel_*` specs hold single declarations to the app, and run with the rest of
`playwright/paint`: `uxmodel_writes.spec.ts` (each command changes only what it declares,
`paint.writes_unseen.txt`), `uxmodel_requires.spec.ts` (each `requires` against `canRun` in the 25
states of `uxmodel_states.ts`), `uxmodel_claims.spec.ts`, `uxmodel_presence.spec.ts`, `uxmodel_canrun_reads.spec.ts`
(`paint.canrun_reads.txt`), and the recorder specs.

`tests/paint/notification.test.ts` (vitest) reads `paint.schema.txt`, so the command runs it after
the schema spec, and skips it when that view is stale.

## The rule run over traces

The full desktop rule set, with the rules written from paint's UX review, runs over traces. It
takes about 17 minutes with every core, or about 25 at 4 workers, so it runs at the end of a piece of work, and on any commit that changes
the rule set or its waivers:

```bash
pnpm run uxmodel --traces
```

An agent should run it in the background. It runs the unit tests, then two Playwright runs:

```bash
UXMODEL_RECORD_SPECS=1 pnpm exec playwright test playwright/paint --project=chromium
UXMODEL_TRACE_RUN=1 pnpm exec playwright test playwright/paint/uxmodel_trace_run.spec.ts --project=chromium
```

- The first records every paint spec as a trace into `playwright/paint/spec-traces/` (git
  ignores it), alongside the recorder's own sessions and the snapshots.
- The second runs the rule sets over what the first wrote. It holds
  `paint.trace_findings.txt` (the library's rules), `paint.review_findings.txt` (the full desktop
  set, `paintDesktopRules` in `paint/uxmodel/rules.ts`), `paint.touch-transform.txt` and
  `paint.touch-before.txt`, and writes `run-report.txt` and `review-report.txt` beside the traces.
- The first run also holds the chromium gate views; the touch gate specs run as their own step.
- `--traces=all` runs the same pair on `Mobile Chrome` too, with `uxmodel_touch_trace_run.spec.ts`
  in place of the second, which holds `paint.touch-trace-run.txt`.
- A paint spec that fails while recording is listed apart, since its trace is partial.
- [The recorder's page](../uxrecorder.md) § Recording the paint specs has the details.

## In Node, without Playwright

The specs leave JSON behind that a Node script can check again:

- The snapshots spec writes `schema.json` and one `s01.json` to `s52.json` per snapshot into
  `UXMODEL_SNAPSHOTS` (default `paint/artifacts/uxmodel/snapshots/`). Each snapshot file is
  `{ name, read }`, and `read.snapshot` is the snapshot's JSON form.
- The schema spec writes the reader's whole output, `{ schema, side, problems }`, to
  `paint/artifacts/uxmodel/paint.schema.json`, and a copy to `UXMODEL_SCHEMA_COPY=<file>` when it
  is set. Pass its `schema` field to `schemaFromJSON`.

This is the run `playwright/paint/uxmodel_run.ts` does, on one saved snapshot (imports relative to
a file in `tests/`):

```ts
import fs from "node:fs";
import { check, reportText, rulesFor } from "../scripts/uxmodel/check";
import { schemaFromJSON, snapshotFromJSON, type SchemaJSON } from "../scripts/uxmodel/json";
import { Selection } from "../scripts/uxmodel/library";
import { DESKTOP } from "../scripts/uxmodel/machine";
import { houseRules } from "../scripts/uxmodel/mockapps/house_rules";
import { type SnapshotRead } from "../scripts/uxadapter/snapshot";
import { waiveRoutes } from "../paint/uxmodel/rules";

const dir = "paint/artifacts/uxmodel/snapshots";
const schema = JSON.parse(fs.readFileSync(`${dir}/schema.json`, "utf8")) as SchemaJSON;
const taken = JSON.parse(fs.readFileSync(`${dir}/s01.json`, "utf8")) as { read: SnapshotRead };

const read = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
waiveRoutes(read.model);
const rules = { ...rulesFor(read.model, "paint", houseRules), profile: DESKTOP };
const snapshot = snapshotFromJSON(taken.read.snapshot, read);
const findings = check(read.model, rules, { snapshot });
console.log(reportText(findings));
```

`schemaFromJSON` takes the code the JSON form cannot hold (`SchemaCode` in `json.ts`):

- `protocols`: the protocol objects the schema's claims name;
- `terms` and `kinds`: the objects that code outside the schema names, such as the `Pointer` facts
  the `TOUCH` profile assumes, so the model reuses them rather than building new ones;
- `guarantees`: the guarantees written as code. One that is not supplied is reported as
  unverified.

## The mock apps

`scripts/uxmodel/mockapps/` holds small apps (`notes.ts`, `diagram.ts` and its split and touch
forms) built on a mock host (`scripts/uxmodel/mockhost/`). Their views are vitest file snapshots in
`tests/uxmodel/views/`. Read them for compact examples of every declaration. Regenerate them
with `pnpm run uxmodel --only unit --update`, then read the diff.

## Saved views

A view is the text form of a result, committed under `tests/uxadapter/views/`. A spec writes the
result, compares it with the file, and fails when they differ. Each says
`<file> is stale; rerun with UPDATE_VIEWS=1, or pnpm run uxmodel --update`. The comparison ignores
CRLF.

- `paint.findings.txt` lists each finding once as `status | rule | subject | message | given | in`,
  where `in` names the snapshots it came from (`s01` to `s52`, listed in the header) or `all`.
- The header line `distinct findings by status: ...` gives the counts. Compare it first.
- `paint.schema.txt` is `schemaText` of the model. A new term, command, node or route shows here.

When a view goes stale:

1. Read the diff the report gives before regenerating anything. Rerun with
   `pnpm run uxmodel --update` to write the new views, then read `git diff tests/uxadapter/views/`.
2. For each changed line, say whether you meant it. A new `violated` line is a finding to fix. A
   finding that went from `proved` to `unverified`, or vanished, may mean a rule stopped checking
   something.
3. Commit the view with the change that caused it, and say in the commit message why it changed.

The trace and review views regenerate with `pnpm run uxmodel --update --traces`. By hand, a spec
rewrites its views under `UPDATE_VIEWS=1`. The views are LF in every checkout
(`.gitattributes`), and a rewrite leaves a file alone when only its line endings differ.

## Traces and recordings

- `Recorder` (`scripts/uxadapter/recorder.ts`) records a running app as a trace. It needs the
  input tap (`path.ux/uxadapter/input_tap`) imported before anything else on the page.
- Paint's recorded sessions are in `uxmodel_recorder*.spec.ts` and
  `uxmodel_review_sessions.spec.ts`. `UXMODEL_RECORD_SPECS=1` records every paint spec as well.
- Traces go to `UXMODEL_TRACES` (default `paint/artifacts/uxmodel/traces`), and the spec traces to
  `playwright/paint/spec-traces/`. `traceFromJSON(json, read)` reads one back.
- A trace is checked by passing it as evidence: `check(model, rules, { trace })`. Trace rules then
  decide, and the checker adds the `conformance.*` checks of what the trace shows against what
  the model declares.
- An input that had not **settled** (a pending `canRun`, a running tool, a debounce timer) leaves
  the state after it unverified. A violation there is often timing, not a fault. The recorder
  sessions assert which withdrawals they expect in
  `playwright/paint/uxmodel_recorder_results.ts`.
- A custom rule that reads a trace sets `accountsForUnsettled: true` once it skips unsettled
  inputs itself; without it, its violated and observed results on such a trace become unverified.

[The recorder's page](../uxrecorder.md) describes each field and what cannot be known.
