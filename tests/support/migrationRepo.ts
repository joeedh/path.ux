import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";

const TOOL = path.resolve(__dirname, "../../buildtools/migration.mjs");
export const RECORDS = "documentation/migrations";
const ADDITIONS = RECORDS + "/additions.md";
const FIXTURE = "tests/fixtures/barrel-surface.json";
export const SUBMODULE = "scripts/path-controller";
const FENCE = "```";

let tmp = "";
let template = "";
let env: NodeJS.ProcessEnv = {};

function run(cmd: string, args: string[], cwd: string) {
  const res = spawnSync(cmd, args, { cwd, env, encoding: "utf8" });
  return { code: res.status, out: res.stdout + res.stderr, stdout: res.stdout };
}

/** A throwaway path.ux: a barrel fixture, a file under scripts/ and a path-controller submodule. */
export class Repo {
  constructor(readonly root: string) {}

  git(...args: string[]) {
    const res = run("git", args, this.root);
    if (res.code !== 0) {
      throw new Error("git " + args.join(" ") + "\n" + res.out);
    }
    return res.stdout.trim();
  }

  /** Runs the migration tool on this repository. */
  tool(...args: string[]) {
    return run(process.execPath, [TOOL, ...args, "--root", this.root], this.root);
  }

  write(file: string, text: string) {
    const full = path.join(this.root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }

  remove(file: string) {
    fs.rmSync(path.join(this.root, file));
  }

  commit(message = "change") {
    this.git("add", "-A");
    this.git("commit", "-q", "--allow-empty", "-m", message);
    return this.git("rev-parse", "HEAD");
  }

  barrel(values: string[], types: string[] = [], version = 2) {
    this.write(FIXTURE, JSON.stringify({ version, values, types }));
  }

  additions(...entries: string[]) {
    this.write(ADDITIONS, "# Additions\n\n## Entries\n\n" + entries.join("\n") + "\n");
  }

  record(name: string, front: Record<string, unknown> = {}, body = "") {
    const json = JSON.stringify({
      name,
      status  : "open",
      surfaces: ["api", "modules"],
      searches: [],
      shims   : [],
      ...front,
    });
    this.write(
      RECORDS + "/" + name + ".md",
      FENCE + "json\n" + json + "\n" + FENCE + "\n\n# " + name + "\n\n" + body
    );
  }

  /** The two generated sections, as an author would paste them. */
  deltas(a: string, ...b: string[]) {
    const barrel = this.tool("barrel-diff", a, ...b);
    const modules = this.tool("module-diff", a, ...b);
    expect([barrel.code, modules.code]).toEqual([0, 0]);
    return "## Barrel delta\n\n" + barrel.stdout + "\n## Module delta\n\n" + modules.stdout;
  }

  /** Commits `change` inside the submodule. The caller commits the gitlink. */
  inSubmodule(change: (sub: Repo) => void) {
    const sub = new Repo(path.join(this.root, SUBMODULE));
    change(sub);
    return sub.commit();
  }

  expectClean() {
    const res = this.tool("check");
    expect(res.out).toContain("consistent");
    expect(res.code).toBe(0);
  }

  expectProblem(...parts: string[]) {
    const res = this.tool("check");
    expect(res.code).toBe(1);
    for (const part of parts) {
      expect(res.out).toContain(part);
    }
    return res.out;
  }
}

/** Builds the repository that `copyTemplate` copies. Its last commit adds the records' README. */
export function createTemplate() {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "migration-records-"));
  const config = path.join(tmp, "gitconfig");
  // stands in for the user's git configuration, so nothing in it can change a result
  fs.writeFileSync(
    config,
    "[user]\nname = Test\nemail = test@example.com\n[init]\ndefaultBranch = master\n" +
      "[core]\nautocrlf = false\n[commit]\ngpgsign = false\n"
  );
  env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"]) {
    delete env[key];
  }

  const controller = new Repo(path.join(tmp, "path-controller"));
  controller.write("util/math.ts", "export const one = 1;\n");
  controller.write("util/old.ts", "export const old = 1;\n");
  controller.git("init", "-q");
  controller.commit();

  template = path.join(tmp, "template");
  const repo = new Repo(template);
  repo.barrel(["Button", "Label"], ["Button", "Options"]);
  repo.write("scripts/button.ts", "export class Button {}\n");
  repo.write("scripts/label.ts", "export const Label = 1;\n");
  repo.git("init", "-q");
  // git refuses to clone a submodule from a local path otherwise
  const allow = ["-c", "protocol.file.allow=always"];
  repo.git(...allow, "submodule", "--quiet", "add", controller.root, SUBMODULE);
  repo.commit("the first commit");
  repo.commit("before the records");
  repo.write(RECORDS + "/README.md", "# Migration records\n");
  repo.additions();
  repo.commit("the records");
}

export function removeTemplate() {
  fs.rmSync(tmp, { recursive: true, force: true });
}

let count = 0;

/** A new directory beside the template, for a repository of its own. */
export function newDir(name: string) {
  return path.join(tmp, name + count++);
}

export function copyTemplate() {
  const root = newDir("repo");
  fs.cpSync(template, root, { recursive: true });
  return new Repo(root);
}
