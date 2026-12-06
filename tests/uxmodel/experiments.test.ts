import { describe, expect, it } from "vitest";
import { anchorMap, resolveAnchor } from "../../scripts/uxmodel/anchors";
import { Selection } from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { makeDiagramApp } from "../../scripts/uxmodel/mockapps/diagram";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../scripts/uxmodel/model";
import {
  always,
  and,
  eq,
  fact,
  is,
  isEmpty,
  nonEmpty,
  or,
  state,
  type Term,
} from "../../scripts/uxmodel/predicate";
import {
  bool,
  enumOf,
  kind,
  optional,
  orderedSet,
  ref,
  variant,
} from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";

const noop = () => {};

function enabledRule(id: string, command: string, when: Rule & { kind: "enabled" }): Rule;
function enabledRule(id: string, command: string, when: Parameters<typeof and>[0]): Rule;
function enabledRule(id: string, command: string, when: unknown): Rule {
  return { kind: "enabled", id, why: "test", command, when: when as never, expect: true };
}

describe("X1: state with no datapath", () => {
  interface Doc {
    items: Set<string>;
    flag: boolean;
  }
  const items = state("x1.items", orderedSet(ref(kind("X1Item"))));
  const hasItems = state("x1.hasItems", bool);
  const Clear = tool({
    id      : "x1.clear",
    name    : "Clear",
    requires: eq(hasItems, true),
    run     : (doc: Doc) => doc.items.clear(),
  });
  const guarantee = enabledRule("x1.clear-works", Clear.id, nonEmpty(items));

  it("cannot prove anything through state computed by an accessor", () => {
    const doc: Doc = { items: new Set(), flag: false };
    const app = appOf(
      doc,
      new Probe<Doc>("a", [], (ux) => {
        ux.state(items, () => doc.items);
        ux.state(hasItems, () => doc.items.size > 0);
        ux.toolbar().tool(Clear);
        ux.guarantee(guarantee);
      })
    );
    expect(listed(run(app, []), "violated")).toEqual([
      "x1.clear-works: not enabled when x1.hasItems = false, x1.items = {1 element}",
    ]);
  });

  it("proves through the same state once it is declared as a closed predicate", () => {
    const doc: Doc = { items: new Set(), flag: false };
    const app = appOf(
      doc,
      new Probe<Doc>("a", [], (ux) => {
        ux.state(items, () => doc.items);
        ux.toolbar().tool(Clear);
        ux.guarantee(guarantee);
      })
    );
    app.derive(hasItems, nonEmpty(items));

    const findings = run(app, []);
    const proof = findings.find((finding) => finding.rule === "x1.clear-works");
    expect(proof?.status).toBe("proved");
    expect(proof?.given).toEqual(["definition:x1.hasItems"]);
  });

  it("catches a watched source that changes without telling its watchers", () => {
    const doc: Doc = { items: new Set(["a"]), flag: false };
    const Quiet = tool({ id: "x1.quiet", name: "Quiet", run: (ctx: Doc) => ctx.items.clear() });
    const app = appOf(
      doc,
      new Probe<Doc>("a", [], (ux) => {
        ux.state(items, () => doc.items, { watched: true });
        ux.toolbar().tool(Quiet);
      })
    );
    app.click("a/cmd:x1.quiet");
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([
      "conformance.watched: input 0 (click a/cmd:x1.quiet): x1.items changed and its watchers were not told",
    ]);
  });
});

