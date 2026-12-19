import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// The two shells differ only where the touch shell plan says: every other paint source is the
// same code on a desktop and a phone, so none of them asks which shell is running

const PAINT = join(dirname(fileURLToPath(import.meta.url)), "../../paint");

/** The files and folders, relative to paint/, that may ask which shell is running. */
const ALLOWED = [
  "app.ts",
  "core/shell.ts",
  "core/appstate.ts",
  "core/phone_layout.ts",
  "editors/phone/",
  "editors/layers/layer_list.ts",
];

const SWITCHES = /isMobileUI|chooseMobile|cconst\.mobile|fixedLayout|\(pointer: coarse\)/;

/** Every TypeScript source under `dir`, leaving out the git-ignored artifacts. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "artifacts" && name !== "dist" && name !== "node_modules") {
        out.push(...sources(path));
      }
    } else if (name.endsWith(".ts")) {
      out.push(path);
    }
  }
  return out;
}

describe("the shell boundary", () => {
  test("only the shell's own files ask which shell is running", () => {
    const found: string[] = [];
    for (const path of sources(PAINT)) {
      const rel = relative(PAINT, path).replace(/\\/g, "/");
      if (ALLOWED.some((allowed) => rel === allowed || rel.startsWith(allowed))) {
        continue;
      }
      const lines = readFileSync(path, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (SWITCHES.test(line)) {
          found.push(`${rel}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  test("the check sees a switch where one is", () => {
    expect(SWITCHES.test("if (isMobileUI()) {")).toBe(true);
    expect(SWITCHES.test("matchMedia('(pointer: coarse)')")).toBe(true);
  });
});
