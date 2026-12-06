// Review 10: the fixes, each pinned where the probes leave it open
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { familyToken } from "../../../scripts/uxmodel/check_touch";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule, type Via } from "../../../scripts/uxmodel/model";
import { absenceMeans, NOT_STATED } from "../../../scripts/uxmodel/model_absence";
import { and, eq, not, state } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

const flag = state("r10x.flag", bool);
const ready = state("r10x.ready", bool);
const Item = kind("R10XItem");
const rows = state("r10x.rows", setOf(ref(Item)));
const Save = tool({ id: "r10x.save", name: "Save", run: () => {} });
const Guarded = tool({
  id      : "r10x.guarded",
  name    : "Guarded",
  requires: eq(ready, true),
  reads   : [ready],
  run     : () => {},
});
const Pick = tool({ id: "r10x.pick", name: "Pick", run: () => {} });
const Drag = tool({ id: "r10x.drag", name: "Drag", run: () => {} });

interface Case {
  readonly via: Via;
  readonly command: string;
  readonly make: () => App<null>;
  /** Every local concern about something the route goes through. */
  readonly concerns: (app: App<null>) => string[];
}

const cases: Record<string, Case> = {
  button: {
    via     : "button",
    command : Save.id,
    make    : () => appOf(null, new Probe<null>("a", [], (ux) => void ux.toolbar().tool(Save))),
    concerns: () => [
      "node",
      "node:a/cmd:r10x.save",
      "node:a/cmd:r10x.save#command",
      "route:r10x.save",
    ],
  },
  "conditional button": {
    via     : "button",
    command : Guarded.id,
    make: () =>
      appOf(
        null,
        new Probe<null>("a", [], (ux) => {
          ux.state(flag, () => true);
          ux.state(ready, () => true);
          ux.toolbar().tool(Guarded, { present: eq(flag, true) });
        })
      ),
    concerns: () => [
      "node:a/cmd:r10x.guarded#command",
      "node:a/cmd:r10x.guarded#present",
      "command:r10x.guarded#requires",
      "route:r10x.guarded",
    ],
  },
  menu: {
    via     : "menu",
    command : Save.id,
    make: () =>
      appOf(
        null,
        new Probe<null>("a", [], (ux) => {
          ux.state(flag, () => true);
          ux.menu("file", "File").tool(Save);
        })
      ),
    concerns: () => [
      "node:a.menu.file/cmd:r10x.save#command",
      "node:a/open:a.menu.file",
      "node:a/open:a.menu.file#opens",
      "node:a/open:a.menu.file#present",
      "scope:a.menu.file",
      "route:r10x.save",
    ],
  },
  "family member": {
    via     : "button",
    command : Pick.id,
    make: () => {
      const app = appOf(
        null,
        new Probe<null>("a", [], (ux) => {
          ux.state(rows, () => new Set(["r1"]));
          ux.items(Item, rows, Pick, { present: eq(flag, true) });
          ux.state(flag, () => true);
        })
      );
      app.model.addRoute({
        command: Pick.id,
        via    : "button",
        scope  : "a",
        node   : "a/item:R10XItem/r1",
      });
      return app;
    },
    concerns: (app) => {
      const token = familyToken(app.model.families[0]!);
      return ["family", `${token}#command`, `${token}#present`, "route:r10x.pick"];
    },
  },
  hotkey: {
    via     : "hotkey",
    command : Save.id,
    make    : () => appOf(null, new Probe<null>("a", [keymap("a.k", [["S", Save]])], () => {})),
    concerns: () => ["keymap:a.k", "chain:a", "route:r10x.save"],
  },
  gesture: {
    via     : "gesture",
    command : Drag.id,
    make: () => {
      const m = machine("r10x.m", "idle", [row("idle", "press", "idle", { command: Drag.id })]);
      const app = appOf(
        null,
        new Probe<null>("a", [], (ux) => {
          ux.surface("s", { facts: () => new Map(), machines: [[m, {}]] });
        })
      );
      app.registerTool(Drag);
      return app;
    },
    concerns: () => ["machine:r10x.m", "surface:a/surface:s", "route:r10x.drag"],
  },
  search: {
    via     : "search",
    command : Save.id,
    make: () => {
      const app = appOf(null, new Probe<null>("a", [], () => {}));
      app.registerTool(Save);
      app.model.addRoute({ command: Save.id, via: "search", scope: "a" });
      return app;
    },
    concerns: () => ["route:r10x.save"],
  },
};

describe("review 10 A1: every local concern about what a route goes through withdraws it", () => {
  const rule = (c: Case): Rule => ({
    kind    : "route",
    id      : "rt",
    why     : "",
    commands: { ids: [c.command] },
    anyOf   : [c.via],
  });
  const sweep = Object.entries(cases).flatMap(([name, c]) =>
    c.concerns(c.make()).map((concern) => [name, concern] as const)
  );

  it.each(Object.keys(cases))("proves the %s route with no problem", (name) => {
    const c = cases[name]!;
    const app = c.make();
    expect(pick(check(app.model, rulesFor(app.model, "t", [rule(c)])), ["rt"])[0]).toMatch(
      /^rt proved/
    );
  });

  it.each(sweep)("withdraws the %s route for a problem about %s", (name, concern) => {
    const c = cases[name]!;
    const app = c.make();
    app.model.report("a probe problem", { concerns: [concern] });
    const out = check(app.model, rulesFor(app.model, "t", [rule(c)]));
    expect(pick(out, ["rt"])[0]).toMatch(/^rt unverified: .*a probe problem/);
  });

  it.each(Object.keys(cases))("keeps the %s route for a problem about another node", (name) => {
    const c = cases[name]!;
    const app = c.make();
    app.model.report("a probe problem", { concerns: ["node:elsewhere/x#command"] });
    const out = check(app.model, rulesFor(app.model, "t", [rule(c)]));
    expect(pick(out, ["rt"])[0]).toMatch(/^rt proved/);
  });
});

