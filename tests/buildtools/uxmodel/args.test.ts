// @vitest-environment node
import { describe, expect, test } from "vitest";

import { configArg, parseArgs, PARTS, UsageError } from "../../../buildtools/uxmodel/args.ts";

describe("parseArgs", () => {
  test("no arguments run every part, without traces", () => {
    const opts = parseArgs([]);
    expect(opts).toMatchObject({ update: false, traces: "none", only: false, port: null });
    expect(opts.parts).toEqual(PARTS);
  });

  test("each flag", () => {
    expect(parseArgs(["--update"]).update).toBe(true);
    expect(parseArgs(["--serial"]).serial).toBe(true);
    expect(parseArgs(["--dry-run"]).dryRun).toBe(true);
    expect(parseArgs(["--verbose"]).verbose).toBe(true);
    expect(parseArgs(["--help"]).help).toBe(true);
    expect(parseArgs(["--port", "5070"]).port).toBe(5070);
    expect(parseArgs(["--port=5071"]).port).toBe(5071);
  });

  test("--traces takes desktop or all", () => {
    expect(parseArgs(["--traces"]).traces).toBe("desktop");
    expect(parseArgs(["--traces=desktop"]).traces).toBe("desktop");
    expect(parseArgs(["--traces=all"]).traces).toBe("all");
  });

  test("--only takes a comma list, kept in the parts' order", () => {
    expect(parseArgs(["--only", "unit,desktop"]).parts).toEqual(["desktop", "unit"]);
    expect(parseArgs(["--only=touch"]).parts).toEqual(["touch"]);
    expect(parseArgs(["--only", "touch", "--only", "unit"]).parts).toEqual(["touch", "unit"]);
    expect(parseArgs(["--only", "touch"]).only).toBe(true);
  });

  test.each([
    [["--bogus"], /unknown argument/],
    [["--only"], /needs a value/],
    [["--only", "--update"], /needs a value/],
    [["--only", "phone"], /--only takes model, desktop, touch, unit/],
    [["--port", "x"], /--port takes a port number/],
    [["--port", "0"], /--port takes a port number/],
    [["--port", "70000"], /--port takes a port number/],
    [["--traces=phone"], /--traces takes desktop or all/],
    [["--update=1"], /takes no value/],
    [["--config"], /--config needs a value/],
    [["--config", "--update"], /--config needs a value/],
    [["--only", "unit", "--traces"], /--only cannot be used with --traces/],
  ])("%j is a usage error", (argv, message) => {
    expect(() => parseArgs(argv)).toThrow(UsageError);
    expect(() => parseArgs(argv)).toThrow(message);
  });
});

describe("--config", () => {
  test("names the config file, or leaves it to the default", () => {
    expect(parseArgs([]).config).toBeNull();
    expect(parseArgs(["--config", "app/uxmodel.config.ts"]).config).toBe("app/uxmodel.config.ts");
    expect(parseArgs(["--config=a.ts", "--update"])).toMatchObject({
      config: "a.ts",
      update: true,
    });
  });

  test("configArg finds it before the rest is checked", () => {
    expect(configArg(["--update", "--config", "x.ts"])).toBe("x.ts");
    expect(configArg(["--config=y.ts"])).toBe("y.ts");
    expect(configArg(["--bogus"])).toBeNull();
    expect(configArg(["--config"])).toBeNull();
  });
});
