// @vitest-environment node
import { describe, expect, test } from "vitest";

import config from "../../../uxmodel.config.ts";
import fixture from "../../../uxconsumer/uxmodel.config.ts";
import { parseArgs } from "../../../buildtools/uxmodel/args.ts";
import { planRun, planText } from "../../../buildtools/uxmodel/plan.ts";

// The whole --dry-run text of paint's runs, committed, so that moving the runner's constants into
// a config shows as a diff here when it changes what paint runs

const ctx = { config, root: "C:/dev/checkout", port: 5070, ownPort: true };

const VARIANTS: Record<string, string[]> = {
  default        : [],
  update         : ["--update"],
  serial         : ["--serial"],
  "only-desktop" : ["--only", "desktop"],
  "only-touch"   : ["--only", "touch"],
  "only-unit"    : ["--only", "unit"],
  traces         : ["--traces"],
  "traces-all"   : ["--traces=all"],
  "traces-update": ["--traces", "--update"],
};

describe("paint's dry-run plans", () => {
  for (const [name, argv] of Object.entries(VARIANTS)) {
    test(name, async () => {
      const text = planText(planRun(parseArgs(argv), ctx), "bash");
      await expect(`${text}\n`).toMatchFileSnapshot(`golden/plan-${name}.txt`);
    });
  }
});

describe("the notes fixture's dry-run plan", () => {
  test("default", async () => {
    const text = planText(
      planRun(parseArgs([]), { ...ctx, config: fixture, root: "C:/dev/checkout/uxconsumer" }),
      "bash"
    );
    await expect(`${text}\n`).toMatchFileSnapshot("golden/plan-fixture-default.txt");
  });
});
