// Step 4.5, B7: one editor shown twice over one document
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { snapshotText } from "../../../scripts/uxmodel/emit";
import { projectTrace, snapshotViews, stateView } from "../../../scripts/uxmodel/instances";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp, V, ZoomIn } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Snapshot } from "../../../scripts/uxmodel/model";
import { and, eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { session } from "./session";

const findings = (app: App<unknown>, evidence: Parameters<typeof check>[2] = {}) =>
  check(app.model, rulesFor(app.model, "desktop", houseRules), evidence);

const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;

function split(options: { readonly honest?: boolean } = {}) {
  const made = makeSplitApp(options);
  return { ...made, app: made.app as App<unknown> };
}

describe("instances: evidence", () => {
  it("records each instance, with its scope and its own state, and the instance in use", () => {
    const { app } = split();
    app.pressKey("=");
    const snapshot = app.snapshot();
    expect(snapshot.activeInstance).toBe("A");
    expect(snapshot.instances?.map((r) => [r.id, r.scope, r.values.get(V.zoom)])).toEqual([
      ["A", "canvas", "2"],
      ["B", "canvas", "1"],
    ]);
    expect(snapshot.values.has(V.zoom)).toBe(false);
    expect(snapshot.nodes.has("canvas/cmd:view.zoom_in")).toBe(false);
    expect(snapshot.instances?.[0]?.nodes?.has("canvas/cmd:view.zoom_in")).toBe(true);
    const event = app.trace.at(-1)!;
    expect(event.instance).toBe("A");
    expect(event.after.instances?.map((s) => [s.id, s.values.get(V.zoom)])).toEqual([
      ["A", "2"],
      ["B", "1"],
    ]);
    expect(snapshotText(app.model, snapshot)).toContain("instance A of canvas in use");
  });

  it("splits a snapshot into one view for each instance", () => {
    const { app } = split();
    const views = snapshotViews(app.model, app.snapshot())!;
    expect(views.instances.map((v) => v.label)).toEqual([
      "instance A of canvas",
      "instance B of canvas",
    ]);
    expect(views.shared.values.has(V.zoom)).toBe(false);
    expect(views.instances[1]!.snapshot.values.get(V.zoom)).toBe("1");
  });

  it("names the instance in a finding that holds for one instance only", () => {
    const { app } = split();
    const snapshot = app.snapshot();
    const bad: Snapshot = {
      ...snapshot,
      instances: snapshot.instances!.map((r) =>
        r.id === "B" ? { ...r, values: new Map([...r.values, [V.zoom, "3"]]) } : r
      ),
    };
    const out = findings(app, { snapshot: bad }).filter(
      (f) => f.rule === "house.valid-state" && f.subject === "view.zoom"
    );
    expect(out.map((f) => [f.status, f.instance])).toEqual([
      ["observed", "instance A of canvas"],
      ["violated", "instance B of canvas"],
    ]);
    expect(out[1]!.message).toMatch(/^instance B of canvas: /);
  });

  it("tests nothing of an instance's state when the snapshot records no instance", () => {
    const { app } = split();
    const snapshot = app.snapshot();
    const bare: Snapshot = {
      values    : snapshot.values,
      commands  : snapshot.commands,
      nodes     : snapshot.nodes,
      openScopes: snapshot.openScopes,
    };
    const zoom = findings(app, { snapshot: bare }).filter((f) => f.subject === "view.zoom");
    expect(zoom.map((f) => f.status)).not.toContain("observed");
    expect(zoom.map((f) => f.status)).not.toContain("violated");
    expect(zoom.map((f) => f.status)).toContain("unverified");
  });

  it("leaves a model with no instanced scope as it was", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect", "a");
    app.pressKey("ctrl+A");
    const snapshot = app.snapshot();
    expect(snapshot.instances).toBeUndefined();
    expect(snapshotViews(app.model, snapshot)).toBeUndefined();
    expect(projectTrace(app.model, app.trace)).toBe(app.trace);
  });
});

