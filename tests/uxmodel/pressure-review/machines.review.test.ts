// Review probes for keymap liveness, gesture routes and machines. Each asserts what the checker
// does today: `// FAULT:` marks an output that is wrong, `// OK:` one that is right
import { describe, expect, it } from "vitest";
import { check, type Finding } from "../../../scripts/uxmodel/check";
import { Pointer } from "../../../scripts/uxmodel/library";
import { machine, row, type MachineDef, type Profile } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule, type Via } from "../../../scripts/uxmodel/model";
import {
  and,
  eq,
  isEmpty,
  nonEmpty,
  oneOf,
  state,
  type Pred,
} from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "review",
  commands: { ids: [command] },
  anyOf,
});
const rule = (kind: "no-dead-bindings" | "machines-sound" | "quiet-press"): Rule => ({
  kind,
  id : kind,
  why: "review",
});
const statuses = (findings: readonly Finding[], id: string) =>
  findings.filter((f) => f.rule === id).map((f) => `${f.status} ${f.subject}`);

function keyModel(maps: { id: string; when?: Pred; command: string }[]): Model {
  const model = new Model();
  model.addScope(scope("ed", "Ed"));
  for (const map of maps) {
    model.addCommand({ id: map.command, name: map.command, opaque: false, reads: [] });
    model.addKeymap({
      id      : map.id,
      when    : map.when,
      bindings: [{ chord: "X", command: map.command }],
    });
    model.addRoute({
      command: map.command,
      via    : "hotkey",
      scope  : "ed",
      chord  : "X",
      keymap : map.id,
    });
  }
  model.setChain({ scope: "ed", keymaps: maps.map((map) => map.id) });
  return model;
}

function surfaceModel(machines: MachineDef[], commands: { id: string; requires?: Pred }[]) {
  const model = new Model();
  model.addScope(scope("ed", "Ed"));
  for (const command of commands) {
    model.addCommand({ ...command, name: command.id, opaque: false, reads: [] });
  }
  for (const def of machines) {
    model.addMachine(def);
  }
  model.setSurface({
    node       : "ed/surface:view",
    scope      : "ed",
    machines   : machines.map((m) => m.id),
    rawHandlers: 0,
  });
  return model;
}

describe("review: keymap liveness", () => {
  const Mode = enumOf("RkMode", "a", "b", "c");
  const mode = state("rk.mode", Mode);
  const p = state("rk.p", bool);
  const q = state("rk.q", bool);

  it("K1 three keymaps, the third covered by the first two together", () => {
    const model = keyModel([
      { id: "k1", when: eq(mode, "a"), command: "c1" },
      { id: "k2", when: eq(mode, "b"), command: "c2" },
      { id: "k3", when: oneOf(mode, "a", "b"), command: "c3" },
    ]);
    const findings = check(model, {
      name : "review",
      rules: [rule("no-dead-bindings"), route("c3", ["hotkey"])],
    });
    // OK: k3 applies only where k1 or k2 already takes X
    expect(statuses(findings, "no-dead-bindings")).toEqual(["violated ed: X"]);
    expect(statuses(findings, "route.c3")).toEqual(["violated c3"]);
  });

  it("K2 a condition that holds only together with an earlier keymap's", () => {
    const model = keyModel([
      { id: "k1", when: eq(p, true), command: "c1" },
      { id: "k2", when: eq(q, true), command: "c2" },
      { id: "k3", when: and(eq(p, true), eq(q, true)), command: "c3" },
    ]);
    const findings = check(model, {
      name : "review",
      rules: [rule("no-dead-bindings"), route("c2", ["hotkey"])],
    });
    // OK: k3 needs p, which k1 takes; k2 lives where q and not p
    expect(statuses(findings, "no-dead-bindings")).toEqual(["violated ed: X"]);
    expect(statuses(findings, "route.c2")).toEqual(["proved c2"]);
  });

  it("K3 a profile assumption that makes a keymap condition unsatisfiable is not used", () => {
    // a platform with keys and one mouse button
    const OneButton: Profile = {
      name  : "one-button",
      lacks : [],
      assume: [eq(Pointer.button, "left")],
    };
    const model = keyModel([{ id: "right", when: eq(Pointer.button, "right"), command: "c1" }]);
    const findings = check(model, {
      name   : "review",
      rules  : [rule("no-dead-bindings"), route("c1", ["hotkey"])],
      profile: OneButton,
    });
    // FAULT: under this profile the button is always left, so the keymap never applies;
    // judgeBindings is given frame.assume and not the profile's assumptions. Only matters if
    // a keymap condition may read an event fact
    expect(statuses(findings, "no-dead-bindings")).toEqual(["proved ed"]);
    expect(findings.find((f) => f.rule === "route.c1")).toMatchObject({
      status: "proved",
      given : ["profile:one-button"],
    });
  });
});