describe("review 10 B2: max-controls over two modes of ten tools", () => {
  const mode = state("r10y.mode", enumOf("R10YMode", "edit", "view"));
  const make = () =>
    appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        const bar = ux.toolbar();
        for (const prefix of ["e", "v"]) {
          for (let i = 0; i < 10; i++) {
            const t = tool({ id: `r10y.${prefix}${i}`, name: `${prefix}${i}`, run: () => {} });
            bar.tool(t, { present: eq(mode, prefix === "e" ? "edit" : "view") });
          }
        }
      })
    );
  const run = (max: number) => {
    const app = make();
    const rule: Rule = { kind: "max-controls", id: "mc", why: "", role: "tool-button", max };
    return pick(check(app.model, rulesFor(app.model, "t", [rule])), ["mc"]);
  };

  it("is proved for twelve", () => {
    expect(run(12)).toEqual([
      "mc proved: holds 20 control(s) with the role tool-button, and no more than 12 of them can be present together",
    ]);
  });

  it("is violated for nine, with the state that has ten", () => {
    expect(run(9)).toEqual([
      "mc violated: holds 20 control(s) with the role tool-button, more than 9 of them can be present together, as with r10y.mode = edit, and 9 fit",
    ]);
  });
});

describe("review 10 B1 and B7: a decided result names what the solver was handed", () => {
  it("max-controls proved under an invariant names it and the presence conditions", () => {
    const a = state("r10z.a", bool);
    const b = state("r10z.b", bool);
    const Cut = tool({ id: "r10z.cut", name: "Cut", run: () => {} });
    const Copy = tool({ id: "r10z.copy", name: "Copy", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar()
          .tool(Cut, { present: eq(a, true) })
          .tool(Copy, { present: eq(b, true) });
        ux.guarantee({
          kind : "invariant",
          id   : "inv",
          why  : "",
          holds: not(and(eq(a, true), eq(b, true))),
        });
      })
    );
    const rule: Rule = { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 1 };
    const found = check(app.model, rulesFor(app.model, "t", [rule])).find((f) => f.rule === "mc");
    expect(found?.status).toBe("proved");
    expect([...(found?.given ?? [])].sort()).toEqual([
      "inv",
      "present:a/cmd:r10z.copy",
      "present:a/cmd:r10z.cut",
    ]);
  });

  it("unique-keys names the presence conditions that keep two controls apart", () => {
    const Kind = kind("R10ZItem");
    const set = state("r10z.rows", setOf(ref(Kind)));
    const Choose = tool({ id: "r10z.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.items(Kind, set, Choose, { present: eq(flag, true) });
      })
    );
    app.model.addNode({ scope: "a", key: "item:R10ZItem/x", roles: [], present: eq(flag, false) });
    const found = check(
      app.model,
      rulesFor(app.model, "t", [{ kind: "unique-keys", id: "uk", why: "" }])
    ).find((f) => f.rule === "uk");
    expect(found?.status).toBe("proved");
    expect(found?.given).toEqual(["present:a/item:R10ZItem/x", "present:a/item:R10ZItem/*"]);
  });
});

describe("review 10 C1 and C2: what a second declaration may add", () => {
  it("lists every optional field of a node, a family and a command", () => {
    expect(Object.keys(absenceMeans.node).sort()).toEqual(
      ["command", "label", "note", "opens", "present", "size", "subject", "writes"].sort()
    );
    expect(Object.keys(absenceMeans.family).sort()).toEqual(["command", "present", "size"]);
    expect(Object.keys(absenceMeans.command).sort()).toEqual(
      ["asynchronous", "note", "requires", "undoable", "writes"].sort()
    );
  });

  it.each(Object.entries(absenceMeans.node))("a node that adds %s (%s)", (field, means) => {
    const model = new Model();
    model.addScope(scope("s", "S"));
    model.addNode({ scope: "s", key: "x", roles: [] });
    const value =
      field === "size"
        ? 30
        : field === "present"
          ? eq(flag, true)
          : field === "writes"
            ? [flag]
            : "y";
    model.addNode({ scope: "s", key: "x", roles: [], [field]: value });
    if (means === NOT_STATED) {
      expect(model.problems).toEqual([]);
    } else {
      expect(model.problems).toEqual([
        expect.stringMatching(
          new RegExp(`^the key x appears twice in the scope s: ${field} is absent in the first`)
        ),
      ]);
      // a conflict over one node is that node's problem
      expect(model.concerns.get(model.problems[0]!)).toEqual(["node:s/x"]);
    }
  });

  it("a cyclic value in a conflict is written out, not thrown", () => {
    type Loop = { name: string; next?: Loop };
    const a: Loop = { name: "a" };
    a.next = a;
    const model = new Model();
    model.addScope(scope("s", "S"));
    model.addScope({ ...scope("s", "S"), meta: a } as never);
    expect(model.problems[0]).toContain("(cycle)");
  });
});
