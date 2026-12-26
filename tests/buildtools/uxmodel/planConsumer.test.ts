// @vitest-environment node
import path from "node:path";
import { describe, expect, test } from "vitest";

import paint from "../../../uxmodel.config.ts";
import fixture from "../../../uxconsumer/uxmodel.config.ts";
import { parseArgs } from "../../../buildtools/uxmodel/args.ts";
import { configRoot, NoTraceRun } from "../../../buildtools/uxmodel/config.ts";
import { planRun } from "../../../buildtools/uxmodel/plan.ts";

// What a consumer's config can leave out, and where the runner finds its tools

const at = (config: typeof fixture | typeof paint, root = "C:/dev/checkout/app") => ({
  config,
  root,
  port   : 5070,
  ownPort: true,
});
const plan = (config: typeof fixture | typeof paint, ...argv: string[]) =>
  planRun(parseArgs(argv), at(config));

describe("a config with only a desktop gate", () => {
  test("the default run is the build, then the specs", () => {
    const steps = plan(fixture);
    expect(steps.map((s) => [s.name, s.after])).toEqual([
      ["build", []],
      ["specs", ["build"]],
    ]);
    expect(steps[0].args).toEqual(["build.mjs"]);
    expect(steps[1].args).toContain("specs/smoke.spec.ts");
    expect(steps[1].args).toContain("--project=chromium");
    expect(steps[1].args).not.toContain("--project=Mobile Chrome");
    expect(steps[1].env.UXMODEL_VIEWS_OUT).toBe("C:/dev/checkout/app/artifacts/uxmodel/views");
  });

  test("the parts it lacks make no steps, and are not errors", () => {
    expect(plan(fixture, "--only", "touch")).toEqual([]);
    expect(plan(fixture, "--only", "unit")).toEqual([]);
    expect(plan(fixture, "--only", "desktop").map((s) => s.name)).toEqual(["build", "specs"]);
  });

  test("--traces is a usage error naming the config", () => {
    expect(() => plan(fixture, "--traces")).toThrow(NoTraceRun);
    expect(() => plan(fixture, "--traces")).toThrow(/notes config has no trace run/);
  });

  test("--traces=all needs a touch trace run too", () => {
    const traced = {
      ...fixture,
      specs: { ...fixture.specs, traceRun: "t.spec.ts", recordDir: "specs", specTraces: "traces" },
    };
    expect(plan(traced, "--traces").map((s) => s.name)).toEqual(["build", "record", "trace-run"]);
    expect(() => plan(traced, "--traces=all")).toThrow(/no touch trace run/);
  });
});

describe("where the tools are", () => {
  test("the context's paths replace the defaults", () => {
    const steps = planRun(parseArgs([]), {
      ...at(paint, "C:/dev/checkout"),
      tools: { playwright: "../node_modules/@playwright/test/cli.js", vitest: "../v.mjs" },
    });
    const specs = steps.find((s) => s.name === "specs");
    const unit = steps.find((s) => s.name === "unit");
    expect(specs?.args[0]).toBe("../node_modules/@playwright/test/cli.js");
    expect(unit?.args[0]).toBe("../v.mjs");
  });

  test("the defaults are the app's own node_modules", () => {
    const specs = plan(paint).find((s) => s.name === "specs");
    expect(specs?.args[0]).toBe("node_modules/@playwright/test/cli.js");
  });
});

describe("configRoot", () => {
  test("is the config's folder unless the config says otherwise", () => {
    expect(configRoot("/a/b/uxmodel.config.ts", paint)).toBe(path.resolve("/a/b"));
    expect(configRoot("/a/b/uxmodel.config.ts", { ...paint, root: ".." })).toBe(path.resolve("/a"));
  });
});
