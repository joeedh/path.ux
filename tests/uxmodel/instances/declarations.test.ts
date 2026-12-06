// The declarations that can read an instance term from outside its scope, on an honest app
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { Mode } from "../../../scripts/uxmodel/library";
import { type DiagramDoc } from "../../../scripts/uxmodel/mockapps/diagram";
import {
  makeSplitApp,
  ToggleGrid,
  V,
  ZoomReset,
} from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import {
  Editor,
  keymap,
  tool,
  type App,
  type EditorBuilder,
} from "../../../scripts/uxmodel/mockhost/host";
import { scope, type Rule } from "../../../scripts/uxmodel/model";
import { and, eq, not, state } from "../../../scripts/uxmodel/predicate";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";

const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;
const bad = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);

// an editor of a scope that is not instanced, built by `make`
class Shared extends Editor<DiagramDoc> {
  readonly scope = scope("viewbar", "View bar", "header");
  constructor(private readonly make: (ux: EditorBuilder<DiagramDoc>) => void) {
    super();
  }

  build(ux: EditorBuilder<DiagramDoc>) {
    this.make(ux);
  }
}

function split(make: (ux: EditorBuilder<DiagramDoc>) => void = () => {}) {
  const made = makeSplitApp();
  made.app.add(new Shared(make));
  made.app.useInstance("A");
  return { ...made, app: made.app as App<unknown> };
}

const run = (app: App<unknown>, extra: Rule[] = []) => {
  const rules = rulesFor(app.model, "desktop", houseRules);
  return check(
    app.model,
    { ...rules, rules: [...rules.rules, ...extra] },
    { snapshot: app.snapshot(), trace: app.trace }
  );
};

// A at zoom 2, B with its grid on
const twoApart = (app: App<unknown>) => {
  app.pressKey("=");
  app.useInstance("B");
  app.pressKey("G");
};

describe("instances: a definition over an instance term", () => {
  it("is a model problem when its term is declared shared, and is neither assumed nor tested", () => {
    const { app } = split();
    const Zoomed = state("view.zoomed", bool);
    app.derive(Zoomed, eq(V.zoom, "2"));
    twoApart(app);
    const out = run(app);
    expect(bad(out)).toEqual([]);
    const problems = out.filter((f) => f.rule === "well-formed").map((f) => f.message);
    expect(problems).toContain(
      "the state view.zoomed is declared shared, but its definition reads view.zoom of the instanced scope canvas, so it has one value for each instance of canvas"
    );
    const own = out.filter((f) => f.rule === "definition:view.zoomed");
    expect(own.map((f) => [f.status, f.tier])).toEqual([["unverified", "static"]]);
  });

  it("is a model problem when it reads two instanced scopes", () => {
    const { app } = split();
    const Other = state("other.flag", bool, { instanceOf: "other" });
    app.model.addScope({ ...scope("other", "Other"), instanced: true });
    app.model.define(
      state("view.both", bool, { instanceOf: "canvas" }),
      and(eq(V.grid, true), eq(Other, true))
    );
    const problems = run(app)
      .filter((f) => f.rule === "well-formed")
      .map((f) => f.message);
    expect(
      problems.some((p) => p.includes("reads the state of more than one instanced scope"))
    ).toBe(true);
  });

  it("is tested in each instance when its term belongs to the scope it reads", () => {
    const { app } = split();
    const Zoomed = state("view.zoomed", bool, { instanceOf: "canvas" });
    app.derive(Zoomed, eq(V.zoom, "2"));
    twoApart(app);
    const out = run(app).filter((f) => f.rule === "definition:view.zoomed");
    expect(out.map((f) => [f.status, f.instance])).toEqual([
      ["observed", "instance A of canvas"],
      ["observed", "instance B of canvas"],
      ["observed", undefined],
    ]);
  });

  it("says it tested nothing where the host records no value of its term", () => {
    const { app } = split();
    app.model.define(state("view.zoomed", bool, { instanceOf: "canvas" }), eq(V.zoom, "2"));
    app.pressKey("=");
    const out = run(app).filter((f) => f.rule === "definition:view.zoomed");
    expect(out.length).toBeGreaterThan(0);
    expect(
      out.every((f) => f.status === "unverified" && f.message.includes("tested nothing"))
    ).toBe(true);
    expect(new Set(out.map((f) => f.tier))).toEqual(new Set(["snapshot", "trace"]));
  });
});

