import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// What git says about the checkout before and after a run, and the restore of tracked build
// output and screenshots a run should not have touched

const git = (root: string, args: readonly string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** The checkout's dirty paths, from `git status --porcelain`, with their two-letter codes. */
export function dirtyPaths(root: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of git(root, ["status", "--porcelain", "-z", "--untracked-files=no"]).split(
    "\0"
  )) {
    if (line.length > 3) out.set(line.slice(3), line.slice(0, 2));
  }
  return out;
}

/** The commit HEAD names, or "unknown" outside a repository. */
export function headCommit(root: string): string {
  try {
    return git(root, ["rev-parse", "--short", "HEAD"]).trim();
  } catch {
    return "unknown";
  }
}

/** The paths a run dirtied that were clean before it. */
export function newlyDirty(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...after.keys()].filter((p) => !before.has(p)).sort();
}

/** The paths restored when a run dirtied them: build output and screenshots. */
export const RESTORED = ["dist/", "playwright/screenshots/"];

/** Restores the given paths from the index with `git checkout --`. */
export function restore(root: string, paths: readonly string[]) {
  if (paths.length > 0) git(root, ["checkout", "--", ...paths]);
}

/** A hash of every file under the given folders, keyed by its path relative to the root. */
export function fileHashes(root: string, dirs: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (rel: string) => {
    const abs = path.join(root, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) {
        out.set(
          child,
          crypto
            .createHash("sha1")
            .update(fs.readFileSync(path.join(root, child)))
            .digest("hex")
        );
      }
    }
  };
  for (const dir of dirs) {
    if (fs.existsSync(path.join(root, dir))) walk(dir);
  }
  return out;
}

/** The files whose hash changed, appeared or vanished between two `fileHashes`. */
export function changedFiles(before: Map<string, string>, after: Map<string, string>): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  return [...keys].filter((k) => before.get(k) !== after.get(k)).sort();
}
