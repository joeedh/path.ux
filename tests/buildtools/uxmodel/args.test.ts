// @vitest-environment node
import { describe, expect, test } from "vitest";

import { parseArgs, PARTS, UsageError } from "../../../buildtools/uxmodel/args.ts";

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
    [["--only", "phone"], /--only takes desktop, touch, unit/],
    [["--port", "x"], /--port takes a port number/],
    [["--port", "0"], /--port takes a port number/],
    [["--port", "70000"], /--port takes a port number/],
    [["--traces=phone"], /--traces takes desktop or all/],
    [["--update=1"], /takes no value/],
    [["--only", "unit", "--traces"], /--only cannot be used with --traces/],
  ])("%j is a usage error", (argv, message) => {
    expect(() => parseArgs(argv)).toThrow(UsageError);
    expect(() => parseArgs(argv)).toThrow(message);
  });
});
