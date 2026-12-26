// @vitest-environment node
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  findTool,
  missingToolMessage,
  searchedFolders,
} from "../../../buildtools/uxmodel/tools.ts";

const root = path.resolve("/work/app/consumer");
const at = (...folders: string[]) => {
  const files = new Set(folders.map((f) => path.join(f, "node_modules/@playwright/test/cli.js")));
  return (file: string) => files.has(file);
};

describe("findTool", () => {
  test("takes the app's own node_modules first", () => {
    const found = findTool(root, "playwright", at(root, path.resolve("/work/app")));
    expect(found).toEqual({ found: "node_modules/@playwright/test/cli.js" });
  });

  test("walks up through the parents, naming the path from the root", () => {
    const found = findTool(root, "playwright", at(path.resolve("/work/app")));
    expect(found).toEqual({ found: "../node_modules/@playwright/test/cli.js" });
    expect(findTool(root, "playwright", at(path.resolve("/work")))).toEqual({
      found: "../../node_modules/@playwright/test/cli.js",
    });
  });

  test("reports every folder it looked in when there is none", () => {
    const missing = findTool(root, "vitest", () => false);
    expect(missing).toEqual({ looked: searchedFolders(root) });
    expect(searchedFolders(root).slice(0, 3)).toEqual([
      root,
      path.resolve("/work/app"),
      path.resolve("/work"),
    ]);
  });
});

describe("missingToolMessage", () => {
  test("names the package, the root to install it in and where it looked", () => {
    const message = missingToolMessage(root, "playwright", [root, path.resolve("/work")]);
    expect(message).toContain("cannot find @playwright/test");
    expect(message).toContain(`install it in ${root}`);
    expect(message).toContain(path.resolve("/work"));
  });
});
