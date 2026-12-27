import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// What git says about the checkout before and after a run, and the restore of tracked build
// output and screenshots a run should not have touched

const git = (root: string, args: readonly string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** Whether the root is inside a git repository, which a run needs to tell what it changed. */
export function insideRepo(root: string): boolean {
  try {
    return git(root, ["rev-parse", "--is-inside-work-tree"]).trim() === "true";
  } catch {
    return false;
  }
}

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

/** Lines added and removed in each file against the index; a file that matches it is left out. */
export function lineCounts(
  root: string,
  files: readonly string[]
): { file: string; added: number; removed: number }[] {
  if (files.length === 0) return [];
  const counts = new Map<string, [number, number]>();
  for (const line of git(root, ["diff", "--numstat", "--", ...files]).split(/\r?\n/)) {
    const [added, removed, file] = line.split("\t");
    if (file) counts.set(file, [Number(added) || 0, Number(removed) || 0]);
  }
  const tracked = new Set(
    git(root, ["ls-files", "--", ...files])
      .split(/\r?\n/)
      .filter(Boolean)
  );
  return files.flatMap((file) => {
    const known = counts.get(file);
    if (known) return [{ file, added: known[0], removed: known[1] }];
    if (tracked.has(file)) return [];
    const abs = path.join(root, file);
    const added = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8").split(/\r?\n/).length - 1 : 0;
    return [{ file, added, removed: 0 }];
  });
}