describe("X2: a selection over several kinds", () => {
  const Element = kind("Element");
  const GraphNode = kind("GraphNode", Element);
  const Link = kind("Link", Element);

  it("as two claims: a per-kind precondition is closed, and the guarantee is proved", () => {
    const nodes = state("x2b.nodes", orderedSet(ref(GraphNode)));
    const links = state("x2b.links", orderedSet(ref(Link)));
    const All = tool({ id: "x2b.all", name: "All", run: noop });
    const None = tool({ id: "x2b.none", name: "None", run: noop });
    const DeleteNodes = tool({
      id      : "x2b.delete_nodes",
      name    : "Delete Nodes",
      requires: nonEmpty(nodes),
      run     : noop,
    });
    const app = appOf(
      null,
      new Probe<null>("graph", [], (ux) => {
        ux.toolbar().tool(All).tool(None).tool(DeleteNodes);
        const actions = { selectAll: All, selectNone: None };
        ux.implement(Selection, { as: "nodes", kind: GraphNode, state: { items: nodes }, actions });
        ux.implement(Selection, { as: "links", kind: Link, state: { items: links }, actions });
        ux.guarantee(enabledRule("x2b.delete", DeleteNodes.id, nonEmpty(nodes)));
        ux.guarantee({
          kind : "invariant",
          id   : "x2b.one-kind-at-a-time",
          why  : "Picking a link clears the nodes, and the reverse.",
          holds: or(isEmpty(nodes), isEmpty(links)),
        });
      })
    );
    const findings = run(app, []);
    expect(listed(findings, "violated")).toEqual([]);
    expect(statusOf(findings, "x2b.delete")).toEqual(["proved"]);
    expect(statusOf(findings, "protocol:Selection@graph#links")).toEqual(["proved"]);
  });

  it("as one claim over the parent kind: the same precondition has to be opaque", () => {
    const elements = state("x2a.elements", orderedSet(ref(Element)));
    const hasNode = state("x2a.hasNode", bool);
    const All = tool({ id: "x2a.all", name: "All", run: noop });
    const None = tool({ id: "x2a.none", name: "None", run: noop });
    const DeleteNodes = tool({
      id    : "x2a.delete_nodes",
      name  : "Delete Nodes",
      canRun: () => true,
      reads : [elements],
      run   : noop,
    });
    const app = appOf(
      null,
      new Probe<null>("graph", [], (ux) => {
        ux.state(elements, () => new Set());
        ux.state(hasNode, () => false);
        ux.toolbar().tool(All).tool(None).tool(DeleteNodes);
        ux.implement(Selection, {
          kind   : Element,
          state  : { items: elements },
          actions: { selectAll: All, selectNone: None },
        });
        // the language has no test for the kind of a member, so this is the nearest rule
        ux.guarantee(enabledRule("x2a.delete", DeleteNodes.id, eq(hasNode, true)));
      })
    );
    expect(statusOf(run(app, []), "x2a.delete")).toEqual(["unverified"]);
  });
});

describe("X3: formal preconditions", () => {
  const ready = state("x3.ready", bool);
  const hidden = state("x3.hidden", bool);

  it("catches an opaque check that reads state it did not declare", () => {
    const doc = { ready: true, hidden: true };
    const Go = tool({
      id    : "x3.go",
      name  : "Go",
      canRun: (ctx: typeof doc) => (ctx.ready && ctx.hidden ? true : { reason: "Not now." }),
      reads : [ready],
      run   : noop,
    });
    const Flip = tool({
      id  : "x3.flip",
      name: "Flip",
      run: (ctx: typeof doc) => {
        ctx.hidden = !ctx.hidden;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(ready, () => doc.ready);
        ux.state(hidden, () => doc.hidden);
        ux.toolbar().tool(Go).tool(Flip);
      })
    );
    app.click("a/cmd:x3.flip");
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([
      "conformance.opaque-reads: input 0 (click a/cmd:x3.flip): x3.go changed its answer though none of its declared reads changed",
    ]);
  });

  it("says nothing when a rule's condition can never hold", () => {
    const Go = tool({ id: "x3.go2", name: "Go", requires: eq(ready, true), run: noop });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Go);
        ux.guarantee(enabledRule("x3.vacuous", Go.id, and(eq(ready, true), eq(ready, false))));
      })
    );
    expect(statusOf(run(app, []), "x3.vacuous")).toEqual(["unverified"]);
  });

  it("catches a command that changes state it did not declare", () => {
    const doc = { ready: false, hidden: false };
    const Sneaky = tool({
      id    : "x3.sneaky",
      name  : "Sneaky",
      writes: [ready],
      run: (ctx: typeof doc) => {
        ctx.ready = true;
        ctx.hidden = true;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(ready, () => doc.ready);
        ux.state(hidden, () => doc.hidden);
        ux.toolbar().tool(Sneaky);
      })
    );
    app.click("a/cmd:x3.sneaky");
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([
      "conformance.writes: input 0 (click a/cmd:x3.sneaky): x3.sneaky changed x3.hidden, which it does not declare",
      "command-writes:x3.sneaky: input 0 (click a/cmd:x3.sneaky): x3.sneaky changed x3.hidden, which it does not declare",
    ]);
  });
});

const target = fact("probe.target", enumOf("ProbeTarget", "item", "empty"));
const facts = (event: { on?: string }) =>
  new Map<Term, unknown>([[target, event.on === undefined ? "empty" : "item"]]);

