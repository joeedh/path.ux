# Running the UX model checker

The specs that run the checker, the commands to run on each commit, the saved views and when to
regenerate them, and traces. This page is part of [the UX model guide](index.md).

There is no single command. The checker runs inside Playwright specs and vitest tests, which read
the app, run `check`, and compare the findings with a committed view.

## Contents

<!-- toc -->

- [Before any Playwright run](#before-any-playwright-run)
- [On every commit to paint](#on-every-commit-to-paint)
- [The rule run over traces](#the-rule-run-over-traces)
- [In Node, without Playwright](#in-node-without-playwright)
- [The mock apps](#the-mock-apps)
- [Saved views](#saved-views)
- [Traces and recordings](#traces-and-recordings)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

## Before any Playwright run

- Run `pnpm run build`. The specs load `paint/dist/uxmodel.js`, which only the build writes.
- Run one Playwright command at a time. Two at once compete for the server and write the same
  views and artifacts.
- `PLAYWRIGHT_PORT=<n>` moves the server off a port another checkout uses. The config starts
  `pnpm serv <port>` itself and stops it at the end, or reuses a server already listening there.
- The build rewrites the tracked `dist/pathux.*` files, and some specs rewrite
  `playwright/screenshots/`. Restore them with `git checkout -- dist playwright/screenshots` if you
  are not committing them.

## On every commit to paint

This is the gate paint's builders run, from
[the stage 7 plan](../plans/2026-12-20-paint-stage-7-mobile-rules.md) § The gate:

```bash
pnpm run build
pnpm exec playwright test playwright/paint/uxmodel_schema.spec.ts playwright/paint/uxmodel_snapshots.spec.ts --project=chromium
pnpm exec playwright test playwright/paint/uxmodel_touch.spec.ts playwright/paint/uxmodel_touch_sessions.spec.ts playwright/paint/uxmodel_two_shells.spec.ts --project="Mobile Chrome"
```

Then the usual gate: `pnpm run typecheck`, `pnpm run lint:eslint:check`, `pnpm run lint:prose`,
and `pnpm exec vitest run tests/paint` (or `pnpm run test` for a library change).

| Spec                             | Project       | What it checks                                                                                           | View it holds                                                                 |
| -------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `uxmodel_schema.spec.ts`         | chromium      | the schema against a walk of the page and tables written from source; one real input per writing control | `paint.schema.txt`                                                            |
| `uxmodel_snapshots.spec.ts`      | chromium      | 52 snapshots, each checked with the house rules, the `Selection` rules and the invariants                | `paint.findings.txt`, `paint.sizes.txt`                                       |
| `uxmodel_touch.spec.ts`          | Mobile Chrome | the touch shell's model, and the touch rule set on each phone state at two sizes                         | `paint.touch-schema.txt`, `paint.touch-findings.txt`, `paint.touch-sizes.txt` |
| `uxmodel_touch_sessions.spec.ts` | Mobile Chrome | recorded sessions through real touches                                                                   | `paint.touch-trace-findings.txt`                                              |
| `uxmodel_two_shells.spec.ts`     | Mobile Chrome | that one model serves both shells                                                                        | none                                                                          |

The views are in `tests/uxadapter/views/`. On a clean tree the two chromium specs take about two
minutes together, and the three Mobile Chrome specs about five.

Other `uxmodel_*` specs hold single declarations to the app, and run with the rest of
`playwright/paint`: `uxmodel_writes.spec.ts` (each command changes only what it declares,
`paint.writes_unseen.txt`), `uxmodel_requires.spec.ts` (each `requires` against `canRun` in the 25
states of `uxmodel_states.ts`), `uxmodel_claims.spec.ts`, `uxmodel_presence.spec.ts`, `uxmodel_canrun_reads.spec.ts`
(`paint.canrun_reads.txt`), and the recorder specs.

`tests/paint/notification.test.ts` (vitest) reads `paint.schema.txt`, so a schema change needs it
rerun too: `pnpm exec vitest run tests/paint/notification.test.ts`.

## The rule run over traces

The full desktop rule set, with the rules written from paint's UX review, runs over traces. It
takes about 17 minutes, so it runs at the end of a piece of work, and on any commit that changes
the rule set or its waivers:

```bash
UXMODEL_RECORD_SPECS=1 pnpm exec playwright test playwright/paint --project=chromium
UXMODEL_TRACE_RUN=1 pnpm exec playwright test playwright/paint/uxmodel_trace_run.spec.ts --project=chromium
```

- The first records every paint spec as a trace into `playwright/paint/spec-traces/` (git
  ignores it), alongside the recorder's own sessions and the snapshots.
- The second runs the rule sets over what the first wrote. It holds
  `paint.trace_findings.txt` (the library's rules), `paint.review_findings.txt` (the full desktop
  set, `paintDesktopRules` in `playwright/paint/uxmodel_rules.ts`), `paint.touch-transform.txt` and
  `paint.touch-before.txt`, and writes `run-report.txt` and `review-report.txt` beside the traces.
- The same pair on `Mobile Chrome`, with `uxmodel_touch_trace_run.spec.ts` in place of the second,
  holds `paint.touch-trace-run.txt`.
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
import { waiveRoutes } from "../playwright/paint/uxmodel_rules";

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
with `pnpm exec vitest run tests/uxmodel -u`, then read the diff.

## Saved views

A view is the text form of a result, committed under `tests/uxadapter/views/`. A spec writes the
result, compares it with the file, and fails when they differ. Most say
`<file> is stale; rerun with UPDATE_VIEWS=1`; the schema spec fails on the bare comparison. The
comparison ignores CRLF in the committed file.

- `paint.findings.txt` lists each finding once as `status | rule | subject | message | given | in`,
  where `in` names the snapshots it came from (`s01` to `s52`, listed in the header) or `all`.
- The header line `distinct findings by status: ...` gives the counts. Compare it first.
- `paint.schema.txt` is `schemaText` of the model. A new term, command, node or route shows here.

When a view goes stale:

1. Read the diff (`git diff tests/uxadapter/views/`) before regenerating anything. Run the spec
   with `UPDATE_VIEWS=1` to write the new view, then read `git diff` again.
2. For each changed line, say whether you meant it. A new `violated` line is a finding to fix. A
   finding that went from `proved` to `unverified`, or vanished, may mean a rule stopped checking
   something.
3. If a view differs only in line endings, restore it with `git checkout --`. `UPDATE_VIEWS=1`
   writes LF, and a checkout with `core.autocrlf` set holds the views as CRLF.
4. Commit the view with the change that caused it, and say in the commit message why it changed.

The touch, trace and review views regenerate with the same variable on their own specs, the
trace ones as `UXMODEL_TRACE_RUN=1 UPDATE_VIEWS=1`.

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
