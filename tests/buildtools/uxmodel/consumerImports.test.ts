// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

// uxconsumer/ stands in for an app that pins path.ux. Whatever it takes from path.ux comes through
// an entry in package.json's exports, never a path into the checkout, so a gap in the entries
// shows here instead of in the first real consumer

const root = path.resolve(import.meta.dirname, "../../..");
const fixture = path.join(root, "uxconsumer");
const SKIPPED = new Set(["dist", "artifacts", "node_modules"]);

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sources(file);
    return /\.(ts|mjs)$/.test(entry.name) ? [file] : [];
  });
}

/** Every module specifier the file imports, re-exports or imports dynamically. */
function specifiers(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const found = text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g);
  return [...found].map((m) => m[1]);
}

const exportKeys = Object.keys(
  (
    JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      exports: Record<string, string>;
    }
  ).exports
).map((key) => key.replace(/^\./, "path.ux"));

describe("the uxconsumer fixture", () => {
  const files = sources(fixture);

  test("has sources to check", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  test("reaches nothing outside its own folder by a relative path", () => {
    const outside = files.flatMap((file) =>
      specifiers(file)
        .filter((s) => s.startsWith("."))
        .filter((s) => !path.resolve(path.dirname(file), s).startsWith(fixture + path.sep))
        .map((s) => `${path.relative(root, file)}: ${s}`)
    );
    expect(outside).toEqual([]);
  });

  test("takes everything from path.ux through a named export of package.json", () => {
    const unnamed = files.flatMap((file) =>
      specifiers(file)
        .filter((s) => s === "path.ux" || s.startsWith("path.ux/"))
        .filter((s) => s !== "path.ux" && !exportKeys.includes(s))
        .map((s) => `${path.relative(root, file)}: ${s}`)
    );
    expect(unnamed).toEqual([]);
  });
});
