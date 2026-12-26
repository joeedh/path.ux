// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { TRACES_HINT, UPDATE_HINT, viewResult } from "../../../buildtools/uxmodel/view_file";

describe("viewResult", () => {
  let dir = "";
  const saved = { update: process.env.UPDATE_VIEWS, out: process.env.UXMODEL_VIEWS_OUT };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "views-"));
    delete process.env.UPDATE_VIEWS;
    delete process.env.UXMODEL_VIEWS_OUT;
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    for (const [key, value] of [
      ["UPDATE_VIEWS", saved.update],
      ["UXMODEL_VIEWS_OUT", saved.out],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("a file that differs only in CRLF holds the same view", () => {
    const file = path.join(dir, "a.txt");
    fs.writeFileSync(file, "one\r\ntwo\r\n");
    const held = viewResult(file, "one\ntwo\n");
    expect(held.same).toBe(true);
    expect(held.committed).toBe("one\ntwo\n");
  });

  test("a missing file is stale, and is not written", () => {
    const file = path.join(dir, "missing.txt");
    const held = viewResult(file, "text\n");
    expect(held.same).toBe(false);
    expect(held.committed).toBe(null);
    expect(fs.existsSync(file)).toBe(false);
  });

  test("the message names the file and the hint", () => {
    const file = path.join(dir, "a.txt");
    expect(viewResult(file, "x").message).toBe(
      `${file} is stale; rerun with UPDATE_VIEWS=1, or ${UPDATE_HINT}`
    );
    expect(viewResult(file, "x", TRACES_HINT).message).toContain("--update --traces");
  });

  test("UPDATE_VIEWS rewrites a changed view and leaves an unchanged one alone", () => {
    const changed = path.join(dir, "changed.txt");
    const crlf = path.join(dir, "crlf.txt");
    fs.writeFileSync(changed, "old\n");
    fs.writeFileSync(crlf, "same\r\n");
    process.env.UPDATE_VIEWS = "1";
    expect(viewResult(changed, "new\n").same).toBe(true);
    expect(fs.readFileSync(changed, "utf8")).toBe("new\n");
    expect(viewResult(crlf, "same\n").same).toBe(true);
    expect(fs.readFileSync(crlf, "utf8")).toBe("same\r\n");
  });

  test("UXMODEL_VIEWS_OUT gets a fresh copy under the file's basename", () => {
    const out = path.join(dir, "out");
    const file = path.join(dir, "views", "paint.schema.txt");
    process.env.UXMODEL_VIEWS_OUT = out;
    viewResult(file, "fresh\r\n");
    expect(fs.readFileSync(path.join(out, "paint.schema.txt"), "utf8")).toBe("fresh\n");
  });
});
