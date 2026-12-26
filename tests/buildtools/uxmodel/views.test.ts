// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import config from "../../../uxmodel.config.ts";
import { countsChange, lineDiff, staleViews } from "../../../buildtools/uxmodel/views.ts";

describe("lineDiff", () => {
  test("CRLF-only differences are the same", () => {
    expect(lineDiff("a\r\nb\r\n", "a\nb\n")).toEqual({ added: 0, removed: 0 });
  });

  test("counts lines only in each side", () => {
    expect(lineDiff("a\nb\nc\nd\n", "a\nx\nc\nd\ny\nz\n")).toEqual({ added: 3, removed: 1 });
    expect(lineDiff("", "a\nb\n")).toEqual({ added: 2, removed: 0 });
  });
});

describe("countsChange", () => {
  const header = (s: string) => `# title\n# distinct findings by status: ${s}\nrest\n`;

  test("names the statuses whose counts changed", () => {
    expect(
      countsChange(header("violated 3, proved 49, waived 2"), header("violated 5, proved 49"))
    ).toBe("violated 3 -> 5, waived 2 -> 0");
  });

  test("is empty without a header on both sides", () => {
    expect(countsChange("no header\n", header("violated 1"))).toBe("");
  });
});

describe("staleViews", () => {
  let root = "";
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-views-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  test("lists each fresh copy that differs, and marks trace views", () => {
    write("tests/uxadapter/views/paint.schema.txt", "a\r\nb\r\n");
    write(
      "tests/uxadapter/views/paint.findings.txt",
      "# distinct findings by status: violated 3\n"
    );
    write("tests/uxadapter/views/paint.trace_findings.txt", "old\n");
    write("fresh/paint.schema.txt", "a\nb\n");
    write("fresh/paint.findings.txt", "# distinct findings by status: violated 5\nnew\n");
    write("fresh/paint.trace_findings.txt", "new\n");
    write("fresh/paint.new.txt", "x\n");
    expect(staleViews(root, "fresh", config)).toEqual([
      {
        view   : "tests/uxadapter/views/paint.findings.txt",
        fresh  : "fresh/paint.findings.txt",
        added  : 2,
        removed: 1,
        counts : "violated 3 -> 5",
        trace  : false,
      },
      {
        view   : "tests/uxadapter/views/paint.new.txt",
        fresh  : "fresh/paint.new.txt",
        added  : 1,
        removed: 0,
        counts : "",
        trace  : false,
      },
      {
        view   : "tests/uxadapter/views/paint.trace_findings.txt",
        fresh  : "fresh/paint.trace_findings.txt",
        added  : 1,
        removed: 1,
        counts : "",
        trace  : true,
      },
    ]);
  });

  test("a missing folder has no stale views", () => {
    expect(staleViews(root, "nowhere", config)).toEqual([]);
  });
});
