// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

import { insideRepo } from "../../../buildtools/uxmodel/git.ts";

// A run uses git to tell what it changed, so an app outside a repository is refused up front

test("a folder in a git work tree is inside a repository, and one outside any is not", () => {
  expect(insideRepo(path.resolve(import.meta.dirname))).toBe(true);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-norepo-"));
  try {
    expect(insideRepo(outside)).toBe(false);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
