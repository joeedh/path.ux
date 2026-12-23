// The git history the migration tool reads. The design is in documentation/plans/migration-records.md

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const FIXTURE = "tests/fixtures/barrel-surface.json";
export const RECORDS = "documentation/migrations";
export const README = RECORDS + "/README.md";
export const ADDITIONS = RECORDS + "/additions.md";
export const SUBMODULE = "scripts/path-controller";

/** A failure the user can act on. It is printed without a stack trace. */
export class MigrationError extends Error {}

// set by git when it runs a hook, and they would point every command at that repository
const HOOK_VARS = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX", "GIT_COMMON_DIR"];

function gitEnv(extra) {
  const env = { ...process.env, ...extra };
  for (const key of HOOK_VARS) {
    if (!extra || !(key in extra)) {
      delete env[key];
    }
  }
  return env;
}

// user settings that would change what the commands below print
const SETTINGS = [
  "core.quotePath=false",
  "color.ui=false",
  "log.follow=false",
  "log.showSignature=false",
  "log.diffMerges=first-parent",
  // this beats the same key in .gitmodules
  "submodule." + SUBMODULE + ".ignore=none",
  "core.hooksPath=/dev/null",
].flatMap((setting) => ["-c", setting]);

/** Runs git in `dir` and returns its stdout. */
export function git(dir, args, { env, input = "", encoding = "utf8" } = {}) {
  try {
    return execFileSync("git", ["-C", dir, ...SETTINGS, ...args], {
      encoding,
      env      : gitEnv(env),
      // as bytes, because encoding would apply to a string too
      input    : Buffer.from(input),
      maxBuffer: 1 << 28,
      stdio    : "pipe",
    });
  } catch (error) {
    const detail = String(error.stderr || error.message).trim();
    throw new MigrationError("git " + args.join(" ") + " failed in " + dir + "\n" + detail);
  }
}

/** Like `git`, but returns undefined when the command fails. */
export function tryGit(dir, args) {
  try {
    return git(dir, args);
  } catch {
    return undefined;
  }
}

export const lines = (text) => text.split(/\r?\n/).filter(Boolean);
export const short = (sha) => sha.slice(0, 8);

/** Resolves symlinks and Windows short names, so two spellings of a directory compare equal. */
export function canonical(dir) {
  const real = fs.realpathSync.native(dir);
  return process.platform === "win32" ? real.toLowerCase() : real;
}

/** The commit that a command-line argument names. */
export function resolveCommit(root, rev) {
  const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", rev + "^{commit}"];
  const sha = tryGit(root, args)?.trim();
  if (!sha) {
    throw new MigrationError("path.ux has no commit named " + rev + ". Run git fetch in " + root);
  }
  return sha;
}

/** The answers git gives about the repository that `dir` is in. */
function describeRepo(dir) {
  const args = [
    "rev-parse",
    "--is-shallow-repository",
    "--show-toplevel",
    "HEAD",
    "--git-path",
    "index",
  ];
  const [shallow, top, head, index] = lines(git(dir, args));
  return { shallow: shallow !== "false", top, head, index: path.resolve(dir, index) };
}

/** Reads the output of `git diff --raw --no-abbrev`. A path keeps the quotes git puts on an odd name. */
function parseRaw(text) {
  return lines(text).map((line) => {
    const [, oldMode, newMode, oldId, newId, status, file] =
      /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) (\w)\t(.*)$/.exec(line);
    return { oldMode, newMode, oldId, newId, status, file };
  });
}

function shallowError(dir, fix) {
  return new MigrationError(
    dir + " is a shallow clone, and the records need all of its history. Run:\n  " + fix
  );
}

/**
 * The history the tool reads: the first-parent line of `HEAD`, oldest first, and then the working
 * tree. A point on it is an index into `points`, and each point is a commit or a tree. When `tip`
 * is given, the line ends at that commit and the working tree is left out.
 */
export class History {
  constructor(root, tip) {
    this.root = root;
    this.sub = path.join(root, SUBMODULE);
    this.texts = new Map();

    const repo = describeRepo(root);
    if (repo.shallow) {
      throw shallowError(root, "git fetch --unshallow");
    }
    const end = resolveCommit(root, tip ?? "HEAD");
    this.points = lines(git(root, ["rev-list", "--first-parent", "--reverse", end]));
    this.head = this.points.length - 1;
    this.index = new Map(this.points.map((sha, i) => [sha, i]));

    const link = this.gitlink(end) && this.requireSubmodule();
    this.hasWorkingTree = tip === undefined;
    if (this.hasWorkingTree) {
      this.points.push(this.writeWorkingTree(repo.index, link));
    }
    this.last = this.points.length - 1;
  }

  /** Makes sure the submodule can be read, and returns the commit it has checked out. */
  requireSubmodule() {
    const repo = fs.existsSync(this.sub) && describeRepo(this.sub);
    // in an uninitialised submodule git answers from the parent repository
    if (!repo || canonical(repo.top) !== canonical(this.sub)) {
      throw new MigrationError(
        SUBMODULE + " is not initialised. Run:\n  git submodule update --init " + SUBMODULE
      );
    }
    if (repo.shallow) {
      throw shallowError(this.sub, "git -C " + SUBMODULE + " fetch --unshallow");
    }
    return repo.head;
  }

