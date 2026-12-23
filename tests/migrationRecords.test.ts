// @vitest-environment node
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

import {
  RECORDS,
  Repo,
  SUBMODULE,
  copyTemplate,
  createTemplate,
  newDir,
  removeTemplate,
} from "./support/migrationRepo.ts";

beforeAll(createTemplate, 60000);
afterAll(removeTemplate);

describe("migration check", { timeout: 60000 }, () => {
  let repo: Repo;

  beforeEach(() => {
    repo = copyTemplate();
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
    const base = repo.git("rev-parse", "HEAD~2");
    repo.record("work");
    repo.commit();
    repo.record("pre-epoch", { status: "closed", base, result: "epoch" });
    repo.expectClean();

    repo.record("pre-epoch", {
      status: "closed",
      base: repo.git("rev-parse", "HEAD~1"),
      result: base,
    });
    repo.expectProblem('"base" that does not come before its "result"');
  });

  test("a shallow clone and an uninitialised submodule say how to fix them", () => {
    const clone = (name: string, ...flags: string[]) => {
      const root = newDir(name);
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
