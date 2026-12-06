// Review 8, last item: a model built through its methods keeps the first declaration under an
// id. A second, different one is a model problem, and the same one again is silent
import { describe, expect, it } from "vitest";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type ProtocolDef, type Rule } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const KEPT = ", and the first is kept";
const flag = state("r8o.flag", bool);
const K = kind("R8OK");
const members = state("r8o.members", setOf(ref(K)));
const P: ProtocolDef = { name: "R8OP", slots: {}, actions: {} };
const invariant = (holds: boolean): Rule => ({
  kind : "invariant",
  id   : "r8o.inv",
  why  : "x",
  holds: eq(flag, holds),
});

/** One method: a first declaration, an equal copy, a different one, and where the model keeps it. */
interface Case {
  readonly add: (model: Model, value: unknown) => void;
  readonly first: unknown;
  readonly copy: unknown;
  readonly other: unknown;
  readonly kept: (model: Model) => unknown;
  readonly problem: string;
}

const cases: Record<string, Case> = {
  addScope: {
    add    : (m, v) => m.addScope(v as ReturnType<typeof scope>),
    first  : scope("s", "S"),
    copy   : scope("s", "S"),
    other  : scope("s", "Other"),
    kept   : (m) => m.scopes.get("s"),
    problem: `two different scopes share the id s: title is "S" in the first and "Other" in the second${KEPT}`,
  },
  addCommand: {
    add    : (m, v) => m.addCommand(v as never),
    first  : { id: "c", name: "C", reads: [flag], opaque: false, requires: eq(flag, true) },
    copy   : { id: "c", name: "C", reads: [flag], opaque: false, requires: eq(flag, true) },
    other  : { id: "c", name: "C", reads: [flag], opaque: false, requires: eq(flag, false) },
    kept   : (m) => m.commands.get("c"),
    problem: `two different commands share the id c: requires is {"op":"eq","term":"r8o.flag","value":true} in the first and {"op":"eq","term":"r8o.flag","value":false} in the second${KEPT}`,
  },
  addNode: {
    add: (m, v) => {
      m.addScope(scope("s", "S"));
      m.addNode(v as never);
    },
    first  : { scope: "s", key: "cmd:c", roles: ["button"], command: "c" },
    copy   : { scope: "s", key: "cmd:c", roles: ["button"], command: "c" },
    other  : { scope: "s", key: "cmd:c", roles: ["button"], command: "d" },
    kept   : (m) => m.nodes.get("s/cmd:c"),
    problem: `the key cmd:c appears twice in the scope s: command is "c" in the first and "d" in the second${KEPT}`,
  },
  addKeymap: {
    add    : (m, v) => m.addKeymap(v as never),
    first  : { id: "k", bindings: [{ chord: "S", command: "a" }] },
    copy   : { id: "k", bindings: [{ chord: "S", command: "a" }] },
    other  : { id: "k", bindings: [{ chord: "S", command: "b" }] },
    kept   : (m) => m.keymaps.get("k"),
    problem: `two different keymaps share the id k: bindings is [{"chord":"S","command":"a"}] in the first and [{"chord":"S","command":"b"}] in the second${KEPT}`,
  },
  setChain: {
    add    : (m, v) => m.setChain(v as never),
    first  : { scope: "s", keymaps: ["k"] },
    copy   : { scope: "s", keymaps: ["k"] },
    other  : { scope: "s", keymaps: ["j"] },
    kept   : (m) => m.chains.get("s"),
    problem: `two different key chains share the scope s: keymaps is ["k"] in the first and ["j"] in the second${KEPT}`,
  },
  setSurface: {
    add    : (m, v) => m.setSurface(v as never),
    first  : { node: "s/surface:v", scope: "s", machines: ["m"], rawHandlers: 0 },
    copy   : { node: "s/surface:v", scope: "s", machines: ["m"], rawHandlers: 0 },
    other  : { node: "s/surface:v", scope: "s", machines: [], rawHandlers: 0 },
    kept   : (m) => m.surfaces.get("s/surface:v"),
    problem: `two different surfaces share the node s/surface:v: machines is ["m"] in the first and [] in the second${KEPT}`,
  },
  addMachine: {
    add    : (m, v) => m.addMachine(v as never),
    first  : machine("m", "idle", [row("idle", "press", "idle")]),
    copy   : machine("m", "idle", [row("idle", "press", "idle")]),
    other  : machine("m", "idle", [row("idle", "release", "idle")]),
    kept   : (m) => m.machines.get("m"),
    problem: `two different machines share the id m: transitions is [{"from":"idle","on":"press","to":"idle"}] in the first and [{"from":"idle","on":"release","to":"idle"}] in the second${KEPT}`,
  },
  addFamily: {
    add    : (m, v) => m.addFamily(v as never),
    first  : { scope: "s", pattern: "item:K/*", roles: ["item"], members },
    copy   : { scope: "s", pattern: "item:K/*", roles: ["item"], members },
    other  : { scope: "s", pattern: "item:K/*", roles: ["row"], members },
    kept   : (m) => m.families.filter((f) => f.pattern === "item:K/*"),
    problem: `the key pattern item:K/* appears twice in the scope s: roles is ["item"] in the first and ["row"] in the second${KEPT}`,
  },
  implement: {
    add    : (m, v) => m.implement(v as never),
    first  : { protocol: P, scope: "s", args: {}, state: {}, actions: {} },
    copy   : { protocol: P, scope: "s", args: {}, state: {}, actions: {} },
    other  : { protocol: P, scope: "s", args: {}, state: { busy: flag }, actions: {} },
    kept   : (m) => m.implementations,
    problem: `two different claims of R8OP share the id s: state is {} in the first and {"busy":"r8o.flag"} in the second${KEPT}`,
  },
  guarantee: {
    add    : (m, v) => m.guarantee(v as Rule),
    first  : invariant(true),
    copy   : invariant(true),
    other  : invariant(false),
    kept   : (m) => m.guarantees,
    problem: `two different guarantees share the id r8o.inv: holds is {"op":"eq","term":"r8o.flag","value":true} in the first and {"op":"eq","term":"r8o.flag","value":false} in the second${KEPT}`,
  },
  waive: {
    add    : (m, v) => m.waive(v as never),
    first  : { rule: "r", subject: "x", why: "because" },
    copy   : { rule: "r", subject: "x", why: "because" },
    other  : { rule: "r", subject: "x", why: "another reason" },
    kept   : (m) => m.waivers,
    problem: `two different waivers name the rule r for the subject x: why is "because" in the first and "another reason" in the second${KEPT}`,
  },
  define: {
    add    : (m, v) => m.define(flag, v as never),
    first  : eq(members, "a" as never),
    copy   : eq(members, "a" as never),
    other  : eq(members, "b" as never),
    kept   : (m) => m.definitions.map((d) => d.is),
    problem: `two different definitions share the term r8o.flag: definition is {"op":"eq","term":"r8o.members","value":"a"} in the first and {"op":"eq","term":"r8o.members","value":"b"} in the second${KEPT}`,
  },
};