describe("review: gesture routes and machines", () => {
  const Shape = kind("RgShape");
  const sel = state("rg.sel", setOf(ref(Shape)));

  it("G1 an earlier machine that takes the press only under a condition", () => {
    const first = machine("first", "idle", [row("idle", "press", "idle", { when: isEmpty(sel) })]);
    const second = machine("second", "idle", [row("idle", "press", "idle", { command: "del" })]);
    const model = surfaceModel([first, second], [{ id: "del", requires: nonEmpty(sel) }]);
    model.addRoute({
      command: "del",
      via    : "gesture",
      scope  : "ed",
      node   : "ed/surface:view",
      machine: "second",
    });
    const findings = check(model, {
      name : "review",
      rules: [route("del", ["gesture"]), rule("machines-sound")],
    });
    // OK: the press reaches second whenever the selection is not empty
    expect(statuses(findings, "route.del")).toEqual(["proved del"]);
    // FAULT: first takes every press while the selection is empty, so second's row never fires
    // while del refuses; checkMachines ignores earlier machines on the surface
    expect(statuses(findings, "machines-sound")).toEqual([
      "proved first",
      "violated second: idle --press--> idle",
    ]);
  });

  it("G2 a gesture route that names its machine and no node skips the earlier machine", () => {
    const first = machine("first", "idle", [row("idle", "press", "idle")]);
    const second = machine("second", "idle", [row("idle", "press", "idle", { command: "act" })]);
    const withNode = surfaceModel([first, second], [{ id: "act" }]);
    withNode.addRoute({
      command: "act",
      via    : "gesture",
      scope  : "ed",
      node   : "ed/surface:view",
      machine: "second",
    });
    // OK: with the surface named, the route is refuted, as in L2
    expect(
      statuses(check(withNode, { name: "r", rules: [route("act", ["gesture"])] }), "route.act")
    ).toEqual(["violated act"]);
    // RouteDef documents `node` for a button or a menu row and `machine` for a gesture
    const noNode = surfaceModel([first, second], [{ id: "act" }]);
    noNode.addRoute({ command: "act", via: "gesture", scope: "ed", machine: "second" });
    // FAULT: proved, though first takes every press on the only surface second is on
    expect(
      statuses(check(noNode, { name: "r", rules: [route("act", ["gesture"])] }), "route.act")
    ).toEqual(["proved act"]);
  });

  it("G3 earlier rows with a guard, in a state away from the start", () => {
    const x = state("rg.x", bool);
    const def = machine("m", "idle", [
      row("idle", "press", "drag"),
      row("drag", "release", "idle", { when: eq(x, true) }),
      row("drag", "release", "idle", { command: "act" }),
      row("drag", "key:Escape", "idle", { restores: true }),
    ]);
    const model = surfaceModel([def], [{ id: "act", requires: eq(x, false) }]);
    model.addRoute({
      command: "act",
      via    : "gesture",
      scope  : "ed",
      node   : "ed/surface:view",
      machine: "m",
    });
    const findings = check(model, {
      name : "review",
      rules: [route("act", ["gesture"]), rule("machines-sound")],
    });
    // OK: the third row fires only when x is false, which is when act runs
    expect(statuses(findings, "route.act")).toEqual(["proved act"]);
    expect(statuses(findings, "machines-sound")).toEqual(["proved m"]);
  });

  it("G4 quiet-press reports a press row that an earlier machine always takes (unfixed item)", () => {
    const first = machine("first", "idle", [
      row("idle", "press", "drag"),
      row("drag", "release", "idle"),
      row("drag", "key:Escape", "idle", { restores: true }),
    ]);
    const second = machine("second", "idle", [row("idle", "press", "idle", { command: "act" })]);
    const model = surfaceModel([first, second], [{ id: "act" }]);
    const findings = check(model, { name: "review", rules: [rule("quiet-press")] });
    // FAULT: second never gets a press, so nothing runs on one; firingRows reads one machine
    expect(statuses(findings, "quiet-press")).toEqual([
      "violated second: idle --press--> idle: run act",
    ]);
  });
});

