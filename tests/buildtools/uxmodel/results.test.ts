// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { firstLine, readPlaywright, readVitest } from "../../../buildtools/uxmodel/results.ts";

// trimmed real reports: a default run's specs, the same with Chromium refusing the port, a unit
// run, and a scratch file with a failure, a stale file snapshot and a pass

const fixture = (name: string) =>
  fs.readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

describe("readPlaywright", () => {
  test("a passing run counts each project apart", () => {
    const result = readPlaywright(fixture("playwright_pass.json"));
    expect(result.failures).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.projects.get("chromium")).toEqual({ passed: 7, failed: 0, skipped: 4, flaky: 0 });
    expect(result.projects.get("Mobile Chrome")).toEqual({
      passed : 4,
      failed : 0,
      skipped: 0,
      flaky  : 0,
    });
  });

  test("a failure has its file under playwright/, line, project, title and first error line", () => {
    const result = readPlaywright(fixture("playwright_fail.json"));
    expect(result.failures[0]).toEqual({
      file     : "playwright/paint/uxmodel_canrun_reads.spec.ts",
      line     : 80,
      project  : "chromium",
      title    : "what each closed canRun reads, against the terms its requires names",
      error:
        "Error: page.goto: net::ERR_UNSAFE_PORT at http://localhost:5060/paint/uxmodel/index.html",
      staleView: false,
    });
    expect(result.projects.get("chromium")?.failed).toBe(result.failures.length);
  });
});

describe("readVitest", () => {
  test("a passing run counts files and tests", () => {
    const result = readVitest(fixture("vitest_pass.json"), "/checkout");
    expect(result.files).toBe(3);
    expect(result.failures).toEqual([]);
    expect(result.counts.failed).toBe(0);
    expect(result.counts.passed).toBeGreaterThan(0);
    expect(result.snapshotsUnmatched).toBe(0);
  });

  test("failures carry the file relative to the root, the line, and whether a view is stale", () => {
    const result = readVitest(fixture("vitest_fail.json"), "/checkout");
    expect(result.counts).toEqual({ passed: 1, failed: 2, skipped: 0, flaky: 0 });
    expect(result.snapshotsUnmatched).toBe(1);
    expect(result.failures).toEqual([
      {
        file     : "tests/buildtools/uxmodel/tmp_fixture.test.ts",
        line     : 3,
        project  : null,
        title    : "a group a plain failure",
        error    : "AssertionError: expected 2 to be 3 // Object.is equality",
        staleView: false,
      },
      {
        file     : "tests/buildtools/uxmodel/tmp_fixture.test.ts",
        line     : 6,
        project  : null,
        title    : "a group a stale file snapshot",
        error    : "Error: Snapshot `a group > a stale file snapshot 1` mismatched",
        staleView: true,
      },
    ]);
  });
});

test("firstLine drops colour codes and blank lines", () => {
  expect(firstLine("\n\x1b[31m  Error: x\x1b[39m\nmore")).toBe("Error: x");
});
