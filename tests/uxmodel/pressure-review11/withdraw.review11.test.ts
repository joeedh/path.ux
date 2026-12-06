// Review 11, C: what a broken claim withdraws, the author's questions (a) and (b). Both are
// over-withdrawals on dishonest input, kept as they are and pinned: a later change that gives each
// result a read set of its own flips these tests, and they should then be turned round
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { always, eq, state } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message} [${(f.given ?? []).join(",")}]`);

describe("review 11 (a): an assumption no result names is added to every decided result", () => {
  it("PINNED: withdraws s2's press-covered proof too, until results have read sets of their own", () => {
    const flag = state("r11a.flag", bool);
    const other = state("r11a.other", bool);
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addTerm(flag);
    model.addTerm(other);
    // s1 exists only while flag holds; s2 always; both take every press
    model.addNode({
      scope  : "a",
      key    : "surface:s1",
      roles  : ["pointer-surface"],
      present: eq(flag, true),
    });
    model.addNode({ scope: "a", key: "surface:s2", roles: ["pointer-surface"] });
    model.addMachine(machine("m1", "idle", [row("idle", "press", "idle")]));
    model.addMachine(machine("m2", "idle", [row("idle", "press", "idle")]));
    model.setSurface({ node: "a/surface:s1", scope: "a", machines: ["m1"], rawHandlers: 0 });
    model.setSurface({ node: "a/surface:s2", scope: "a", machines: ["m2"], rawHandlers: 0 });
    // an invariant over flag alone, which neither proof needs
    model.guarantee({ kind: "invariant", id: "inv", why: "", holds: eq(flag, true) });
    const rules = rulesFor(model, "t", [
      { kind: "press-covered", id: "pc", why: "", within: always },
    ]);
    const bare = check(model, rules);
    expect(pick(bare, ["pc"])).toEqual([
      expect.stringMatching(/^pc proved a\/surface:s1/),
      expect.stringMatching(/^pc proved a\/surface:s2/),
    ]);
    const snapshot: Snapshot = {
      values: new Map<ReturnType<typeof state>, unknown>([
        [flag, false],
        [other, false],
      ]),
      commands  : new Map(),
      nodes     : new Map(),
      openScopes: ["a"],
    };
    const out = check(model, rules, { snapshot });
    expect(pick(out, ["inv"])[0]).toMatch(/^inv violated/);
    // s2 is pressed on whatever flag is, so its proof could stand; today the rule's handed
    // assumption goes to every result of the rule, and s2's is withdrawn with s1's
    expect(pick(out, ["pc"])).toEqual([
      "pc unverified a/surface:s1: every press has a declared row, but only given inv, which the evidence breaks [inv,present:a/surface:s1]",
      "pc unverified a/surface:s2: every press has a declared row, but only given inv, which the evidence breaks [inv,present:a/surface:s1]",
    ]);
  });
});

describe("review 11 (b): a wrong button command and a hotkey-only proof", () => {
  it("PINNED: evidence that the Save button runs Other withdraws `Save has a hotkey`", () => {
    const Save = tool({ id: "r11b.save", name: "Save", run: () => {} });
    const Other = tool({ id: "r11b.other", name: "Other", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [keymap("k", [["S", Save]])], (ux) => {
        ux.toolbar().tool(Save).tool(Other);
      })
    );
    // the host's button runs Other, though the model says Save
    app.controls.set(`a/cmd:${Save.id}`, { scope: "a", tool: Other });
    app.click(`a/cmd:${Save.id}`);
    const rules = rulesFor(app.model, "t", [
      { kind: "route", id: "key", why: "", commands: { ids: [Save.id] }, anyOf: ["hotkey"] },
    ]);
    expect(pick(check(app.model, rules), ["key"])[0]).toMatch(/^key proved/);
    const out = check(app.model, rules, { trace: app.trace });
    expect(pick(out, ["conformance.controls"])[0]).toMatch(/violated/);
    // the hotkey alone proves the rule, but conformance.controls is broken for the whole rule
    expect(pick(out, ["key"])).toEqual([
      "key unverified r11b.save: reachable by button, hotkey, but only given conformance.controls, which the evidence breaks []",
    ]);
  });
});

describe("review 11 claim 9: a `when` under which the control exists only while refused", () => {
  const mode = state("r11w.mode", enumOf("R11WMode", "edit", "view"));
  const Save = tool({
    id      : "r11w.save",
    name    : "Save",
    requires: eq(mode, "edit"),
    reads   : [mode],
    run     : () => {},
  });
  const make = () =>
    appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Save, { present: eq(mode, "view") });
      })
    );
  const rule = (when?: ReturnType<typeof eq>): Rule => ({
    kind    : "route",
    id      : "rt",
    why     : "",
    commands: { ids: [Save.id] },
    anyOf   : ["button"],
    ...(when === undefined ? {} : { when }),
  });
  // a route rule says only that a control reaching the command exists; whether the command may
  // run there is for `enabled` and the precondition rules, so both answers are proved
  it("with no `when` the button exists, so the rule is proved", () => {
    const app = make();
    expect(pick(check(app.model, rulesFor(app.model, "t", [rule()])), ["rt"])[0]).toMatch(
      /^rt proved r11w.save: reachable by button where r11w.mode = view \[present:a\/cmd:r11w.save\]$/
    );
  });
  it("with `when` view, where the button is always there, the rule is proved", () => {
    const app = make();
    const out = pick(check(app.model, rulesFor(app.model, "t", [rule(eq(mode, "view"))])), ["rt"]);
    expect(out[0]).toMatch(/^rt proved r11w.save: reachable by button while r11w.mode = view/);
  });
});

describe("review 11 (b'): a wrong button for one command and another command's proof in the same rule", () => {
  it("PINNED: evidence that Open's button runs Other withdraws Save's hotkey proof", () => {
    const Save = tool({ id: "r11b2.save", name: "Save", run: () => {} });
    const Open = tool({ id: "r11b2.open", name: "Open", run: () => {} });
    const Other = tool({ id: "r11b2.other", name: "Other", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>(
        "a",
        [
          keymap("k", [
            ["S", Save],
            ["O", Open],
          ]),
        ],
        (ux) => {
          ux.toolbar().tool(Open).tool(Other);
        }
      )
    );
    app.controls.set(`a/cmd:${Open.id}`, { scope: "a", tool: Other });
    app.click(`a/cmd:${Open.id}`);
    const rules = rulesFor(app.model, "t", [
      {
        kind    : "route",
        id      : "key",
        why     : "",
        commands: { ids: [Save.id, Open.id] },
        anyOf   : ["hotkey"],
      },
    ]);
    const out = check(app.model, rules, { trace: app.trace });
    // Save has no button at all and nothing about Open's button bears on it, yet the rule reads
    // the controls as a whole and loses both results
    expect(pick(out, ["key"])).toEqual([
      "key unverified r11b2.save: reachable by hotkey, but only given conformance.controls, which the evidence breaks []",
      "key unverified r11b2.open: reachable by button, hotkey, but only given conformance.controls, which the evidence breaks []",
    ]);
  });
});
