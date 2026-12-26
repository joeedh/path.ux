// @vitest-environment node
import { describe, expect, test } from "vitest";

import config from "../../../uxmodel.config.ts";
import { parseArgs } from "../../../buildtools/uxmodel/args.ts";
import {
  commandLine,
  currentShell,
  planRun,
  planText,
  type Step,
} from "../../../buildtools/uxmodel/plan.ts";

const ctx = { config, root: "C:/dev/checkout", port: 5070, ownPort: true };
const plan = (...argv: string[]) => planRun(parseArgs(argv), ctx);
const byName = (steps: Step[], name: string) => {
  const step = steps.find((s) => s.name === name);
  if (!step) throw new Error(`no step ${name}`);
  return step;
};
const projects = (step: Step) => step.args.filter((a) => a.startsWith("--project="));
const files = (step: Step) => step.args.filter((a) => a.endsWith(".spec.ts"));

describe("planRun", () => {
  test("the default run: build, specs beside unit, then notification", () => {
    const steps = plan();
    expect(steps.map((s) => [s.name, s.after])).toEqual([
      ["build", []],
      ["specs", ["build"]],
      ["unit", ["build"]],
      ["notification", ["specs"]],
    ]);
    const specs = byName(steps, "specs");
    expect(projects(specs)).toEqual(["--project=chromium", "--project=Mobile Chrome"]);
    expect(files(specs)).toHaveLength(9);
    expect(specs.args).toContain("--reporter=list,json");
    expect(specs.args).toContain("--output=paint/artifacts/uxmodel/run/specs-results");
    expect(specs.env).toMatchObject({
      PLAYWRIGHT_PORT            : "5070",
      UXMODEL_OWN_PORT           : "1",
      PLAYWRIGHT_HTML_OPEN       : "never",
      PLAYWRIGHT_JSON_OUTPUT_FILE: "paint/artifacts/uxmodel/run/specs.json",
      UXMODEL_VIEWS_OUT          : "C:/dev/checkout/paint/artifacts/uxmodel/views",
    });
    expect(specs.env.UPDATE_VIEWS).toBeUndefined();
    expect(byName(steps, "build").args).toEqual(["buildtools/esbuild.mjs", "--paint"]);
  });

  test("vitest steps pin --root and ask for locations and JSON", () => {
    const unit = byName(plan(), "unit");
    expect(unit.args.slice(0, 4)).toEqual([
      "node_modules/vitest/vitest.mjs",
      "run",
      "--root",
      "C:/dev/checkout",
    ]);
    expect(unit.args).toEqual(
      expect.arrayContaining([
        "tests/uxmodel",
        "tests/uxadapter",
        "--includeTaskLocation",
        "--reporter=default",
        "--reporter=json",
        "--outputFile.json=paint/artifacts/uxmodel/run/unit.json",
      ])
    );
    expect(byName(plan(), "notification").skipWhenStale).toBe(
      "tests/uxadapter/views/paint.schema.txt"
    );
  });

  test("--serial runs unit after the specs", () => {
    expect(byName(plan("--serial"), "unit").after).toEqual(["build", "specs"]);
  });

  test("--only desktop: the desktop specs on chromium, and the notification test", () => {
    const steps = plan("--only", "desktop");
    expect(steps.map((s) => s.name)).toEqual(["build", "specs", "notification"]);
    expect(projects(byName(steps, "specs"))).toEqual(["--project=chromium"]);
    expect(files(byName(steps, "specs"))).toContain(
      "playwright/paint/uxmodel_canrun_reads.spec.ts"
    );
    expect(files(byName(steps, "specs"))).not.toContain("playwright/paint/uxmodel_writes.spec.ts");
  });

  test("--only touch: the touch specs on Mobile Chrome, and no vitest", () => {
    const steps = plan("--only", "touch");
    expect(steps.map((s) => s.name)).toEqual(["build", "specs"]);
    expect(projects(byName(steps, "specs"))).toEqual(["--project=Mobile Chrome"]);
    expect(files(byName(steps, "specs"))).toHaveLength(3);
  });

  test("--only unit: no build and no server", () => {
    const steps = plan("--only", "unit");
    expect(steps.map((s) => [s.name, s.after])).toEqual([
      ["unit", []],
      ["notification", ["unit"]],
    ]);
  });

  test("--update sets UPDATE_VIEWS and passes -u to vitest", () => {
    const steps = plan("--update");
    expect(byName(steps, "specs").env.UPDATE_VIEWS).toBe("1");
    expect(byName(steps, "notification").env.UPDATE_VIEWS).toBe("1");
    expect(byName(steps, "unit").args).toContain("-u");
  });

  test("a port the command did not choose leaves UXMODEL_OWN_PORT out", () => {
    const steps = planRun(parseArgs([]), { ...ctx, port: 5070, ownPort: false });
    expect(byName(steps, "specs").env.UXMODEL_OWN_PORT).toBeUndefined();
    expect(byName(steps, "specs").env.PLAYWRIGHT_PORT).toBe("5070");
  });
});

