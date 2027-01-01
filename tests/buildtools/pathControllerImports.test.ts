// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

// path-controller is a submodule other repos can use without path.ux, so nothing in it imports a file
// outside it. The typecheck pass over its own tsconfig would follow such an import and pass

const root = path.resolve(import.meta.dirname, "../../scripts/path-controller");

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(file);
    return /\.(ts|js)$/.test(entry.name) ? [file] : [];
  });
}

/** Strips block comments, whose usage examples hold imports that no one runs. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");

test("path-controller imports nothing outside itself", () => {
  const files = sources(root);
  expect(files.length).toBeGreaterThan(50);

  const reached: string[] = [];
  for (const file of files) {
    const found = code(fs.readFileSync(file, "utf8")).matchAll(
      /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["'](\.[^"'\n]*)["']/g
    );
    for (const [, spec] of found) {
      if (!path.resolve(path.dirname(file), spec).startsWith(root + path.sep)) {
        reached.push(`${path.relative(root, file)} -> ${spec}`);
      }
    }
  }
  expect(reached).toEqual([]);
});