const wrap = (value: unknown) => (Array.isArray(value) ? value : [value]);

describe("review 8: one declaration under one id", () => {
  it.each(Object.entries(cases))("%s keeps the first and reports a different second", (_n, c) => {
    const same = new Model();
    c.add(same, c.first);
    c.add(same, c.first);
    c.add(same, c.copy);
    expect(same.problems).toEqual([]);
    expect(wrap(c.kept(same))).toHaveLength(1);
    expect(wrap(c.kept(same))[0]).toBe(c.first);

    const different = new Model();
    c.add(different, c.first);
    c.add(different, c.other);
    expect(different.problems).toEqual([c.problem]);
    expect(wrap(c.kept(different))).toEqual([c.first]);
    expect(wrap(c.kept(different))[0]).toBe(c.first);
  });

  it("addKind and addTerm tell a copy apart by identity, as the checker does", () => {
    const model = new Model();
    const copyK = kind("R8OK");
    model.addKind(K);
    model.addKind(K);
    model.addKind(copyK);
    const copyFlag = state("r8o.flag", bool);
    model.addTerm(flag);
    model.addTerm(flag);
    model.addTerm(copyFlag);
    expect(model.problems).toEqual([
      "two different kinds share the name R8OK",
      "two different state declarations share the path r8o.flag",
    ]);
    expect(model.kinds.get("R8OK")).toBe(K);
    expect(model.terms.get("r8o.flag")).toBe(flag);
  });

  it("bind keeps the first reader, and a second binding that differs in watching is a problem", () => {
    const model = new Model();
    const first = () => true;
    model.bind(flag, first);
    model.bind(flag, () => false);
    expect(model.problems).toEqual([]);
    expect(model.bindings.get(flag)?.read).toBe(first);
    model.bind(flag, first, true);
    expect(model.problems).toEqual([
      "the state r8o.flag is bound twice, once watched and once not",
    ]);
  });

  it("is reported once when the mock host registers two tools or two keymaps under one id", () => {
    const A = tool({ id: "r8o.a", name: "A", run: () => {} });
    const B = tool({ id: "r8o.a", name: "B", run: () => {} });
    // equal as commands, and different only in code, which the host alone can tell
    const D1 = tool({ id: "r8o.d", name: "D", run: () => {} });
    const D2 = tool({ id: "r8o.d", name: "D", run: () => {} });
    const C = tool({ id: "r8o.c", name: "C", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [keymap("km", [["X", C]])], (ux) => {
        ux.toolbar().tool(A).tool(D1);
      }),
      new Probe<null>("b", [keymap("km", [["Y", C]])], (ux) => {
        ux.toolbar().tool(B).tool(D2);
      })
    );
    expect(app.model.problems).toEqual([
      `two different commands share the id r8o.a: name is "A" in the first and "B" in the second${KEPT}`,
      "two different tools share the id r8o.d",
      `two different keymaps share the id km: bindings is [{"chord":"X","command":"r8o.c"}] in the first and [{"chord":"Y","command":"r8o.c"}] in the second${KEPT}`,
    ]);
  });
});
