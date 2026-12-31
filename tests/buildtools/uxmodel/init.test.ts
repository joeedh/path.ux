// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";

import { checkModel } from "../../../playwright/uxmodel/harness";
import type { Model } from "../../../scripts/uxmodel/model";

import { UsageError } from "../../../buildtools/uxmodel/args.ts";
import {
  fillTemplate,
  INIT_FILES,
  parseInitArgs,
  planInit,
  runInit,
} from "../../../buildtools/uxmodel/init.ts";

// What `uxmodel init` writes: its arguments, that it never overwrites, that its templates carry
// nothing from this repo's scratch notes, that they match the notes fixture they came from, and
// that what it writes typechecks

const TEMPLATES = path.resolve(import.meta.dirname, "../../../buildtools/uxmodel/templates");
const FIXTURE = path.resolve(import.meta.dirname, "../../../uxconsumer");

const run = (dir: string, ...argv: string[]) => {
  const lines: string[] = [];
  const code = runInit(argv, {
    cwd: dir,
    out: (l) => lines.push(l),
    err: (l) => lines.push(l),
  });
  return { code, text: lines.join("\n") };
};

const scratch = (prefix: string, under = os.tmpdir()) => fs.mkdtempSync(path.join(under, prefix));

describe("the arguments", () => {
  test("default to the working folder, its name, and extern/path.ux", () => {
    const o = parseInitArgs([], path.resolve("/work/notes"));
    expect([o.name, o.pathux, o.model]).toEqual(["notes", "extern/path.ux", false]);
  });

  test("take each option, with a space or an equals sign", () => {
    const o = parseInitArgs(
      ["--dir=app", "--name", "Tasks", "--pathux", "vendor/path.ux/", "--model"],
      "/w"
    );
    expect([o.name, o.pathux, o.model, path.basename(o.dir)]).toEqual([
      "Tasks",
      "vendor/path.ux",
      true,
      "app",
    ]);
  });

  test("refuse an unknown option, a missing value and a name or folder that is not plain", () => {
    expect(() => parseInitArgs(["--force"], "/w")).toThrow(UsageError);
    expect(() => parseInitArgs(["stray"], "/w")).toThrow(/unknown argument "stray"/);
    expect(() => parseInitArgs(["--model=1"], "/w")).toThrow(/takes no value/);
    expect(parseInitArgs(["-h"], "/w").help).toBe(true);
    expect(() => parseInitArgs(["--name"], "/w")).toThrow(/needs a value/);
    expect(() => parseInitArgs(["--name", 'a"b'], "/w")).toThrow(UsageError);
    expect(() => parseInitArgs(["--pathux", "a b"], "/w")).toThrow(UsageError);
  });
});

