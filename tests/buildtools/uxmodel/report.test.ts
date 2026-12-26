// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { parseArgs } from "../../../buildtools/uxmodel/args.ts";
import { planRun, type Step } from "../../../buildtools/uxmodel/plan.ts";
import config from "../../../uxmodel.config.ts";
import {
  reportJSON,
  reportText,
  rerunCommand,
  type RunResult,
} from "../../../buildtools/uxmodel/report.ts";
import { readPlaywright, readVitest } from "../../../buildtools/uxmodel/results.ts";
import type { StepRun } from "../../../buildtools/uxmodel/run.ts";

// The terminal block for each kind of run, built from the trimmed real reports in fixtures/

const fixture = (name: string) =>
  fs.readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

const steps = planRun(parseArgs([]), { config, root: "/checkout", port: 5070, ownPort: true });
const step = (name: string) => steps.find((s) => s.name === name) as Step;

const pass = {
  build       : { step: step("build"), status: "pass", ms: 1200, reason: "" } as StepRun,
  specs: {
    step      : step("specs"),
    status    : "pass",
    ms        : 318_000,
    reason    : "",
    playwright: readPlaywright(fixture("playwright_pass.json")),
  } as StepRun,
  unit: {
    step  : step("unit"),
    status: "pass",
    ms    : 255_000,
    reason: "",
    vitest: readVitest(fixture("vitest_pass.json"), "/checkout"),
  } as StepRun,
  notification: {
    step  : step("notification"),
    status: "pass",
    ms    : 10_000,
    reason: "",
    vitest: readVitest(fixture("vitest_pass.json"), "/checkout"),
  } as StepRun,
};

const base: RunResult = {
  args     : [],
  port     : 5070,
  commit   : "abc1234",
  dirty    : false,
  ci       : false,
  update   : false,
  ms       : 331_000,
  exitCode : 0,
  steps    : Object.values(pass),
  views    : [],
  restored : [],
  changed  : [],
  rewritten: [],
  portLeft : null,
  blocked  : null,
  logDir   : "paint/artifacts/uxmodel/run",
  viewsOut : "paint/artifacts/uxmodel/views",
  viewsDir : "tests/uxadapter/views",
  diffDirs : ["tests/uxadapter/views", "tests/uxmodel"],
};

const schemaView = {
  view   : "tests/uxadapter/views/paint.schema.txt",
  fresh  : "paint/artifacts/uxmodel/views/paint.schema.txt",
  added  : 4,
  removed: 1,
  counts : "",
  trace  : false,
};