describe("review: a machine's `when` is read only in its start state", () => {
  const Shape = kind("RwShape");
  const sel = state("rw.sel", setOf(ref(Shape)));
  const mode = state("rw.mode", enumOf("RwMode", "a", "b"));

  it("W1 machines-sound proves a row cannot fire while its command refuses, and it does", () => {
    const doc = { sel: new Set(["s1"]), deleted: 0 };
    const Del = tool({
      id      : "del",
      name    : "Delete",
      requires: nonEmpty(sel),
      run     : () => void doc.deleted++,
    });
    const def = machine(
      "box",
      "idle",
      [
        row("idle", "press", "drag", { does: "clear" }),
        row("drag", "release", "idle", { command: Del.id }),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      nonEmpty(sel)
    );
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(sel, () => doc.sel);
        ux.toolbar().tool(Del);
        surface = ux.surface("view", {
          facts   : () => new Map(),
          machines: [[def, { clear: () => void doc.sel.clear() }]],
        });
      })
    );
    const findings = run(app, [rule("machines-sound")]);
    // FIXED: clear declares no writes, so nonEmpty(sel) is not assumed in the state the release
    // comes in, and the proof that needed it is withdrawn
    expect(statuses(findings, "machines-sound")).toEqual([
      "unverified box: drag --release--> idle",
    ]);
    // a handler that declares it writes nothing `when` reads keeps the proof
    const declared = { ...def, writes: { clear: [mode] } };
    const model = surfaceModel([declared], [{ id: Del.id, requires: nonEmpty(sel) }]);
    expect(
      statuses(check(model, { name: "r", rules: [rule("machines-sound")] }), "machines-sound")
    ).toEqual(["proved box"]);
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    // the release fired the row, and del refused
    expect(app.trace[1]).toMatchObject({ takenBy: "machine box", command: "del", ran: false });
  });

  it("W2 a row whose guard contradicts `when` is called unfireable, and the route refuted", () => {
    const doc = { mode: "a", runs: 0 };
    const Act = tool({ id: "act", name: "Act", run: () => void doc.runs++ });
    const def = machine(
      "switch",
      "idle",
      [
        row("idle", "press", "drag", { does: "toB" }),
        row("drag", "release", "idle", { when: eq(mode, "b"), command: Act.id }),
        row("drag", "release", "idle"),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      eq(mode, "a")
    );
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.toolbar().tool(Act);
        surface = ux.surface("view", {
          facts   : () => new Map(),
          machines: [[def, { toB: () => void (doc.mode = "b") }]],
        });
      })
    );
    const findings = run(app, [rule("machines-sound"), route("act", ["gesture"])]);
    // FIXED: toB declares no writes, so `when` is not assumed in drag and neither claim is made
    expect(statuses(findings, "route.act")).toEqual(["unverified act"]);
    expect(statuses(findings, "machines-sound")).toEqual([
      "unverified switch: drag --release--> idle [rw.mode = b]: run act",
      "unverified switch: act",
    ]);
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    expect(app.trace[1]).toMatchObject({ takenBy: "machine switch", command: "act", ran: true });
    expect(doc.runs).toBe(1);
  });
});
