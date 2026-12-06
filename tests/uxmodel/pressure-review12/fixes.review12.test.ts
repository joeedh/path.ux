// Review 12 fixes: behaviour kept on purpose and pinned, so that a later rule or a sharper
// treatment of popups flips these tests
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import { eq, never, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 12: a button present only where its command is refused", () => {
  it("PINNED: is today a route, until a rule of its own judges refused controls", () => {
    const mode = state("r12p.mode", enumOf("R12PMode", "edit", "view"));
    const Save = tool({
      id      : "r12p.save",
      name    : "Save",
      requires: eq(mode, "edit"),
      reads   : [mode],
      run     : () => {},
    });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Save, { present: eq(mode, "view") });
      })
    );
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Save.id] },
      anyOf   : ["button"],
    };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    expect(pick(out, ["rt"])).toEqual(["rt proved: reachable by button where r12p.mode = view"]);
  });
});

describe("review 12: machine starts through a menu row in a popup with a conditional opener", () => {
  const a = state("r12q.a", bool);
  const build = (opener: Pred, requires?: Pred) => {
    const m = new Model();
    m.addTerm(a);
    m.addScope(scope("ed", "ed"));
    m.addScope(scope("p", "p", "popup", "ed"));
    m.addNode({ scope: "ed", key: "open:p", roles: ["opener"], opens: "p", present: opener });
    m.addCommand({
      id    : "arm",
      name  : "Arm",
      opaque: false,
      reads : [],
      writes: [],
      ...(requires === undefined ? {} : { requires }),
    });
    m.addNode({ scope: "p", key: "cmd:arm", roles: ["menu-row"], command: "arm" });
    m.addRoute({ command: "arm", via: "menu", scope: "p", node: "p/cmd:arm" });
    m.addNode({ scope: "p", key: "surface:s", roles: ["pointer-surface"] });
    m.addMachine(
      machine("k", "idle", [
        row("idle", "command:arm", "armed"),
        row("armed", "key:Escape", "idle", { restores: true }),
        row("idle", "press", "idle"),
      ])
    );
    m.setSurface({ node: "p/surface:s", scope: "p", machines: ["k"], rawHandlers: 0 });
    return m;
  };
  const start = (m: Model) =>
    pick(check(m, rulesFor(m, "t", [{ kind: "machines-sound", id: "ms", why: "" }])), ["ms"]).find(
      (line) => line.includes("command:arm")
    );

  it("PINNED: doubts the start even where the row, the opener and requires hold together", () => {
    expect(start(build(eq(a, true), eq(a, true)))).toMatch(
      /^ms unverified: .*whether the popup p outlives its opener is not stated/
    );
  });

  it("PINNED: doubts the start, and does not refute it, where no opener can ever show the popup", () => {
    expect(start(build(never))).toMatch(
      /^ms unverified: .*whether the popup p outlives its opener is not stated/
    );
  });
});
