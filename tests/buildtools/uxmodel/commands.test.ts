// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { commandOf, COMMANDS, helpFor, masterUsage } from "../../../buildtools/uxmodel/commands.ts";

describe("commandOf", () => {
  test.each([
    [[], { kind: "run", args: [] }],
    [["--traces"], { kind: "run", args: ["--traces"] }],
    [["--update", "--help"], { kind: "run", args: ["--update", "--help"] }],
    [["--config", "x.ts", "--help"], { kind: "run", args: ["--config", "x.ts", "--help"] }],
    [["run"], { kind: "run", args: [] }],
    [["run", "--traces"], { kind: "run", args: ["--traces"] }],
    [["init", "--model"], { kind: "init", args: ["--model"] }],
    [["export", "--out", "a.json"], { kind: "export", args: ["--out", "a.json"] }],
    [["check", "--from", "a.json"], { kind: "check", args: ["--from", "a.json"] }],
    [["help", "export"], { kind: "help", topic: "export" }],
    [["help", "check"], { kind: "help", topic: "check" }],
    [["--help"], { kind: "help", topic: null }],
    [["-h"], { kind: "help", topic: null }],
    [["help"], { kind: "help", topic: null }],
    [["help", "run"], { kind: "help", topic: "run" }],
    [["help", "init"], { kind: "help", topic: "init" }],
    [["help", "help"], { kind: "help", topic: "help" }],
  ])("%j", (argv, expected) => {
    expect(commandOf(argv)).toEqual(expected);
  });

  test.each([
    [["bogus"], 'unknown command "bogus"'],
    [["RUN"], 'unknown command "RUN"'],
    [["Init"], 'unknown command "Init"'],
    [[""], 'unknown command ""'],
    [["help", "nonsense"], 'unknown command "nonsense"'],
    [["help", "init", "extra"], "help takes at most one command"],
  ])("%j is an error: %s", (argv, message) => {
    expect(commandOf(argv)).toEqual({ kind: "error", message });
  });

  test("a command word after an option is left for the run command to refuse", () => {
    expect(commandOf(["--update", "run"])).toEqual({ kind: "run", args: ["--update", "run"] });
    expect(commandOf(["run", "run"])).toEqual({ kind: "run", args: ["run"] });
    expect(commandOf(["init", "run"])).toEqual({ kind: "init", args: ["run"] });
  });
});

describe("the help", () => {
  test("the master usage lists every command, and each topic has its own usage", () => {
    for (const c of COMMANDS) expect(masterUsage).toContain(c.name);
    expect(helpFor(null)).toBe(masterUsage);
    expect(helpFor("run")).toMatch(/^Usage: uxmodel \[run\]/);
    expect(helpFor("init")).toMatch(/^Usage: uxmodel init/);
    expect(helpFor("help")).toBe(masterUsage);
    expect(helpFor("export")).toMatch(/^Usage: uxmodel export/);
    expect(helpFor("check")).toMatch(/^Usage: uxmodel check/);
  });
});

describe("main.ts, run as a program in a folder with no config", () => {
  const main = path.resolve("buildtools/uxmodel/main.ts");
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-cli-"));
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [main, ...args], { cwd, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  test.each([
    [["--help"], 0, /Usage: uxmodel <command>/],
    [["help", "init"], 0, /Usage: uxmodel init/],
    [["run", "--help"], 0, /Usage: uxmodel \[run\]/],
    [["--help", "--bogus"], 0, /Usage: uxmodel <command>/],
  ])("%j exits %i without a config", (args, code, text) => {
    const r = run(...args);
    expect(r.code).toBe(code);
    expect(r.out).toMatch(text);
  });

  test.each([
    [["bogus"], /unknown command "bogus"/],
    [["--bogus"], /unknown argument "--bogus"/],
    [["--update", "run"], /unknown argument "run"/],
    [["init", "--bogus"], /unknown argument "--bogus"/],
    [["init", "foo"], /unknown argument "foo"/],
    [["--traces", "all"], /unknown argument "all"/],
  ])("%j is a usage error, exit 2, before the config is looked for", (args, text) => {
    const r = run(...args);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(text);
  });

  test("a valid run with no config exits 3, naming the config", () => {
    const r = run("--serial");
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/cannot load the config/);
  });
});
