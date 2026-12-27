// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

// The showcase is a consumer of path.ux. Everything it takes from the library comes through an
// entry of package.json's exports, never a relative path into scripts/.

const root = path.resolve(import.meta.dirname, "../..");
const showcase = path.join(root, "showcase");
const SKIPPED = new Set(["dist", "node_modules"]);

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sources(file);
    return /\.(ts|tsx)$/.test(entry.name) ? [file] : [];
  });
}

function specifiers(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const found = text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g);
  return [...found].map((m) => m[1]);
}

describe("the showcase app", () => {
  const files = sources(showcase);

  test("has sources to check", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  test("imports the library only as path.ux", () => {
    const reached: string[] = [];
    for (const file of files) {
      for (const spec of specifiers(file)) {
        if (!spec.startsWith(".")) continue;
        const target = path.resolve(path.dirname(file), spec);
        if (!target.startsWith(showcase + path.sep)) {
          reached.push(`${path.relative(root, file)} -> ${spec}`);
        }
      }
    }
    expect(reached).toEqual([]);
  });

  test("takes only path.ux entries that package.json exports", () => {
    const keys = Object.keys(
      (
        JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
          exports: Record<string, string>;
        }
      ).exports
    ).map((key) => key.replace(/^\./, "path.ux"));

    // a key ending in /* exports every path beneath it, as the "./*" catch-all does
    const matchesExport = (spec: string) =>
      keys.some((key) => (key.endsWith("/*") ? spec.startsWith(key.slice(0, -1)) : key === spec));

    const bad: string[] = [];
    for (const file of files) {
      for (const spec of specifiers(file)) {
        if (!spec.startsWith("path.ux")) continue;
        if (!matchesExport(spec)) bad.push(`${path.relative(root, file)} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