describe("reportText", () => {
  test("a pass", () => {
    expect(reportText(base, "bash")).toMatchInlineSnapshot(`
      "== uxmodel: PASS (5 m 31 s) ==
      build                        ok       1 s
      desktop specs (chromium)     ok       1 m 57 s   7 tests
      touch specs (Mobile Chrome)  ok       4 m 58 s   4 tests
      unit (vitest)                ok       4 m 15 s   3 files
      notification                 ok       10 s       3 files

      Other failures: none
      Logs: paint/artifacts/uxmodel/run/ (last-run.json has all of this)"
    `);
  });

  test("a stale view, with the notification test skipped", () => {
    const r: RunResult = {
      ...base,
      exitCode: 1,
      views: [
        schemaView,
        {
          ...schemaView,
          view  : "tests/uxadapter/views/paint.findings.txt",
          fresh : "paint/artifacts/uxmodel/views/paint.findings.txt",
          counts: "violated 3 -> 5",
        },
      ],
      steps: [
        pass.build,
        pass.specs,
        pass.unit,
        {
          step  : step("notification"),
          status: "skipped",
          ms    : 0,
          reason: "paint.schema.txt is stale",
        },
      ],
    };
    expect(reportText(r, "bash")).toMatchInlineSnapshot(`
      "== uxmodel: FAIL (5 m 31 s) ==
      build                        ok       1 s
      desktop specs (chromium)     ok       1 m 57 s   7 tests
      touch specs (Mobile Chrome)  ok       4 m 58 s   4 tests
      unit (vitest)                ok       4 m 15 s   3 files
      notification                 skipped             paint.schema.txt is stale

      Stale views (fresh copies in paint/artifacts/uxmodel/views/):
        tests/uxadapter/views/paint.schema.txt    +4 -1
        tests/uxadapter/views/paint.findings.txt  +4 -1    distinct findings by status: violated 3 -> 5

      Other failures: none

      Next:
        1. Read what changed:
             git diff --no-index tests/uxadapter/views/paint.schema.txt paint/artifacts/uxmodel/views/paint.schema.txt
             git diff --no-index tests/uxadapter/views/paint.findings.txt paint/artifacts/uxmodel/views/paint.findings.txt
        2. For each changed line, decide whether you meant it (documentation/uxmodel/running.md, Saved views).
        3. If you meant them all: pnpm run uxmodel --update, then git diff tests/uxadapter/views tests/uxmodel
      Logs: paint/artifacts/uxmodel/run/ (last-run.json has all of this)"
    `);
  });

  test("a failure and a stale view: the failure comes first in the next steps", () => {
    const r: RunResult = {
      ...base,
      exitCode: 1,
      views: [
        { ...schemaView, view: "tests/uxadapter/views/paint.trace_findings.txt", trace: true },
      ],
      steps: [
        pass.build,
        {
          step      : step("specs"),
          status    : "fail",
          ms        : 60_000,
          reason    : "",
          playwright: readPlaywright(fixture("playwright_fail.json")),
        },
        {
          step  : step("unit"),
          status: "fail",
          ms    : 4000,
          reason: "",
          vitest: readVitest(fixture("vitest_fail.json"), "/checkout"),
        },
        pass.notification,
      ],
    };
    expect(reportText(r, "powershell")).toMatchInlineSnapshot(`
      "== uxmodel: FAIL (5 m 31 s) ==
      build                        ok       1 s
      desktop specs (chromium)     FAIL     4 s        3 of 3 tests failed
      touch specs (Mobile Chrome)  ok       1 m 00 s   0 tests
      unit (vitest)                FAIL     4 s        2 of 3 tests failed
      notification                 ok       10 s       3 files

      Stale views (fresh copies in paint/artifacts/uxmodel/views/):
        tests/uxadapter/views/paint.trace_findings.txt  +4 -1
        tests/buildtools/uxmodel/tmp_fixture.test.ts:6  a mock-app file snapshot (a group a stale file snapshot)

      Other failures:
        playwright/paint/uxmodel_canrun_reads.spec.ts:80 [chromium]  what each closed canRun reads, against the terms its requires names
          Error: page.goto: net::ERR_UNSAFE_PORT at http://localhost:5060/paint/uxmodel/index.html
          rerun: $env:PLAYWRIGHT_PORT=5070; pnpm exec playwright test playwright/paint/uxmodel_canrun_reads.spec.ts:80 --project=chromium --reporter=list
        playwright/paint/uxmodel_claims.spec.ts:35 [chromium]  the paint app's claims hold their bindings under the checker's static rules
          Error: page.goto: net::ERR_UNSAFE_PORT at http://localhost:5060/paint/uxmodel/index.html
          rerun: $env:PLAYWRIGHT_PORT=5070; pnpm exec playwright test playwright/paint/uxmodel_claims.spec.ts:35 --project=chromium --reporter=list
        playwright/paint/uxmodel_presence.spec.ts:47 [chromium]  the shape panel shows exactly while a shape is active in shape mode
          Error: page.goto: net::ERR_UNSAFE_PORT at http://localhost:5060/paint/uxmodel/index.html
          rerun: $env:PLAYWRIGHT_PORT=5070; pnpm exec playwright test playwright/paint/uxmodel_presence.spec.ts:47 --project=chromium --reporter=list
        tests/buildtools/uxmodel/tmp_fixture.test.ts:3  a group a plain failure
          AssertionError: expected 2 to be 3 // Object.is equality
          rerun: pnpm exec vitest run --root . tests/buildtools/uxmodel/tmp_fixture.test.ts -t 'a group a plain failure'

      Next:
        1. Fix the other failures first, rerunning each with the command under it; regenerating views over a failure hides it.
        2. Read what changed:
             git diff --no-index tests/uxadapter/views/paint.trace_findings.txt paint/artifacts/uxmodel/views/paint.schema.txt
        3. For each changed line, decide whether you meant it (documentation/uxmodel/running.md, Saved views).
        4. If you meant them all: pnpm run uxmodel --update --traces, then git diff tests/uxadapter/views tests/uxmodel
      Logs: paint/artifacts/uxmodel/run/ (last-run.json has all of this)"
    `);
  });

  test("a step that wrote no report shows its log's last lines", () => {
    const r: RunResult = {
      ...base,
      exitCode: 1,
      steps: [
        pass.build,
        {
          step  : step("specs"),
          status: "fail",
          ms    : 3000,
          reason: "exited with 1 and wrote no report",
          tail  : ["Error: browserType.launch: Executable doesn't exist", "npx playwright install"],
        },
      ],
    };
    expect(reportText(r, "bash")).toMatchInlineSnapshot(`
      "== uxmodel: FAIL (5 m 31 s) ==
      build  ok       1 s
      specs  FAIL     3 s        exited with 1 and wrote no report

      specs wrote no report; the last lines of paint/artifacts/uxmodel/run/specs.log:
        Error: browserType.launch: Executable doesn't exist
        npx playwright install

      Next:
        1. Fix what stopped specs; its log's last lines are above.
      Logs: paint/artifacts/uxmodel/run/ (last-run.json has all of this)"
    `);
  });

  test("exit 3 names what blocked the run and the fix", () => {
    const r: RunResult = {
      ...base,
      exitCode: 3,
      port    : null,
      steps   : [],
      blocked:
        "port 5071 is served by another checkout or program; pass a different --port or leave it out.",
    };
    expect(reportText(r, "bash")).toMatchInlineSnapshot(`
      "== uxmodel: BLOCKED (5 m 31 s) ==

      Next:
        1. port 5071 is served by another checkout or program; pass a different --port or leave it out.
      Logs: paint/artifacts/uxmodel/run/ (last-run.json has all of this)"
    `);
  });
});