const surfaceRules: Rule[] = [
  { kind: "surfaces-declared", id: "surfaces", why: "test" },
  { kind: "press-covered", id: "covered", why: "test", within: always },
  { kind: "machines-sound", id: "sound", why: "test" },
];

describe("X4: handlers the model does not cover", () => {
  const count = state("x4.count", bool);

  it("reports a surface whose handler is plain code, and what that handler changed", () => {
    const doc = { count: false };
    let view = "";
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(count, () => doc.count);
        view = ux.surface<{ on?: string }>("view", { facts, machines: [] });
        ux.rawPointer(view, (name) => {
          doc.count = name === "press";
          return name === "press";
        });
      })
    );
    app.pointer(view, "press", {});

    const findings = run(app, surfaceRules, { trace: true });
    expect(listed(findings, "unverified")).toEqual([
      "surfaces: 1 pointer handler(s) here are code the model cannot read",
      "conformance.declared-change: input 0 (pointer press a/surface:view): x4.count changed in code the model cannot read",
    ]);
    expect(listed(findings, "violated")).toEqual([
      "covered: no declared row takes or ignores a press",
    ]);
  });

  it("reports the press a machine leaves out", () => {
    const Pick = machine("x4.pick", "idle", [
      row("idle", "press", "idle", { when: eq(target, "item") }),
    ]);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.surface<{ on?: string }>("view", { facts, machines: [[Pick, {}]] });
      })
    );
    expect(listed(run(app, surfaceRules), "violated")).toEqual([
      "covered: no declared row takes or ignores a press with probe.target = empty",
    ]);
  });
});

describe("X5: input precedence", () => {
  const mode = state("x5.mode", variant("X5Mode", { A: {}, B: {} }));
  const One = tool({ id: "x5.one", name: "One", run: noop });
  const Two = tool({ id: "x5.two", name: "Two", run: noop });
  const Three = tool({ id: "x5.three", name: "Three", run: noop });
  const dead: Rule = { kind: "no-dead-bindings", id: "dead", why: "test" };
  const borrowed: Rule = { kind: "no-borrowed-keys", id: "borrowed", why: "test" };

  it("finds a binding hidden by two conditional keymaps that cover every state between them", () => {
    const app = appOf(
      null,
      new Probe<null>(
        "a",
        [
          keymap("a", [["Enter", One]], is(mode, "A")),
          keymap("b", [["Enter", Two]], is(mode, "B")),
          keymap("rest", [["Enter", Three]]),
        ],
        noop
      )
    );
    expect(listed(run(app, [dead]), "violated")).toEqual([
      "dead: x5.three in keymap rest can never run: keymap a binds Enter to x5.one, and keymap b binds Enter to x5.two first",
    ]);
  });

  it("finds a key that acts on another editor through the fallback", () => {
    const app = appOf(
      null,
      new Probe<null>("left", [keymap("left", [["Enter", One]])], noop),
      new Probe<null>(
        "right",
        [
          keymap("right", [
            ["Enter", Two],
            ["Delete", Three],
          ]),
        ],
        noop
      )
    );
    expect(listed(run(app, [borrowed]), "violated")).toEqual([]);

    app.setTryOtherEditors(true);
    expect(listed(run(app, [borrowed]), "violated")).toEqual([
      "borrowed: Delete pressed in left runs x5.three from the keymap of right",
    ]);

    app.pressKey("Delete");
    expect(app.trace.at(-1)?.takenBy).toBe("keymap right");
    expect(statusOf(run(app, [], { trace: true }), "conformance.keys")).toEqual(["observed"]);
  });

  it("catches a host that dispatched a key against the declared order", () => {
    // a keymap the model declares, later in the chain, so the forged taker names something real
    const later = keymap("elsewhere", [["Enter", One]]);
    const app = appOf(null, new Probe<null>("a", [keymap("a", [["Enter", One]]), later], noop));
    app.pressKey("Enter");
    const forged = [{ ...app.trace[0], takenBy: "keymap elsewhere" }];
    app.trace.splice(0, 1, ...forged);
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([
      "conformance.keys: input 0 (key Enter): the model says keymap a takes it, and keymap elsewhere did",
    ]);
  });
});