describe("instances: an input belongs to one instance", () => {
  it("passes an honest app whose view commands act on the instance in use", () => {
    const { app } = split();
    app.click("menubar/open:menubar.menu.view");
    app.click("menubar.menu.view/cmd:view.zoom_in");
    app.useInstance("B");
    app.pressKey("G");
    app.click("canvas/cmd:view.zoom_in");
    const out = findings(app, { trace: app.trace, snapshot: app.snapshot() });
    expect(out.filter((f) => f.status === "violated").map(line)).toEqual([]);
    const writes = out.filter((f) => f.rule === "conformance.writes");
    expect(writes.map((f) => f.status)).toEqual(["observed"]);
  });

  it("finds a menu command that changes the instance opened last, not the one in use", () => {
    const { app } = split({ honest: false });
    app.click("menubar/open:menubar.menu.view");
    app.click("menubar.menu.view/cmd:view.zoom_in");
    const out = findings(app, { trace: app.trace });
    const writes = out.filter((f) => f.rule === "command-writes:view.zoom_in");
    expect(writes.map((f) => f.status)).toEqual(["violated"]);
    expect(writes[0]!.message).toContain("view.zoom@B");
  });

  it("doubts rather than blames a write when the input names no instance", () => {
    const { app } = split({ honest: false });
    app.click("menubar/open:menubar.menu.view");
    app.click("menubar.menu.view/cmd:view.zoom_in");
    const trace = app.trace.map(({ instance: _, ...event }) => event);
    const out = findings(app, { trace });
    const writes = out.filter((f) => f.rule === "conformance.writes");
    expect(writes.map((f) => f.status)).toEqual(["unverified"]);
    expect(writes[0]!.message).toContain("the input names no instance");
    expect(out.filter((f) => f.status === "violated").map(line)).toEqual([]);
  });

  it("keeps a gesture in the instance where it started", () => {
    const { app, canvas, doc } = split();
    doc.add("rect", "a");
    app.pointer(canvas.view, "press", { shape: "s1" });
    expect(app.useInstance("B")).toBe(false);
    app.pointer(canvas.view, "release", {});
    expect(app.useInstance("B")).toBe(true);
  });
});

describe("instances: honest sessions", () => {
  // the diagram app's own faults: a click on a control runs its tool during a pick, which breaks
  // the exclusive gesture, and Escape then restores a selection of deleted shapes, which breaks
  // the items-exist invariants; nothing else may break
  const owned = [
    "exclusive-gesture:canvas.pick",
    "Selection.items-exist@canvas",
    "Selection.items-exist@outline",
  ];

  // every static result decided before the evidence and not after it, and every violation the
  // evidence found, unless it is one of the invariants above or rests on one of them broken
  const withdrawn = (bare: readonly Finding[], out: readonly Finding[]) => {
    const key = (f: Finding) => `${f.rule}|${f.subject}`;
    const before = new Map(bare.filter((f) => f.tier === "static").map((f) => [key(f), f.status]));
    const broken = new Set(out.filter((f) => f.status === "violated").map((f) => f.rule));
    const excused = (f: Finding) => {
      const named = /only given (\S+), which the evidence breaks/.exec(f.message)?.[1];
      return named !== undefined && owned.includes(named) && broken.has(named);
    };
    return out
      .filter(
        (f) =>
          (f.tier === "static" &&
            f.status === "unverified" &&
            ["proved", "violated"].includes(before.get(key(f)) ?? "") &&
            !excused(f)) ||
          (f.tier !== "static" && f.status === "violated" && !owned.includes(f.rule))
      )
      .map(line);
  };

  it("fails on a withdrawal that rests on nothing broken", () => {
    const bare: Finding[] = [
      { rule: "r", status: "proved", tier: "static", subject: "s", message: "m" },
    ];
    const out: Finding[] = [
      { rule: "r", status: "unverified", tier: "static", subject: "s", message: "w" },
    ];
    expect(withdrawn(bare, out)).toEqual(["r unverified s: w"]);
    const violated: Finding = {
      rule   : "q",
      status : "violated",
      tier   : "trace",
      subject: "s",
      message: "v",
    };
    expect(withdrawn([], [violated])).toEqual(["q violated s: v"]);
  });

  for (const seed of Array.from({ length: 20 }, (_, i) => i + 1)) {
    it(`withdraws nothing on seed ${seed}`, () => {
      const { app } = split();
      const rules = rulesFor(app.model, "desktop", houseRules);
      const bare = check(app.model, rules);
      session(app, seed, 120);
      const out = check(app.model, rules, { trace: app.trace, snapshot: app.snapshot() });
      expect(withdrawn(bare, out)).toEqual([]);
    });
  }

  it("finds the dishonest app on some seed", () => {
    const seen = Array.from({ length: 10 }, (_, i) => i + 1).some((seed) => {
      const { app } = split({ honest: false });
      session(app, seed, 120);
      return findings(app, { trace: app.trace }).some(
        (f) => f.rule === "command-writes:view.zoom_in" && f.status === "violated"
      );
    });
    expect(seen).toBe(true);
  });
});