describe("planRun with --traces", () => {
  test("--traces: build, unit, record and trace run on chromium, then the touch gate", () => {
    const steps = plan("--traces");
    expect(steps.map((s) => [s.name, s.after])).toEqual([
      ["build", []],
      ["unit", ["build"]],
      ["record", ["unit"]],
      ["trace-run", ["record"]],
      ["touch-specs", ["trace-run"]],
      ["notification", ["record"]],
    ]);
    const record = byName(steps, "record");
    expect(record.args).toContain("playwright/paint");
    expect(projects(record)).toEqual(["--project=chromium"]);
    expect(record.env.UXMODEL_RECORD_SPECS).toBe("1");
    expect(record.emptyFirst).toBe("playwright/paint/spec-traces");
    const traceRun = byName(steps, "trace-run");
    expect(files(traceRun)).toEqual(["playwright/paint/uxmodel_trace_run.spec.ts"]);
    expect(traceRun.env.UXMODEL_TRACE_RUN).toBe("1");
    expect(projects(byName(steps, "touch-specs"))).toEqual(["--project=Mobile Chrome"]);
    expect(steps.some((s) => s.name === "specs")).toBe(false);
  });

  test("--traces=all adds the Mobile Chrome pair, which covers the touch gate", () => {
    const steps = plan("--traces=all");
    expect(steps.map((s) => s.name)).toEqual([
      "build",
      "unit",
      "record",
      "trace-run",
      "notification",
    ]);
    expect(projects(byName(steps, "record"))).toEqual([
      "--project=chromium",
      "--project=Mobile Chrome",
    ]);
    expect(files(byName(steps, "trace-run"))).toEqual([
      "playwright/paint/uxmodel_trace_run.spec.ts",
      "playwright/paint/uxmodel_touch_trace_run.spec.ts",
    ]);
  });

  test("--traces --update sets UPDATE_VIEWS on the record and trace runs", () => {
    const steps = plan("--traces", "--update");
    expect(byName(steps, "record").env.UPDATE_VIEWS).toBe("1");
    expect(byName(steps, "trace-run").env.UPDATE_VIEWS).toBe("1");
    expect(byName(steps, "unit").args).toContain("-u");
  });
});

describe("printed commands", () => {
  test("Git Bash form puts the environment in front", () => {
    expect(commandLine("node", ["a.js", "--project=Mobile Chrome"], { X: "1" }, "bash")).toBe(
      "X=1 node a.js '--project=Mobile Chrome'"
    );
  });

  test("PowerShell form sets $env first", () => {
    expect(commandLine("node", ["a.js"], { X: "1", Y: "a b" }, "powershell")).toBe(
      "$env:X=1; $env:Y='a b'; node a.js"
    );
  });

  test("the shell is PowerShell on Windows outside Git Bash", () => {
    expect(currentShell("win32", {})).toBe("powershell");
    expect(currentShell("win32", { MSYSTEM: "MINGW64" })).toBe("bash");
    expect(currentShell("linux", {})).toBe("bash");
  });

  test("planText lists each step with its command", () => {
    const text = planText(plan("--only", "unit"), "bash");
    expect(text.split("\n")[0]).toBe("unit");
    expect(text).toContain("notification (after unit); skipped if");
  });
});