describe("X6: machines", () => {
  const armed = state("x6.armed", bool);
  const Fire = tool({ id: "x6.fire", name: "Fire", requires: eq(armed, true), run: noop });

  it("finds a dead row, a trap, a held state with no cancel and an unreachable state", () => {
    const Bad = machine("x6.bad", "idle", [
      row("idle", "press", "held"),
      row("idle", "press", "never", { when: eq(target, "item") }),
      row("held", "release", "stuck"),
      row("stuck", "move", "stuck"),
    ]);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.surface<{ on?: string }>("view", { facts, machines: [[Bad, {}]] });
      })
    );
    expect(listed(run(app, [surfaceRules[2]]), "violated")).toEqual([
      "sound: an earlier row for the same state and event always fires first",
      "sound: no sequence of desktop events leads from held back to idle",
      "sound: the machine holds the input in held with no desktop event that restores what it changed",
      "sound: no sequence of events leads to the state never",
      "sound: no sequence of desktop events leads from stuck back to idle",
      "sound: the machine holds the input in stuck with no desktop event that restores what it changed",
    ]);
  });

  it("finds a row that can fire while the command it runs refuses", () => {
    const Tap = machine("x6.tap", "idle", [row("idle", "press", "idle", { command: Fire.id })]);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Fire);
        ux.surface<{ on?: string }>("view", { facts, machines: [[Tap, {}]] });
      })
    );
    expect(listed(run(app, [surfaceRules[2]]), "violated")).toEqual([
      "sound: the row can fire while x6.fire refuses: x6.armed = false",
    ]);
  });

  it("catches a cancel that does not put state back", () => {
    const doc = { armed: false };
    const Drag = machine("x6.drag", "idle", [
      row("idle", "press", "held", { does: "arm" }),
      row("held", "release", "idle"),
      row("held", "key:Escape", "idle", { does: "forget", restores: true }),
    ]);
    let view = "";
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(armed, () => doc.armed);
        view = ux.surface<{ on?: string }>("view", {
          facts,
          machines: [[Drag, { arm: () => void (doc.armed = true), forget: noop }]],
        });
      })
    );
    app.pointer(view, "press", {});
    app.pressKey("Escape");

    const findings = run(app, [surfaceRules[2]], { trace: true });
    expect(listed(findings, "violated")).toEqual([
      "conformance.machines: input 1 (key Escape): x6.drag cancelled, and x6.armed is not as before input 0 (pointer press a/surface:view), the last step of that copy from idle",
    ]);
  });
});

describe("X7: anchors", () => {
  it("resolves an anchor to what a tour would have to do about it", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect");
    const at = (id: string) => resolveAnchor(app.model, app.snapshot(), id);

    expect(at("canvas/cmd:diagram.select_all")).toEqual({
      outcome: "ready",
      node   : "canvas/cmd:diagram.select_all",
    });
    expect(at("canvas/cmd:diagram.delete")).toEqual({
      outcome: "disabled",
      node   : "canvas/cmd:diagram.delete",
      refusal: "Nothing is selected.",
    });
    expect(at("canvas.menu.edit/cmd:diagram.copy")).toEqual({
      outcome: "closed",
      node   : "canvas.menu.edit/cmd:diagram.copy",
      open   : ["canvas/open:canvas.menu.edit"],
    });
    expect(at("outline/item:Shape/s1").outcome).toBe("ready");
    expect(at("outline/item:Shape/s7")).toEqual({
      outcome: "no-such-member",
      family : "outline/item:Shape/*",
      member : "s7",
    });
    expect(at("outline/cmd:diagram.delete")).toEqual({
      outcome: "unknown",
      moved  : ["canvas.menu.edit/cmd:diagram.delete", "canvas/cmd:diagram.delete"],
    });

    app.click("canvas/open:canvas.menu.edit");
    expect(at("canvas.menu.edit/cmd:diagram.copy").outcome).toBe("disabled");
  });

  it("lists how to reach every anchor without a running app", () => {
    const map = anchorMap(makeDiagramApp().app.model).split("\n");
    expect(map).toContain(
      "canvas.menu.select/cmd:diagram.invert_selection: press canvas/open:canvas.menu.select"
    );
    expect(map).toContain("canvas/cmd:diagram.exit_draw: shown");
    expect(map).toContain("outline/item:Shape/*: one for each of doc.shapes");
  });

  it("reports a popup that nothing opens", () => {
    const active = state("x7.active", optional(ref(kind("X7"))));
    const app = appOf(null, new Probe<null>("a", [], (ux) => ux.state(active, () => undefined)));
    app.model.addScope({ id: "a.orphan", title: "Orphan", kind: "popup", parent: "a" });
    expect(listed(run(app, []), "violated")).toEqual([
      "well-formed: no declared control opens this popup, so nothing in it can be reached",
    ]);
  });
});