describe("the files", () => {
  test("are written, and a second run leaves every one alone", () => {
    const dir = scratch("uxinit-");
    try {
      const first = run(dir);
      expect(first.code).toBe(0);
      const made = INIT_FILES.filter((f) => f.model !== true).map((f) => f.out);
      expect(made.every((f) => fs.existsSync(path.join(dir, f)))).toBe(true);
      expect(fs.existsSync(path.join(dir, "uxmodel/model.ts"))).toBe(false);

      fs.writeFileSync(path.join(dir, "uxmodel/rules.ts"), "// mine\n");
      const second = run(dir);
      expect(second.text).toContain("wrote 0 files");
      expect(second.text).toContain("skipped uxmodel/rules.ts (it exists)");
      expect(fs.readFileSync(path.join(dir, "uxmodel/rules.ts"), "utf8")).toBe("// mine\n");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("with --model hold a model, and the config and the harness spec use it", () => {
    const text = (model: boolean, file: string) =>
      planInit({ dir: "/x", name: "tasks", pathux: "extern/path.ux", model, help: false }).find(
        (f) => f.out === file
      )?.content;
    expect(text(true, "uxmodel/model.ts")).toContain("makeModel");
    expect(text(false, "uxmodel/model.ts")).toBeUndefined();
    expect(text(true, "uxmodel.config.ts")).toContain('model     : "uxmodel/model.ts",');
    expect(text(false, "uxmodel.config.ts")).not.toContain("model.ts");
    expect(text(true, "specs/harness.spec.ts")).toContain("unbuiltFor");
    expect(text(false, "specs/harness.spec.ts")).not.toContain("makeModel");
    expect(text(false, "specs/harness.spec.ts")).not.toContain("unbuiltFor");
  });

  test("name the app and the path.ux folder where the templates say", () => {
    const out = planInit({
      dir   : "/x",
      name  : "tasks",
      pathux: "vendor/px",
      model : false,
      help  : false,
    });
    const all = out.map((f) => f.content).join("\n");
    expect(all).not.toMatch(/\{\{|init:(begin|end|if)/);
    expect(out.find((f) => f.out === "build.mjs")?.content).toContain('here, "vendor/px"');
    expect(out.find((f) => f.out === "uxmodel.config.ts")?.content).toContain(
      'name      : "tasks"'
    );
  });
});

describe("fillTemplate", () => {
  test("reads a template that was checked out with CRLF line endings the same way", () => {
    const template = 'a: "{{name}}", // init:model\nb\n// init:if model\nc\n// init:end if\n';
    const values = { name: "x", pathux: "p" };
    for (const model of [false, true]) {
      expect(fillTemplate(template.replaceAll("\n", "\r\n"), { ...values, model })).toBe(
        fillTemplate(template, { ...values, model })
      );
    }
    expect(fillTemplate(template, { ...values, model: true })).toBe('a: "x",\nb\nc\n');
    expect(fillTemplate(template, { ...values, model: false })).toBe("b\n");
  });
});

describe("the templates", () => {
  const files = INIT_FILES.map((f) => ({
    ...f,
    text: fs.readFileSync(path.join(TEMPLATES, f.template), "utf8"),
  }));

  test("hold no scratch note, and each app-specific region is marked INIT-TODO", () => {
    for (const f of files) {
      expect(f.text, f.out).not.toContain("CLAUDENOTE");
    }
    for (const f of ["uxmodel/page.ts", "uxmodel/declarations.ts", "uxmodel/model.ts"]) {
      expect(files.find((t) => t.out === f)?.text, f).toContain("INIT-TODO");
    }
  });

  // the app's own regions are masked in both: they are what an app replaces
  const mask = (text: string) =>
    text
      .replace(/\r\n/g, "\n")
      .replace(/^([ \t]*)\/\/ init:begin app\n[\s\S]*?^\1\/\/ init:end app\n/gm, "$1// <app>\n");
  const code = (text: string) =>
    text
      .split("\n")
      .filter((l) => !/^\s*\/\//.test(l) && !/console\.log/.test(l))
      .join("\n");

  test.each([
    ["uxmodel.config.ts", "uxmodel.config.ts"],
    ["playwright.config.ts", "playwright.config.ts"],
    ["uxmodel/index.html", "uxmodel/index.html"],
    ["uxmodel/page.ts", "uxmodel/page.ts"],
    ["uxmodel/declarations.ts", "uxmodel/declarations.ts"],
    ["specs/harness.spec.ts", "specs/harness.spec.ts"],
    ["build.mjs", "build.mjs"],
  ])("%s matches the fixture's, apart from the app's own parts", (out, fixtureFile) => {
    const template = files.find((f) => f.out === out)!;
    // the fixture is "notes", written model first, and its path.ux checkout is one folder up
    const filled = fillTemplate(template.text, {
      name   : "notes",
      pathux : "..",
      model  : true,
      markers: true,
    });
    const real = fs.readFileSync(path.join(FIXTURE, fixtureFile), "utf8");
    const same = out === "build.mjs" || out === "uxmodel.config.ts" ? code : (t: string) => t;
    const lines = (t: string) =>
      same(mask(t))
        .replace(/Notes \(model reader\)/, "notes (model reader)")
        .trim()
        .split("\n");
    expect(lines(filled)).toEqual(lines(real));
  });
});

describe("what it writes", () => {
  test("typechecks, with and without a model, and the model passes the static rules", async () => {
    // inside the checkout, so that path.ux resolves to it; paint/artifacts is ignored by git
    const under = path.resolve(import.meta.dirname, "../../../paint/artifacts");
    fs.mkdirSync(under, { recursive: true });
    for (const model of [false, true]) {
      const dir = scratch("uxinit-tsc-", under);
      try {
        const args = ["--pathux", "../../..", ...(model ? ["--model"] : [])];
        expect(run(dir, ...args).code).toBe(0);
        // the checkout is above this folder, so excluding it would exclude the app as well
        const tsconfig = path.join(dir, "tsconfig.json");
        fs.writeFileSync(tsconfig, fs.readFileSync(tsconfig, "utf8").replace(', "./../../.."', ""));
        // the app's own file that page.ts imports, which init does not write
        fs.writeFileSync(
          path.join(dir, "app.ts"),
          "export function start() { return { ctx: {} }; }\n"
        );
        // the shell runs tsgo.CMD for this name on Windows, and the script called tsgo elsewhere
        const tsgo = path.resolve(import.meta.dirname, "../../../node_modules/.bin/tsgo");
        try {
          execFileSync(tsgo, ["--noEmit", "-p", path.join(dir, "tsconfig.json")], {
            encoding: "utf8",
            shell   : true,
          });
        } catch (e) {
          throw new Error(String((e as { stdout?: string }).stdout ?? e), { cause: e });
        }
        if (model) {
          // the model it writes is a design that holds up under the static rules
          const made = (await import(pathToFileURL(path.join(dir, "uxmodel/model.ts")).href)) as {
            default: () => Model;
          };
          const result = checkModel(made.default(), { name: "tasks" });
          expect([result.problems, result.violated]).toEqual([[], []]);
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 120_000);

  test("passes the model step in an app whose package is not a module", () => {
    // Playwright loads the rules and the model here, by the nearest package.json's type
    const under = path.resolve(import.meta.dirname, "../../../paint/artifacts");
    fs.mkdirSync(under, { recursive: true });
    const dir = scratch("uxinit-cjs-", under);
    try {
      fs.writeFileSync(path.join(dir, "package.json"), '{ "name": "tasks", "private": true }\n');
      expect(run(dir, "--pathux", "../../..", "--model").code).toBe(0);
      const main = path.resolve(import.meta.dirname, "../../../buildtools/uxmodel/main.ts");
      const step = spawnSync(process.execPath, [main, "run", "--only", "model"], {
        cwd     : dir,
        encoding: "utf8",
      });
      expect(step.status, step.stdout + step.stderr).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