  /**
   * Writes the working tree as a git tree and returns its id. It goes through a copy of the index,
   * so nothing the user has staged changes. The blobs and trees it writes are left for git to prune.
   */
  writeWorkingTree(realIndex, link) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migration-index-"));
    try {
      const index = path.join(dir, "index");
      if (fs.existsSync(realIndex)) {
        fs.copyFileSync(realIndex, index);
      }

      const env = { GIT_INDEX_FILE: index };
      // git add refuses a path that is neither on disk nor tracked
      const paths = ["scripts", "documentation", FIXTURE].filter(
        (p) => fs.existsSync(path.join(this.root, p)) || git(this.root, ["ls-files", "--", p])
      );
      git(this.root, ["add", "-A", "--", ...paths], { env });
      if (link) {
        // git add skips a submodule whose ignore setting is "all"
        const entry = "160000," + link + "," + SUBMODULE;
        git(this.root, ["update-index", "--add", "--cacheinfo", entry], { env });
      }
      return git(this.root, ["write-tree"], { env }).trim();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  isWorkingTree(point) {
    return this.hasWorkingTree && point === this.last;
  }

  label(point) {
    return this.isWorkingTree(point) ? "the working tree" : short(this.points[point]);
  }

  /** The id a manifest shows for a point, which is null for the working tree. */
  sha(point) {
    return this.isWorkingTree(point) ? null : this.points[point];
  }

  /** The text of a file at a commit or tree, or undefined when it is not there. */
  read(treeish, file) {
    this.readAll([treeish], file);
    return this.texts.get(treeish + ":" + file);
  }

  /** Reads one file at many commits with a single git process, for `read` to answer from. */
  readAll(treeishes, file) {
    const keys = treeishes.map((t) => t + ":" + file).filter((key) => !this.texts.has(key));
    if (keys.length === 0) {
      return;
    }
    const input = keys.join("\n") + "\n";
    const out = git(this.root, ["cat-file", "--batch"], { input, encoding: "buffer" });
    let at = 0;
    for (const key of keys) {
      const end = out.indexOf("\n", at);
      const header = out.toString("utf8", at, end);
      at = end + 1;
      if (header === key + " missing") {
        this.texts.set(key, undefined);
        continue;
      }
      const size = Number(header.split(" ").at(-1));
      this.texts.set(key, out.toString("utf8", at, at + size));
      at += size + 1;
    }
  }

  /** Whether `file` names a file, and not a directory, at a commit or tree. */
  hasFile(treeish, file) {
    return /^100\d+ blob /.test(
      (file && tryGit(this.root, ["ls-tree", treeish, "--", file])) || ""
    );
  }

  /** Reads what each point after `from` changed, which `changesTo` and `changed` then answer from. */
  load(from) {
    const flags = ["--raw", "--no-abbrev", "--no-renames"];
    const paths = ["--", "scripts/", RECORDS, FIXTURE];
    const range = this.points[from] + ".." + this.points[this.head];
    const log = git(this.root, [
      "log",
      "--first-parent",
      "-m",
      "--format=commit %H",
      ...flags,
      range,
      ...paths,
    ]);

    this.changes = [];
    for (const block of log.split(/^commit /m).filter(Boolean)) {
      const end = block.indexOf("\n");
      const point = this.index.get(block.slice(0, end));
      this.changes.unshift({ point, files: parseRaw(block.slice(end)) });
    }
    if (this.hasWorkingTree) {
      const trees = [this.points[this.head], this.points[this.last]];
      const files = parseRaw(git(this.root, ["diff", ...flags, ...trees, ...paths]));
      this.changes.push({ point: this.last, files });
    }
  }

  /** Every file changed after `from`, up to and including `to`, oldest first. */
  changed(from, to) {
    return this.changes
      .filter(({ point }) => point > from && point <= to)
      .flatMap(({ point, files }) => files.map((change) => ({ ...change, point })));
  }

  /** The changes to one file after `from`, up to and including `to`, oldest first. */
  changesTo(file, from, to) {
    return this.changed(from, to).filter((change) => change.file === file);
  }

  /** The path-controller commit that a commit or tree pins, or undefined when it pins none. */
  gitlink(treeish) {
    return /^160000 commit ([0-9a-f]+)/.exec(
      git(this.root, ["ls-tree", treeish, "--", SUBMODULE])
    )?.[1];
  }

  /** Throws when the submodule lacks a commit that the history of path.ux pins. */
  requireLinks(links) {
    const input = links.join("\n") + "\n";
    const found = lines(git(this.sub, ["cat-file", "--batch-check"], { input }));
    const missing = links.find((link, i) => !found[i].startsWith(link + " commit"));
    if (missing) {
      throw new MigrationError(
        SUBMODULE +
          " has no commit " +
          missing +
          ", which the history of path.ux names. Run:\n" +
          "  git -C " +
          SUBMODULE +
          " fetch origin " +
          missing
      );
    }
  }

  /** Compares two path-controller commits that gitlinks name. */
  subDiff(a, b, flags) {
    this.requireLinks([a, b]);
    return git(this.sub, ["diff", ...flags, a, b]);
  }

  /** The files each submodule bump adds and deletes, as one list per `[from, to]` pair. */
  subBumps(pairs) {
    if (pairs.length === 0) {
      return [];
    }
    this.requireLinks(pairs.flat());
    // diff-tree reads each line as a commit and the parent to compare it with
    const input = pairs.map(([from, to]) => to + " " + from + "\n").join("");
    const flags = ["-r", "--always", "--no-renames", "--name-status", "--diff-filter=AD"];
    const bumps = [];
    for (const line of lines(git(this.sub, ["diff-tree", "--stdin", ...flags], { input }))) {
      const change = /^([AD])\t(.*)$/.exec(line);
      if (change) {
        bumps.at(-1).push({ status: change[1], file: change[2] });
      } else {
        bumps.push([]);
      }
    }
    return bumps;
  }
}
