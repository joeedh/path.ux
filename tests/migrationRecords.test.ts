// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

const TOOL = path.resolve(__dirname, "../buildtools/migration.mjs");
const RECORDS = "documentation/migrations";
const ADDITIONS = RECORDS + "/additions.md";
const FIXTURE = "tests/fixtures/barrel-surface.json";
const SUBMODULE = "scripts/path-controller";
const FENCE = "```";

let tmp = "";
let template = "";
let env: NodeJS.ProcessEnv = {};

function run(cmd: string, args: string[], cwd: string) {
  const res = spawnSync(cmd, args, { cwd, env, encoding: "utf8" });
  return { code: res.status, out: res.stdout + res.stderr, stdout: res.stdout };
}

/** A throwaway path.ux: a barrel fixture, a file under scripts/ and a path-controller submodule. */
class Repo {
  constructor(readonly root: string) {}

  git(...args: string[]) {
    const res = run("git", args, this.root);
    if (res.code !== 0) {
      throw new Error("git " + args.join(" ") + "\n" + res.out);
    }
    return res.stdout.trim();
  }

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

beforeAll(() => {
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
  repo.commit("before the records");
  repo.write(RECORDS + "/README.md", "# Migration records\n");
  repo.additions();
  repo.commit("the records");
}, 60000);

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("migration check", { timeout: 60000 }, () => {
  let repo: Repo;
  let count = 0;

  beforeEach(() => {
    const root = path.join(tmp, "repo" + count++);
    fs.cpSync(template, root, { recursive: true });
    repo = new Repo(root);
  });

  test("a history with no records passes, and the check leaves the index alone", () => {
    repo.write("scripts/staged.ts", "export {};\n");
    repo.git("add", "scripts/staged.ts");
    repo.write("scripts/new.ts", "export {};\n");
    const before = repo.git("status", "--porcelain");
    repo.expectClean();
    expect(repo.git("status", "--porcelain")).toBe(before);
  });

  test("a record opened and closed across several commits", () => {
    const base = repo.git("rev-parse", "HEAD");
    repo.record("rework");
    repo.commit("open");
    repo.barrel(["Button"], ["Button", "Options"]);
    repo.remove("scripts/label.ts");
    repo.commit("remove Label");
    repo.expectClean();

    repo.record("rework", { status: "closed" });
    repo.expectProblem(
      '"Barrel delta" section',
      '"Module delta" section',
      "barrel-diff " + base.slice(0, 8)
    );

    // checked before the closing commit exists, and again after it
    repo.record("rework", { status: "closed" }, repo.deltas(base));
    repo.expectClean();
    const result = repo.commit("close");
    repo.expectClean();

    // work after the record closes is in a new gap
    repo.write("scripts/later.ts", "export {};\n");
    repo.commit();
    repo.expectClean();

    const { epoch, records } = JSON.parse(repo.tool("manifest").stdout) as {
      epoch: string;
      records: { name: string; base: string; result: string }[];
    };
    expect(epoch).toBe(repo.git("rev-parse", base + "^"));
    expect(records).toMatchObject([{ name: "rework", base, result }]);
  });

  test("a record added already closed", () => {
    const base = repo.git("rev-parse", "HEAD");
    repo.git("mv", "scripts/label.ts", "scripts/caption.ts");
    const deltas = repo.deltas(base);
    expect(deltas).toContain("Renamed:\n  scripts/label.ts -> scripts/caption.ts");
    repo.record("rename", { status: "closed", surfaces: ["modules"] }, deltas);
    repo.expectClean();
    repo.commit();
    repo.expectClean();
  });

  test("an unrecorded removal fails before and after it is committed", () => {
    repo.barrel(["Button"], ["Button", "Options"]);
    repo.expectProblem("The working tree removes the value Label");
    const sha = repo.commit();
    repo.expectProblem(sha.slice(0, 8) + " removes the value Label");

    // a record that opens afterwards does not cover it
    repo.record("late");
    repo.commit();
    repo.expectProblem(sha.slice(0, 8) + " removes the value Label");
  });

  test("a class that becomes a plain value loses its type", () => {
    repo.barrel(["Button", "Label"], ["Options"]);
    repo.commit();
    repo.expectProblem("removes the type Button");
  });

  test("a version 1 fixture is not read as if it had lost or gained types", () => {
    repo.barrel(["Button", "Label"], ["Options"], 1);
    repo.commit();
    repo.barrel(["Button", "Label"], ["Button", "Options"]);
    repo.commit();
    repo.expectClean();
  });

  test("a name added and then removed inside one gap", () => {
    repo.barrel(["Button", "Label", "Brief"], ["Button", "Options"]);
    repo.additions("- `Brief` — a name that does not last.");
    repo.commit();
    repo.barrel(["Button", "Label"], ["Button", "Options"]);
    repo.additions();
    repo.commit();
    repo.expectProblem("removes the value Brief");
  });

  test("an unrecorded file deletion in path.ux", () => {
    repo.remove("scripts/label.ts");
    const sha = repo.commit();
    repo.expectProblem(sha.slice(0, 8) + " deletes or renames scripts/label.ts");

    repo.write("scripts/label.ts", "export const Label = 1;\n");
    repo.expectClean();
  });

  test("an unrecorded file deletion in the submodule", () => {
    const ignore = ["submodule." + SUBMODULE + ".ignore", "all"];
    repo.git("config", ...ignore);
    repo.git("config", "-f", ".gitmodules", ...ignore);
    repo.inSubmodule((sub) => sub.remove("util/old.ts"));
    repo.expectProblem("The working tree deletes or renames scripts/path-controller/util/old.ts");
    // a plain git add leaves out an ignored submodule
    repo.git("add", "-f", SUBMODULE);
    const sha = repo.commit();
    repo.expectProblem(sha.slice(0, 8) + " deletes or renames scripts/path-controller/util/old.ts");
  });

  test("a deletion that arrives in a merge is seen on the merge commit", () => {
    repo.git("checkout", "-q", "-b", "side");
    repo.remove("scripts/label.ts");
    repo.commit();
    repo.git("checkout", "-q", "master");
    repo.commit("on master");
    repo.git("merge", "-q", "--no-ff", "-m", "merge", "side");
    const sha = repo.git("rev-parse", "--short=8", "HEAD");
    repo.git("config", "log.diffMerges", "off");
    repo.expectProblem(sha + " deletes or renames scripts/label.ts");
  });

  test("a submodule deletion belongs in a record's module delta", () => {
    const base = repo.git("rev-parse", "HEAD");
    repo.inSubmodule((sub) => sub.remove("util/old.ts"));
    const deltas = repo.deltas(base);
    expect(deltas).toContain("Deleted:\n  scripts/path-controller/util/old.ts");
    repo.record("drop-old", { status: "closed", surfaces: ["behaviour"] }, deltas);
    repo.expectProblem('"surfaces" need "modules"');
    repo.record("drop-old", { status: "closed", surfaces: ["modules"] }, deltas);
    repo.commit();
    repo.expectClean();
  });

  test("an addition needs an entry, and an entry needs its name", () => {
    repo.barrel(["Button", "Label", "Menu", "Op"], ["Button", "Options", "Slot"]);
    repo.additions("- `Menu`, `Op` — a menu, and the `Slot` it fills.");
    repo.commit();
    const out = repo.expectProblem("needs an entry for Slot");
    expect(out).not.toContain("entry for Menu");

    repo.additions("- `Menu`, `Op`,\n  `Slot` — a menu.");
    repo.expectClean();

    repo.additions("- `Menu`, `Op`, `Slot` — a menu.", "- `Gone` — not there.");
    repo.expectProblem("lists Gone, which the barrel does not export");

    repo.additions("- `Menu`, `Op`, `Slot`");
    repo.expectProblem("entry that cannot be read");
  });

  test("a name that comes back in a later record needs no entry", () => {
    repo.barrel(["Button", "Label", "Menu"], ["Button", "Options"]);
    repo.additions("- `Menu` — a menu.");
    const base = repo.commit();
    repo.barrel(["Button", "Label"], ["Button", "Options"]);
    repo.additions();
    repo.record("drop", { status: "closed" }, repo.deltas(base));
    repo.commit();
    repo.expectClean();

    repo.record("again");
    repo.barrel(["Button", "Label", "Menu"], ["Button", "Options"]);
    repo.commit();
    repo.expectClean();
  });

  test("a submodule file that comes back is not lost", () => {
    const old = repo.git("rev-parse", "HEAD:" + SUBMODULE);
    repo.inSubmodule((sub) => sub.remove("util/old.ts"));
    repo.commit();
    new Repo(path.join(repo.root, SUBMODULE)).git("checkout", "-q", old);
    repo.commit();
    repo.expectClean();
  });

  test("a name that gains a meaning needs no entry", () => {
    repo.barrel(["Button", "Label", "Options"], ["Button", "Options"]);
    repo.commit();
    repo.expectClean();
  });

  test("two open records, and ranges that overlap", () => {
    repo.record("one");
    repo.commit();
    repo.record("two");
    repo.commit();
    repo.expectProblem("More than one record is open: one, two");

    repo.record("two", { status: "closed" });
    repo.expectProblem("one.md and documentation/migrations/two.md overlap");
  });

  test("front matter that is wrong", () => {
    repo.write(RECORDS + "/bare.md", "# No json\n");
    repo.expectProblem("bare.md does not start with a json block");
    repo.remove(RECORDS + "/bare.md");

    repo.record("bad", {
      name    : "other",
      plan    : "documentation/plans/none.md",
      surfaces: ["looks"],
      searches: ["("],
      base    : "abc",
    });
    repo.expectProblem(
      "not its file name",
      "a plan that is not a file",
      "unknown surface: looks",
      "not a regular expression",
      "derived from its history"
    );
  });

  test("a repair record covers a removal only once it is on origin/master", () => {
    const base = repo.git("rev-parse", "HEAD");
    repo.barrel(["Button"], ["Button", "Options"]);
    const result = repo.commit();
    repo.commit("unrelated");
    const front = { status: "closed", repair: true, base, result };
    repo.record("repair", front, repo.deltas(base, result));
    repo.commit();
    repo.expectProblem("is not on origin/master");

    repo.git("update-ref", "refs/remotes/origin/master", "HEAD");
    repo.expectClean();
  });

  test("the pre-epoch record can land while another record is open", () => {
    const epoch = repo.git("rev-parse", "HEAD^");
    repo.record("work");
    repo.commit();
    // the template has one commit before the epoch, which leaves no room for a range
    repo.record("pre-epoch", { status: "closed", base: epoch, result: "epoch" });
    const out = repo.expectProblem('"base" that does not come before its "result"');
    expect(out).not.toContain("overlap");
    expect(out).not.toContain("More than one");
  });

  test("a shallow clone and an uninitialised submodule say how to fix them", () => {
    const clone = (name: string, ...flags: string[]) => {
      const root = path.join(tmp, name + count);
      repo.git("clone", "-q", ...flags, pathToFileURL(repo.root).href, root);
      return new Repo(root);
    };
    expect(clone("shallow", "--depth", "1").tool("check")).toMatchObject({
      code: 1,
      out : expect.stringContaining("git fetch --unshallow"),
    });
    expect(clone("bare-sub").tool("check")).toMatchObject({
      code: 1,
      out : expect.stringContaining("git submodule update --init scripts/path-controller"),
    });
  });

  test("a gitlink the submodule does not have names the commit to fetch", () => {
    const sha = "1234567890123456789012345678901234567890";
    const good = repo.git("rev-parse", "HEAD:" + SUBMODULE);
    const pin = (link: string) => {
      repo.git("update-index", "--cacheinfo", "160000," + link + "," + SUBMODULE);
      repo.git("commit", "-q", "-m", "pin");
    };
    pin(sha);
    pin(good);
    repo.expectProblem("git -C scripts/path-controller fetch origin " + sha);
  });
});