describe("instances: static results", () => {
  it("leaves a borrowed key undecided where another instance may take it", () => {
    const Flag = state("probe.flag", bool, { instanceOf: "pane" });
    const act = (id: string) => ({ id, name: id, writes: [], run: () => {} });
    const paneKeys = [keymap("pane", [["Y", act("probe.x")]], eq(Flag, true))];
    const app = appOf(
      {},
      new Probe("pane", paneKeys, () => {}),
      new Probe("other", [keymap("other", [["Y", act("probe.y")]])], () => {})
    );
    app.model.scopes.set("pane", { ...app.model.scopes.get("pane")!, instanced: true });
    const borrowed = (out: readonly Finding[]) =>
      out.filter((f) => f.rule === "house.no-borrowed-keys" && f.subject.startsWith("pane"));
    app.setTryOtherEditors(true);
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules));
    expect(borrowed(out).map((f) => f.status)).toEqual(["unverified"]);
    expect(borrowed(out)[0]!.message).toContain("needs two instances at once");
    // a chain that reads no instance state answers the same in every instance
    const plain = appOf(
      {},
      new Probe("pane", [keymap("pane", [["X", act("probe.x")]])], () => {}),
      new Probe("other", [keymap("other", [["Y", act("probe.y")]])], () => {})
    );
    plain.model.scopes.set("pane", { ...plain.model.scopes.get("pane")!, instanced: true });
    plain.setTryOtherEditors(true);
    const decided = check(plain.model, rulesFor(plain.model, "desktop", houseRules));
    expect(borrowed(decided).map((f) => f.status)).toEqual(["violated"]);
  });

  it("reports a term that names a scope that is not instanced", () => {
    const app = appOf({}, new Probe("pane", [], () => {}));
    app.state(state("probe.loose", bool, { instanceOf: "pane" }), () => false);
    expect(app.model.scopeProblems().join("\n")).toContain("probe.loose");
  });

  it("keeps the precondition of a view command about the instance in use", () => {
    const { app } = split();
    expect(ZoomIn.requires).toBeDefined();
    const out = findings(app).filter((f) => f.subject === ZoomIn.id && f.status === "violated");
    expect(out.map(line)).toEqual([]);
  });
});