describe("instances: other declarations read from a scope that is not instanced", () => {
  it("an invariant reads every instance, each alone", () => {
    const { app } = split();
    twoApart(app);
    const inv: Rule = {
      kind : "invariant",
      id   : "inv.zoom",
      why  : "test",
      holds: not(and(eq(V.zoom, "4"), eq(V.grid, true))),
    };
    const out = run(app, [inv]);
    expect(bad(out)).toEqual([]);
    expect(out.filter((f) => f.rule === "inv.zoom").map((f) => f.status)).toEqual([
      "observed",
      "observed",
      "observed",
    ]);
  });

  it("a control's presence reads the instance in use", () => {
    const { app } = split((ux) => void ux.toolbar().tool(ZoomReset, { present: eq(V.zoom, "2") }));
    twoApart(app);
    expect(bad(run(app))).toEqual([]);
  });

  it("a keymap's condition reads the instance of the input", () => {
    const Reset2 = tool({ ...ZoomReset, id: "view.reset2", name: "Reset 2" });
    const { app } = split((ux) => void ux.toolbar().tool(Reset2));
    app.setScreenKeymap(keymap("screen.z", [["F7", Reset2]], eq(V.zoom, "2")) as never);
    twoApart(app);
    app.pressKey("F7");
    app.useInstance("A");
    app.pressKey("F7");
    const out = run(app);
    expect(bad(out)).toEqual([]);
    expect(out.find((f) => f.rule === "conformance.keys")?.status).toBe("observed");
  });

  it("a protocol's slots read as the rules they make do", () => {
    const { app } = split(
      (ux) =>
        void ux.implement(Mode, {
          types  : { mode: V.zoom.type, slot: bool },
          state  : { mode: V.zoom, slot: V.grid },
          actions: {},
        })
    );
    // B turns its grid on and leaves zoom 1 with it on; A leaves zoom 1 with it off, and comes back
    app.useInstance("B");
    app.pressKey("G");
    app.useInstance("A");
    app.pressKey("=");
    app.useInstance("B");
    app.pressKey("=");
    app.useInstance("A");
    app.pressKey("0");
    const out = run(app);
    expect(bad(out)).toEqual([]);
    expect(out.find((f) => f.rule === "Mode.slot-restored.1@viewbar")?.status).toBe("observed");
  });

  it("a family whose set is an instance term reads the instance in use", () => {
    const Layer = kind("Layer");
    const Layers = state("view.layers", setOf(ref(Layer)), { instanceOf: "canvas" });
    const layers = new Map([
      ["A", new Set(["l1"])],
      ["B", new Set(["l1", "l2"])],
    ]);
    const { app } = split((ux) => {
      ux.instanceState(Layers, (id) => layers.get(id));
      ux.items(Layer, Layers, ToggleGrid);
    });
    twoApart(app);
    app.click("viewbar/item:Layer/l2");
    expect(bad(run(app))).toEqual([]);
  });
});

describe("instances: the other-editors fallback with one instance open", () => {
  it("decides the key as on a model with no instances", () => {
    const { app, doc } = split();
    app.instances.delete("B");
    doc.views.delete("B");
    app.useInstance("A");
    app.setTryOtherEditors(true);
    app.active = app.editors.find((e) => e.scope.id === "outline");
    app.pressKey("ctrl+A");
    const trace = app.trace.map((e) => ({
      ...e,
      takenBy: "keymap canvas",
      command: "diagram.select_all",
    }));
    const rules = rulesFor(app.model, "desktop", houseRules);
    const out = check(app.model, rules, { trace }).filter((f) => f.rule === "conformance.keys");
    expect(out.map((f) => f.status)).toEqual(["violated"]);
  });
});
