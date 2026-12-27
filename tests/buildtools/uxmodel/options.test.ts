// @vitest-environment node
import { describe, expect, test } from "vitest";

import {
  configArg,
  parseArgs,
  PARTS,
  RUN_OPTIONS,
  usage,
} from "../../../buildtools/uxmodel/args.ts";
import {
  optionsHelp,
  parseOptions,
  UsageError,
  type OptionSpec,
} from "../../../buildtools/uxmodel/options.ts";

describe("parseOptions", () => {
  const spec: OptionSpec[] = [
    { name: "flag", short: "f", summary: "a flag" },
    { name: "name", value: "text", summary: "a value" },
    { name: "level", value: "all", bare: "some", summary: "a value that may be left out" },
  ];

  test("reads flags, values, inline values and the short form, in order", () => {
    const parsed = parseOptions(spec, ["-f", "--name", "a", "--name=b=c", "--level"]);
    expect(parsed.has("flag")).toBe(true);
    expect(parsed.all("name")).toEqual(["a", "b=c"]);
    expect(parsed.last("name")).toBe("b=c");
    expect(parsed.last("level")).toBe("some");
    expect(parsed.has("missing")).toBe(false);
  });

  test("a value may start with one dash, and not with two", () => {
    expect(parseOptions(spec, ["--name", "-x"]).last("name")).toBe("-x");
    expect(parseOptions(spec, ["--name=--x"]).last("name")).toBe("--x");
    expect(() => parseOptions(spec, ["--name", "--flag"])).toThrow(/--name needs a value/);
  });

  test.each([
    [["--nope"], 'unknown argument "--nope"'],
    [["--nope=1"], 'unknown argument "--nope=1"'],
    [["stray"], 'unknown argument "stray"'],
    [[""], 'unknown argument ""'],
    [["--", "x"], 'unknown argument "--"'],
    [["--level", "all"], 'unknown argument "all"'],
    [["--flag=1"], "--flag takes no value"],
    [["--name"], "--name needs a value"],
  ])("%j is a usage error: %s", (argv, message) => {
    expect(() => parseOptions(spec, argv)).toThrow(UsageError);
    expect(() => parseOptions(spec, argv)).toThrow(message);
  });

  test("a value is checked where it is given, and the first fault is the one reported", () => {
    const checked: OptionSpec[] = [
      {
        name   : "n",
        value  : "n",
        summary: "",
        check: (v, flag) => {
          if (v === "bad") throw new UsageError(`${flag} dislikes ${v}`);
        },
      },
    ];
    expect(() => parseOptions(checked, ["--n", "bad", "--other"])).toThrow(/--n dislikes bad/);
  });
});

describe("optionsHelp", () => {
  test("lines the summaries up, shows a short form and an optional value", () => {
    const help = optionsHelp([
      { name: "help", short: "h", summary: "show this text" },
      { name: "level", value: "all", bare: "some", summary: "first\nsecond" },
      { name: "name", value: "text", summary: "a value" },
    ]);
    expect(help).toBe(
      [
        "  -h, --help     show this text",
        "  --level[=all]  first",
        "                 second",
        "  --name <text>  a value",
      ].join("\n")
    );
  });
});

describe("the run command's options", () => {
  test.each([
    [[], { update: false, traces: "none", only: false, port: null, config: null }],
    [["--traces"], { traces: "desktop" }],
    [["--update"], { update: true }],
    [["--config", "x.ts"], { config: "x.ts" }],
    [["--config", "x.ts", "--only", "model"], { config: "x.ts", only: true }],
    [["--traces=all", "--serial"], { traces: "all", serial: true }],
  ])("%j", (argv, expected) => {
    expect(parseArgs(argv)).toMatchObject(expected);
  });

  test("--only=model,unit keeps the parts' order, and --only= names the empty part", () => {
    expect(parseArgs(["--only=unit,model"]).parts).toEqual(["model", "unit"]);
    expect(() => parseArgs(["--only="])).toThrow('not ""');
    expect(parseArgs(["--only", " unit"]).parts).toEqual(["unit"]);
    expect(PARTS).toContain("unit");
  });

  test("--traces all, with a space, is an unknown argument", () => {
    expect(() => parseArgs(["--traces", "all"])).toThrow('unknown argument "all"');
  });

  test("-h asks for help, and a bad argument after it is still an error", () => {
    expect(parseArgs(["-h"]).help).toBe(true);
    expect(() => parseArgs(["--help", "--bogus"])).toThrow(/unknown argument/);
  });

  test("a negative port is a port error, not a missing value", () => {
    expect(() => parseArgs(["--port", "-1"])).toThrow(/--port takes a port number/);
  });

  test("the last --config wins, in parseArgs and in configArg", () => {
    expect(parseArgs(["--config", "a.ts", "--config=b.ts"]).config).toBe("b.ts");
    expect(configArg(["--config", "a.ts", "--config=b.ts"])).toBe("b.ts");
  });

  test("the usage text lists every option, with the app's name or a default", () => {
    const text = usage("notes");
    for (const o of RUN_OPTIONS) expect(text).toContain(`--${o.name}`);
    expect(text).toContain("Builds notes,");
    expect(usage()).toContain("Builds the app,");
    expect(text).toContain("--traces[=all]");
  });
});