describe("instances: review 16", () => {
  it("compares an answer only where the instances it reads are named, across three scopes", () => {
    const flags = new Map([
      ["A", true],
      ["B", false],
      ["P", true],
      ["Q", false],
      ["U", true],
    ]);
    const flag = (id: string) => state(`${id}.flag`, bool, { instanceOf: id });
    const [FX, FY, FZ] = [flag("x"), flag("y"), flag("z")];
    const Both = tool({
      id      : "both",
      name    : "Both",
      requires: and(eq(FX, true), eq(FY, true)),
      writes  : [],
      run     : () => {},
    });
    const OnlyX = tool({
      id      : "onlyx",
      name    : "X",
      requires: eq(FX, true),
      writes  : [],
      run     : () => {},
    });
    const OnlyY = tool({
      id      : "onlyy",
      name    : "Y",
      requires: eq(FY, true),
      writes  : [],
      run     : () => {},
    });
    const editor = (id: string, term: typeof FX, tools: (typeof Both)[]) => {
      const made = new Probe<unknown>(id, [], (ux) => {
        ux.instanceState(term, (at) => flags.get(at));
        tools.forEach((def) => ux.toolbar().tool(def));
      });
      Object.assign(made, { scope: { ...made.scope, instanced: true } });
      return made;
    };
    const [ex, ey, ez] = [editor("x", FX, [OnlyX]), editor("y", FY, [OnlyY]), editor("z", FZ, [])];
    const bar = new Probe<unknown>("bar", [], (ux) => void ux.toolbar().tool(Both));
    const app = appOf<unknown>({}, ex, ey, ez, bar);
    for (const [made, id] of [
      [ex, "A"],
      [ex, "B"],
      [ey, "P"],
      [ey, "Q"],
      [ez, "U"],
    ] as const) {
      app.openInstance(made, id);
    }
    app.useInstance("A");
    app.click("bar/cmd:both");
    app.click("x/cmd:onlyx");
    app.useInstance("Q");
    app.click("y/cmd:onlyy");
    const out = findings(app, { snapshot: app.snapshot(), trace: app.trace });
    expect(out.filter((f) => f.status === "violated" && f.tier !== "static").map(line)).toEqual([]);
    const both = out.filter((f) => f.rule === "conformance.requires" && f.subject === "both");
    expect(both.map((f) => f.status)).toEqual(["unverified"]);
    expect(both[0]!.message).toContain("an instance of each of x, y");
  });

  it("reads an input whose instance its states do not list as one whose instance is unknown", () => {
    const { app } = split({ honest: false });
    app.pressKey("=");
    const trace = app.trace.map((event) => ({ ...event, instance: "Z" }));
    const writes = findings(app, { trace }).filter((f) => f.rule === "conformance.writes");
    expect(writes.map((f) => f.status)).toEqual(["unverified"]);
    expect(writes[0]!.message).toContain("the instance Z, which neither of its states lists");
  });

  it("finds no fault in a command that writes every instance and declares no writes", () => {
    const { app, doc } = split();
    const ResetAll = tool({
      id  : "view.reset_all",
      name: "Reset All",
      run : () => doc.views.forEach((view) => (view.zoom = "1")),
    });
    app.setScreenKeymap(keymap("screen.all", [["F9", ResetAll]]) as never);
    app.pressKey("=");
    app.useInstance("B");
    app.pressKey("=");
    app.pressKey("F9");
    const out = findings(app, { trace: app.trace });
    expect(out.filter((f) => f.status === "violated" && f.tier !== "static").map(line)).toEqual([]);
  });

  it("keeps the views of one trace state apart for two models", () => {
    const { app } = split();
    const other = split().app;
    const cmd = other.model.commands.get(ZoomIn.id)!;
    other.model.commands.set(ZoomIn.id, { ...cmd, requires: undefined, reads: [] });
    app.pressKey("=");
    app.pressKey("=");
    app.useInstance("B");
    app.pressKey("G");
    const state = app.trace[2]!.after;
    // A is at its largest zoom, and B in use: the first model reads A's own answer, the second,
    // to which Zoom In reads no instance, the answer given with B in use
    expect(stateView(app.model, state, "A").enabled.get(ZoomIn.id)).toBe(false);
    expect(stateView(other.model, state, "A").enabled.get(ZoomIn.id)).toBe(true);
  });

  it("pins a crash of the diagram app: a cancelled drag restores shapes deleted during it", () => {
    const { app, doc, canvas } = makeDiagramApp();
    doc.add("rect", "a");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 4 });
    app.click("canvas/cmd:diagram.delete");
    expect(() => app.pressKey("Escape")).toThrow(TypeError);
  });
});