test("a non-checker spec failing in the record run is listed apart, with its environment", () => {
  const record = planRun(parseArgs(["--traces"]), {
    config,
    root   : "/checkout",
    port   : 5070,
    ownPort: true,
  }).find((s) => s.name === "record") as Step;
  const failure = {
    file     : "playwright/paint/layers.spec.ts",
    line     : 12,
    project  : "chromium",
    title    : "a layer",
    error    : "Error: boom",
    staleView: false,
  };
  const playwright = {
    projects : new Map([["chromium", { passed: 60, failed: 1, skipped: 0, flaky: 0 }]]),
    projectMs: new Map([["chromium", 900_000]]),
    failures : [failure],
    errors   : [],
  };
  const r: RunResult = {
    ...base,
    exitCode: 1,
    steps   : [pass.build, { step: record, status: "fail", ms: 900_000, reason: "", playwright }],
  };
  const text = reportText(r, "bash");
  expect(text).toMatch(/desktop record \(chromium\) +FAIL +15 m 00 s +1 of 61 tests failed/);
  expect(text).toContain(
    "Failed while recording (their traces are partial):\n  playwright/paint/layers.spec.ts:12 [chromium]  a layer"
  );
  expect(text).toContain(
    "rerun: PLAYWRIGHT_PORT=5070 UXMODEL_RECORD_SPECS=1 pnpm exec playwright test playwright/paint/layers.spec.ts:12"
  );
  expect(text).not.toContain("Other failures:\n");
});

describe("rerunCommand", () => {
  const fail = readVitest(fixture("vitest_fail.json"), "/checkout").failures[0];

  test("vitest: -t holds the name regex-escaped", () => {
    const f = { ...fail, title: "a (b) c.d" };
    expect(rerunCommand(pass.unit, f, "bash", 5070)).toBe(
      "pnpm exec vitest run --root . tests/buildtools/uxmodel/tmp_fixture.test.ts -t 'a \\(b\\) c\\.d'"
    );
  });

  test("Playwright: the port in front, the shell's own syntax, and --reporter=list", () => {
    const f = { ...fail, file: "playwright/paint/a.spec.ts", line: 9, project: "Mobile Chrome" };
    expect(rerunCommand(pass.specs, f, "bash", 5070)).toBe(
      "PLAYWRIGHT_PORT=5070 pnpm exec playwright test playwright/paint/a.spec.ts:9 '--project=Mobile Chrome' --reporter=list"
    );
    expect(rerunCommand(pass.specs, f, "powershell", 5070)).toBe(
      "$env:PLAYWRIGHT_PORT=5070; pnpm exec playwright test playwright/paint/a.spec.ts:9 '--project=Mobile Chrome' --reporter=list"
    );
  });
});

test("reportJSON carries each step's rows and failures with rerun commands", () => {
  const json = reportJSON(base, "bash") as { steps: { name: string; rows: unknown[] }[] };
  expect(json.steps.map((s) => s.name)).toEqual(["build", "specs", "unit", "notification"]);
  expect(json.steps[1].rows).toHaveLength(2);
});
