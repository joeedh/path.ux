import fs from "node:fs";
import path from "node:path";

// Where the runner finds Playwright and vitest: in the app's own node_modules, or in any folder
// above it, since a pnpm workspace or a submodule puts them in a parent's

/** The entry file of each tool the runner starts, inside its package folder. */
export const TOOL_ENTRIES = {
  playwright: { pkg: "@playwright/test", entry: "cli.js" },
  vitest    : { pkg: "vitest", entry: "vitest.mjs" },
} as const;

export type ToolName = keyof typeof TOOL_ENTRIES;

/** Each tool's entry file, relative to the root, with forward slashes. */
export type Tools = Record<ToolName, string>;

/** The folders searched for a tool, nearest first. */
export function searchedFolders(root: string): string[] {
  const out: string[] = [];
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    out.push(dir);
    if (path.dirname(dir) === dir) return out;
  }
}

/** A tool's entry file relative to the root, or the folders searched when none has it. */
export function findTool(
  root: string,
  name: ToolName,
  exists: (file: string) => boolean = fs.existsSync
): { found: string } | { looked: string[] } {
  const { pkg, entry } = TOOL_ENTRIES[name];
  const folders = searchedFolders(root);
  for (const dir of folders) {
    const file = path.join(dir, "node_modules", pkg, entry);
    if (exists(file)) return { found: path.relative(root, file).split(path.sep).join("/") };
  }
  return { looked: folders };
}

/** What a missing tool says: the package to install, and where it was looked for. */
export function missingToolMessage(root: string, name: ToolName, looked: readonly string[]) {
  const { pkg } = TOOL_ENTRIES[name];
  return `cannot find ${pkg}; install it in ${root} (looked for node_modules/${pkg} in: ${looked.join(", ")})`;
}
