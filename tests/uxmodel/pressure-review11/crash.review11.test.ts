// Review 11, F: hangs and crashes on plausible but odd input
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { Model, scope } from "../../../scripts/uxmodel/model";
import { atLeast, eq, state } from "../../../scripts/uxmodel/predicate";
import { reachableWhen } from "../../../scripts/uxmodel/presence";
import { bool, setOf, str } from "../../../scripts/uxmodel/types";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

// a chain of submenus, each opened from two places in the one before
function nested(depth: number, openers: number) {
  const flag = state("r11c.flag", bool);
  const model = new Model();
  model.addTerm(flag);
  model.addScope(scope("p0", "p0"));
  model.addCommand({ id: "go", name: "Go", opaque: false, reads: [] });
  for (let d = 1; d <= depth; d++) {
    model.addScope(scope(`p${d}`, `p${d}`, "popup", `p${d - 1}`));
    for (let k = 0; k < openers; k++) {
      model.addNode({
        scope  : `p${d - 1}`,
        key    : `open:p${d}#${k}`,
        roles  : ["menu-opener"],
        opens  : `p${d}`,
        present: eq(flag, k % 2 === 0),
      });
    }
  }
  model.addNode({ scope: `p${depth}`, key: "cmd:go", roles: ["menu-row"], command: "go" });
  model.addRoute({ command: "go", via: "menu", scope: `p${depth}`, node: `p${depth}/cmd:go` });
  return model;
}

describe("review 11 F: openWhen over a deep chain of submenus", () => {
  it("depth 12 with two openers each answers quickly", () => {
    const model = nested(12, 2);
    const started = Date.now();
    reachableWhen(model, `p12/cmd:go`, "p12");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("depth 8 with three openers each, through a full check", () => {
    const model = nested(8, 3);
    const started = Date.now();
    const out = check(
      model,
      rulesFor(model, "t", [
        { kind: "route", id: "rt", why: "", commands: { ids: ["go"] }, anyOf: ["menu"] },
        { kind: "press-covered", id: "pc", why: "", within: eq(state("r11c.flag", bool), true) },
      ])
    );
    void out;
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("review 11 F: a popup opened only from inside itself, through another popup", () => {
  it("terminates and does not prove the route", () => {
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addScope(scope("p1", "p1", "popup", "p2"));
    model.addScope(scope("p2", "p2", "popup", "p1"));
    model.addCommand({ id: "go", name: "Go", opaque: false, reads: [] });
    model.addNode({ scope: "p2", key: "open:p1", roles: ["menu-opener"], opens: "p1" });
    model.addNode({ scope: "p1", key: "open:p2", roles: ["menu-opener"], opens: "p2" });
    model.addNode({ scope: "p1", key: "cmd:go", roles: ["menu-row"], command: "go" });
    model.addRoute({ command: "go", via: "menu", scope: "p1", node: "p1/cmd:go" });
    const out = check(
      model,
      rulesFor(model, "t", [
        { kind: "route", id: "rt", why: "", commands: { ids: ["go"] }, anyOf: ["menu"] },
      ])
    );
    expect(pick(out, ["rt"])[0]).not.toMatch(/proved/);
  });
});

describe("review 11 F: max-controls when the solver cannot count", () => {
  it("a presence with a threshold that is not whole", () => {
    const set = state("r11c.set", setOf(str));
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addTerm(set);
    for (let i = 0; i < 4; i++) {
      model.addNode({
        scope  : "a",
        key    : `k${i}`,
        roles  : ["tool-button"],
        present: atLeast(set, 1.5),
      });
    }
    const out = check(
      model,
      rulesFor(model, "t", [
        { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 2 },
      ])
    );
    expect(pick(out, ["mc"])[0]).toMatch(/unverified/);
  });

  it("twenty independent flags, past the state bound", () => {
    const model = new Model();
    model.addScope(scope("a", "a"));
    for (let i = 0; i < 22; i++) {
      const b = state(`r11c.b${i}`, bool);
      model.addTerm(b);
      model.addNode({ scope: "a", key: `k${i}`, roles: ["tool-button"], present: eq(b, true) });
    }
    const started = Date.now();
    const out = check(
      model,
      rulesFor(model, "t", [
        { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 20 },
      ])
    );
    console.log(pick(out, ["mc"]), Date.now() - started);
    expect(pick(out, ["mc"])[0]).toMatch(/violated/);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("review 11 B: a row behind two openers that never exist together", () => {
  it("is undecided, since nothing says p2 closes when its opener goes", () => {
    const flag = state("r11c2.flag", bool);
    const model = new Model();
    model.addTerm(flag);
    model.addScope(scope("a", "a"));
    model.addScope(scope("p1", "p1", "popup", "a"));
    model.addScope(scope("p2", "p2", "popup", "p1"));
    model.addCommand({ id: "go", name: "Go", opaque: false, reads: [] });
    model.addNode({
      scope  : "a",
      key    : "open:p1",
      roles  : ["o"],
      opens  : "p1",
      present: eq(flag, true),
    });
    model.addNode({
      scope  : "p1",
      key    : "open:p2",
      roles  : ["o"],
      opens  : "p2",
      present: eq(flag, false),
    });
    model.addNode({ scope: "p2", key: "cmd:go", roles: ["menu-row"], command: "go" });
    model.addRoute({ command: "go", via: "menu", scope: "p2", node: "p2/cmd:go" });
    const out = check(
      model,
      rulesFor(model, "t", [
        { kind: "route", id: "rt", why: "", commands: { ids: ["go"] }, anyOf: ["menu"] },
      ])
    );
    console.log(
      out.filter((f) => f.rule === "rt").map((f) => `${f.status}: ${f.message} [${f.given}]`)
    );
    expect(pick(out, ["rt"])[0]).toMatch(/unverified: .*whether a popup outlives its opener/);
  });
});
