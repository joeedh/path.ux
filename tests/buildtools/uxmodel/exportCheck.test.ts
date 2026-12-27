// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { exportFileOf, NoReader, readerSettings } from "../../../buildtools/uxmodel/config.ts";
import {
  BadExport,
  claimedProtocols,
  EXPORT_VERSION,
  parseExport,
  serializeExport,
  writeAtomic,
  type ExportedOutput,
} from "../../../buildtools/uxmodel/exportfile.ts";
import {
  checkUsage,
  exportUsage,
  parseCheckArgs,
  parseExportArgs,
} from "../../../buildtools/uxmodel/export_args.ts";
import { planCheck, planExport } from "../../../buildtools/uxmodel/plan_export.ts";
import { planText } from "../../../buildtools/uxmodel/plan.ts";
import { UsageError } from "../../../buildtools/uxmodel/options.ts";
import config from "../../../uxconsumer/uxmodel.config.ts";

const output: ExportedOutput = {
  schema  : { implementations: [{ protocol: "selection" }, { protocol: "selection" }] },
  side    : { states: ["start"] },
  problems: [],
};

describe("the options of export and check", () => {
  test("export reads its options", () => {
    expect(parseExportArgs([])).toMatchObject({ config: null, out: null, port: null });
    expect(parseExportArgs(["--out", "a.json", "--port=5071", "--dry-run"])).toMatchObject({
      out   : "a.json",
      port  : 5071,
      dryRun: true,
    });
    expect(parseExportArgs(["-h"]).help).toBe(true);
  });

  test("check reads its options", () => {
    expect(parseCheckArgs([])).toMatchObject({ config: null, from: null });
    expect(parseCheckArgs(["--from=a.json", "--config", "c.ts"])).toMatchObject({
      from  : "a.json",
      config: "c.ts",
    });
  });

  test.each([
    ["export", ["--update"], /unknown argument "--update"/],
    ["export", ["--from", "x"], /unknown argument "--from"/],
    ["export", ["--port", "x"], /--port takes a port number/],
    ["export", ["--out"], /--out needs a value/],
    ["check", ["--only", "model"], /unknown argument "--only"/],
    ["check", ["--out", "x"], /unknown argument "--out"/],
    ["check", ["stray"], /unknown argument "stray"/],
  ])("%s %j is a usage error", (command, argv, message) => {
    const parse = command === "export" ? parseExportArgs : parseCheckArgs;
    expect(() => parse(argv)).toThrow(UsageError);
    expect(() => parse(argv)).toThrow(message);
  });

  test("each usage lists its options", () => {
    expect(exportUsage).toContain("--out <file>");
    expect(checkUsage).toContain("--from <file>");
    expect(checkUsage).toContain("static tier");
  });
});

describe("the plans", () => {
  const ctx = { config, root: "/app", file: "/app/artifacts/export/model.json", port: 5070 };

  test("export is the build, then the spec, with the reader and the port", () => {
    const steps = planExport({ ...ctx, ownPort: true });
    expect(steps.map((s) => s.name)).toEqual(["build", "export"]);
    expect(steps[1].after).toEqual(["build"]);
    expect(steps[1].env).toMatchObject({
      UXMODEL_READER_PAGE: "uxmodel/index.html",
      UXMODEL_EXPORT     : "/app/artifacts/export/model.json",
      UXMODEL_NAME       : "notes",
      PLAYWRIGHT_PORT    : "5070",
      UXMODEL_OWN_PORT   : "1",
    });
    expect(steps[1].args).toContain("--project=export");
    expect(steps[1].args.join(" ")).toMatch(/playwright\/uxmodel\/export\.config\.ts/);
  });

  test("check is one step with no build, no port and the app's rules", () => {
    const steps = planCheck(ctx);
    expect(steps.map((s) => s.name)).toEqual(["check"]);
    expect(steps[0].after).toEqual([]);
    expect(steps[0].env).toMatchObject({ UXMODEL_RULES: "uxmodel/rules.ts" });
    expect(steps[0].env).not.toHaveProperty("PLAYWRIGHT_PORT");
    expect(steps[0].args).toContain("--project=check");
  });

  test("a protocols module and a read function reach the steps", () => {
    const more = {
      ...config,
      protocols: "uxmodel/protocols.ts",
      reader   : { page: "r.html?x=1", read: "readIt" },
    };
    expect(planCheck({ ...ctx, config: more })[0].env.UXMODEL_PROTOCOLS).toBe(
      "uxmodel/protocols.ts"
    );
    expect(planExport({ ...ctx, config: more })[1].env).toMatchObject({
      UXMODEL_READER_PAGE: "r.html?x=1",
      UXMODEL_READER_READ: "readIt",
    });
  });

  test("a config with no reader has no export", () => {
    const bare = { ...config, reader: undefined };
    expect(() => planExport({ ...ctx, config: bare })).toThrow(NoReader);
    expect(() => readerSettings(bare)).toThrow(/has no reader/);
  });

  test("the dry-run text names each step", () => {
    const text = planText(planCheck(ctx), "bash");
    expect(text).toContain("check");
    expect(text).toContain("UXMODEL_EXPORT=/app/artifacts/export/model.json");
  });

  test("the export file is under the artifacts unless the config names one", () => {
    expect(exportFileOf(config)).toBe("artifacts/uxmodel/export/model.json");
    expect(exportFileOf({ ...config, exportFile: "uxmodel/model.json" })).toBe(
      "uxmodel/model.json"
    );
  });
});

