// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  Repo,
  copyTemplate,
  createTemplate,
  newDir,
  removeTemplate,
} from "./support/migrationRepo.ts";

describe("migration plan", { timeout: 60000 }, () => {
  let repo: Repo;
  let app: Repo;
  /** Commits of `repo`, by what they did. */
  const at: Record<string, string> = {};

  // read-only from here on, so the tests share one history
  beforeAll(() => {
    createTemplate();
    repo = copyTemplate();
    at.first = repo.git("rev-parse", "HEAD~2");
    at.old = repo.git("rev-parse", "HEAD^");
    at.epoch = repo.git("rev-parse", "HEAD");

    repo.barrel(["Button", "Label", "Menu"], ["Button", "Options"]);
    repo.additions("- `Menu` — a list of commands.");
    at.menu = repo.commit();

    repo.record("drop-label", { searches: ["\\bLabel\\b", 'label\\.js"$'] });
    at.opened = repo.commit();
    repo.barrel(["Button", "Menu"], ["Button", "Options"]);
    repo.remove("scripts/label.ts");
    at.removed = repo.commit();
    repo.record(
      "drop-label",
      { status: "closed", searches: ["\\bLabel\\b", 'label\\.js"$'] },
      repo.deltas(at.menu) + "\n## What changed\n\nUse Button for a label.\n"
    );
    at.closed = repo.commit();

    repo.record(
      "sliders",
      { surfaces: ["behaviour"], searches: ["\\bSlider\\b"] },
      "Sliders round.\n"
    );
    at.sliders = repo.commit();

    // an app that holds path.ux in lib/ux, tracked as plain files, which is the hardest case to exclude
    app = new Repo(newDir("app"));
    fs.cpSync(repo.root, path.join(app.root, "lib/ux"), { recursive: true });
    fs.rmSync(path.join(app.root, "lib/ux/.git"), { recursive: true });
    fs.rmSync(path.join(app.root, "lib/ux/scripts/path-controller/.git"));
    app.write("src/a.ts", 'import { Label } from "ux";\r\nimport "label.js"\r\nnew Label();\r\n');
    app.write("src/b.ts", 'import "label.js"; // not at the end of its line\n');
    app.write("vendor/c.ts", "Label;\n");
    app.write("logo.bin", "\0Label\n");
    app.write(".gitignore", "dist/\n");
    app.write("dist/d.ts", "Label;\n");
    app.git("init", "-q");
    app.commit();
  }, 60000);
  afterAll(removeTemplate);

  function plan(...args: string[]) {
    const res = repo.tool("plan", ...args);
    expect(res.out).toBe(res.stdout);
    expect(res.code).toBe(0);
    return res.stdout;
  }

  test("a whole range, with no app to search", () => {
    const out = plan(at.epoch, "HEAD");
    expect(out).toContain(
      "**drop-label** (" + at.menu.slice(0, 8) + ".." + at.closed.slice(0, 8) + ")\n"
    );
    expect(out).toContain("**sliders** (" + at.closed.slice(0, 8) + "..still open)");
    expect(out).toContain("Values added:\n  Menu\n\nValues removed:\n  Label");
    expect(out).toContain("Deleted:\n  scripts/label.ts");
    expect(out).toContain("- `Menu` — a list of commands.");
    // the bodies come in order, without their json
    expect(out.indexOf("Use Button for a label.")).toBeGreaterThan(0);
    expect(out.indexOf("Sliders round.")).toBeGreaterThan(out.indexOf("Use Button for a label."));
    expect(out).not.toContain('"searches"');
    expect(out).not.toContain("No record covers");
  });

  test("an app is searched, and a record that does not apply is left out", () => {
    const out = plan(at.epoch, "HEAD", app.root, "--exclude", "lib");
    expect(out).toContain("applies\n  - src/a.ts: 3\n  - vendor/c.ts: 1\n- **sliders**");
    expect(out).toContain("does not apply, because nothing matches its searches");
    expect(out).toContain("Use Button for a label.");
    expect(out).not.toContain("Sliders round.");

    expect(plan(at.epoch, "HEAD", app.root, "--exclude", "vendor")).not.toContain("vendor/c.ts");
  });

  test("path.ux inside the app is not searched", () => {
    // the copy in lib/ux is made a repository again, and the tool runs from there
    const inner = new Repo(path.join(app.root, "lib/ux"));
    fs.cpSync(path.join(repo.root, ".git"), path.join(inner.root, ".git"), { recursive: true });
    fs.cpSync(
      path.join(repo.root, "scripts/path-controller/.git"),
      path.join(inner.root, "scripts/path-controller/.git")
    );
    expect(plan(at.epoch, "HEAD", app.root)).toContain("lib/ux/");
    const out = inner.tool("plan", at.epoch, "HEAD", app.root).stdout;
    expect(out).toContain("src/a.ts: 3");
    expect(out).not.toContain("lib/ux/");
  });

  test("a pin inside a record's range is not told what it already has", () => {
    const out = plan(at.removed, at.closed);
    expect(out).toContain("The old pin is inside this range");
    expect(out).toContain("## Barrel delta\n\n```text\nNo change.");
    expect(out).toContain("None described.");
    expect(out).not.toContain("**sliders**");
  });

  test("a record that was open at <to> is read as it was then", () => {
    const out = plan(at.epoch, at.opened);
    expect(out).toContain("**drop-label** (" + at.menu.slice(0, 8) + "..still open)");
    expect(out).not.toContain("Use Button for a label.");
  });

  test("the part of a range that no record covers is named", () => {
    const gap = at.first.slice(0, 8) + ".." + at.old.slice(0, 8);
    expect(plan(at.first, "HEAD")).toContain("No record covers " + gap);
    expect(plan(at.old, "HEAD")).not.toContain("No record covers");
    // a target from before the records has none to read
    expect(plan(at.first, at.old)).toContain("## Records\n\nNone.");

    const covered = copyTemplate();
    covered.record("pre-epoch", { status: "closed", base: at.first, result: "epoch" });
    covered.commit();
    const out = covered.tool("plan", at.first, "HEAD").stdout;
    expect(out).toContain("**pre-epoch** (" + gap + "): it has no searches");
    expect(out).not.toContain("No record covers");
  });

  test("a pin older than the fixture is refused", () => {
    const older = repo.git("commit-tree", "-m", "older", at.old + "^{tree}");
    const res = repo.tool("plan", older, "HEAD");
    expect(res.code).toBe(1);
    expect(res.out).toContain("nothing to compare it with");
  });

  test("a pin off the first-parent line starts from the commit it forked at", () => {
    const side = repo.git("commit-tree", "-m", "side", "-p", at.menu, at.menu + "^{tree}");
    const out = plan(side, "HEAD");
    expect(out).toContain("read from " + at.menu.slice(0, 8));
    expect(out).toContain("**drop-label**");
    expect(out).not.toContain("- `Menu`");
  });

  test("nothing to do, and arguments that are wrong", () => {
    expect(plan("HEAD", "HEAD")).toContain("There is nothing to do");
    expect(plan("HEAD", at.menu)).toContain("There is nothing to do");
    expect(repo.tool("plan", "nowhere", "HEAD").out).toContain("no commit named nowhere");
    expect(repo.tool("plan", "HEAD").out).toContain("usage:");
    expect(repo.tool("plan", at.epoch, "HEAD", "--exclude", "x").out).toContain("usage:");
    expect(repo.tool("plan", at.epoch, "HEAD", app.root + "-gone").out).toContain("does not exist");
  });
});