describe("the export file", () => {
  test("round trips, ends with a newline and carries no time", () => {
    const text = serializeExport("notes", output);
    expect(text.endsWith("}\n")).toBe(true);
    expect(text).not.toMatch(/\d{4}-\d\d-\d\d/);
    expect(parseExport(text, "notes").output).toEqual(output);
    expect(serializeExport("notes", output)).toBe(text);
  });

  test("an export with no states is refused", () => {
    expect(() => serializeExport("notes", { ...output, side: { states: [] } })).toThrow(
      /no states/
    );
  });

  test.each([
    ["not json", /is not JSON/],
    ["{}", /not an export/],
    [JSON.stringify({ uxmodelExport: 9, name: "notes", output }), /layout 9/],
    [JSON.stringify({ uxmodelExport: EXPORT_VERSION, name: "other", output }), /is of "other"/],
    [JSON.stringify({ uxmodelExport: EXPORT_VERSION, name: "notes" }), /holds no model/],
  ])("%s is refused", (text, message) => {
    expect(() => parseExport(text, "notes")).toThrow(BadExport);
    expect(() => parseExport(text, "notes")).toThrow(message);
  });

  test("the claimed protocols are listed once", () => {
    expect(claimedProtocols(output)).toEqual(["selection"]);
    expect(claimedProtocols({ ...output, schema: {} })).toEqual([]);
  });

  test("a write leaves no temporary file, and replaces the old one whole", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-export-"));
    const file = path.join(dir, "deep", "model.json");
    writeAtomic(file, "one\n");
    writeAtomic(file, "two\n");
    expect(fs.readFileSync(file, "utf8")).toBe("two\n");
    expect(fs.readdirSync(path.dirname(file))).toEqual(["model.json"]);
  });
});

describe("main.ts export and check, run as a program", () => {
  const main = path.resolve("buildtools/uxmodel/main.ts");
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-ec-"));
  const bare = path.join(cwd, "bare.config.mjs");
  fs.writeFileSync(
    bare,
    `export default { name: "bare", artifacts: "art", viewsDir: "v", traceViews: [], testDirs: [], diffDirs: [], restore: [],
      build: { args: [], bundles: [], sourceDirs: ["."], skipDirs: [] }, specs: { desktop: [], schema: "s", testDir: "." },
      projects: { desktop: "chromium" }, unit: { filters: [] } };\n`
  );
  const withReader = path.join(cwd, "reader.config.mjs");
  fs.writeFileSync(
    withReader,
    fs
      .readFileSync(bare, "utf8")
      .replace('name: "bare"', 'name: "bare", reader: { page: "x.html" }')
  );
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [main, ...args], { cwd, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  test.each([
    [["export", "--help"], /Usage: uxmodel export/],
    [["check", "--help"], /Usage: uxmodel check/],
    [["help", "export"], /Usage: uxmodel export/],
    [["help", "check"], /Usage: uxmodel check/],
  ])("%j prints its usage and exits 0 with no config", (args, text) => {
    const r = run(...args);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(text);
  });

  test.each([
    [["export", "--update"], /unknown argument "--update"/],
    [["check", "--out", "x"], /unknown argument "--out"/],
    [["check", "extra"], /unknown argument "extra"/],
  ])("%j is a usage error, exit 2, before the config", (args, text) => {
    const r = run(...args);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(text);
  });

  test("export with no reader in the config exits 3 and says so", () => {
    const r = run("export", "--config", bare);
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/has no reader/);
  });

  test("check with no export exits 3 and names the fix", () => {
    const r = run("check", "--config", withReader, "--from", path.join(cwd, "none.json"));
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/run uxmodel export first/);
  });

  test("check with a file that is not an export exits 3", () => {
    const junk = path.join(cwd, "junk.json");
    fs.writeFileSync(junk, "{}");
    const r = run("check", "--config", withReader, "--from", junk);
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/not an export/);
  });
});
