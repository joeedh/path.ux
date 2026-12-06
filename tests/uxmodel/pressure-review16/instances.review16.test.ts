// Review 16 probes: instances
import { describe, expect, it } from "vitest";

// the reviewer's log of what each probe saw, kept as a no-op
const say = (...parts: unknown[]) => void parts;
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, not, or, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const line = (f: Finding) =>
  `${f.rule} ${f.status} ${f.subject}: ${f.message}${f.instance ? ` [${f.instance}]` : ""}`;
const bad = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);

function split(options: { readonly honest?: boolean } = {}) {
  const made = makeSplitApp(options);
  return { ...made, app: made.app as App<unknown> };
}

// two instanced editors X and Y, each with a flag of its own, and commands that read each flag
function twoScopes() {
  const FX = state("x.flag", bool, { instanceOf: "x" });
  const FY = state("y.flag", bool, { instanceOf: "y" });
  // each scope's flag is held only by that scope's instances
  const xs = new Map<string, boolean>([
    ["A", true],
    ["B", false],
  ]);
  const ys = new Map<string, boolean>([
    ["P", true],
    ["Q", false],
  ]);
  const CmdX = tool({ id: "x.cmd", name: "X", requires: eq(FX, true), writes: [], run: () => {} });
  const CmdY = tool({ id: "y.cmd", name: "Y", requires: eq(FY, true), writes: [], run: () => {} });
  const ex = new Probe<unknown>("x", [], (ux) => {
    ux.instanceState(FX, (id) => xs.get(id));
    ux.toolbar().tool(CmdX);
  });
  const ey = new Probe<unknown>("y", [], (ux) => {
    ux.instanceState(FY, (id) => ys.get(id));
    ux.toolbar().tool(CmdY);
  });
  (ex as unknown as { scope: object }).scope = { ...ex.scope, instanced: true };
  (ey as unknown as { scope: object }).scope = { ...ey.scope, instanced: true };
  const app = appOf<unknown>({}, ex, ey);
  app.openInstance(ex, "A").openInstance(ex, "B").openInstance(ey, "P").openInstance(ey, "Q");
  app.useInstance("A");
  return { app, FX, FY };
}

describe("review16: instances", () => {
  it("two instanced scopes: a snapshot of an honest mock app", () => {
    const { app } = twoScopes();
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      snapshot: app.snapshot(),
    });
    say(
      out
        .filter((f) => f.tier !== "static")
        .map(line)
        .join("\n")
    );
    expect(bad(out)).toEqual([]);
  });

  it("two instanced scopes: a trace of an honest mock app", () => {
    const { app } = twoScopes();
    app.click("x/cmd:x.cmd");
    app.useInstance("P");
    app.click("y/cmd:y.cmd");
    app.useInstance("B");
    app.click("x/cmd:x.cmd");
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      trace: app.trace,
    });
    say(
      out
        .filter((f) => f.tier !== "static")
        .map(line)
        .join("\n")
    );
    expect(bad(out)).toEqual([]);
  });

  it("an input naming an instance its states do not list, in memory", () => {
    const { app } = split();
    app.pressKey("=");
    const trace: TraceEvent[] = app.trace.map((e) => ({ ...e, instance: "Z" }));
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), { trace });
    say(
      out
        .filter((f) => f.tier !== "static")
        .map(line)
        .join("\n")
    );
    // the honest write to A is read as a write to another instance's copy
    expect(bad(out)).toEqual([]);
  });

  it("a shared term whose path is another term's copy spelling hides a cross-instance write", () => {
    // the dishonest app writes B's zoom while A is in use; a shared term spelled view.zoom@B exists
    const Odd = state("view.zoom@B", bool);
    const { app, doc } = split({ honest: false });
    const writesOdd = tool({
      id    : "odd.touch",
      name  : "Odd",
      writes: [Odd],
      run   : () => {},
    });
    void writesOdd;
    app.state(Odd, () => false);
    // make the zoom command also declare the odd term, as an honest declaration of its own state
    const cmd = app.model.commands.get("view.zoom_in")!;
    app.model.commands.set("view.zoom_in", { ...cmd, writes: [V.zoom, Odd] });
    void doc;
    app.click("menubar/open:menubar.menu.view");
    app.click("menubar.menu.view/cmd:view.zoom_in");
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      trace: app.trace,
    });
    say(
      out
        .filter((f) => f.rule.includes("writes"))
        .map(line)
        .join("\n")
    );
    say(app.model.problems.join("\n"), app.model.scopeProblems().join("\n"));
    // held: the path clash is noticed, and the write check doubts rather than observes
    const writes = out.filter((f) => f.rule === "conformance.writes");
    expect(writes.map((f) => f.status)).toEqual(["unverified"]);
    expect(writes[0]!.message).toContain("two different terms share the path view.zoom@B");
  });

  it("an honest command that resets the zoom of every canvas", () => {
    const { app, doc } = split();
    // the language cannot say "every instance", so the truthful description declares no writes
    const ResetAll = tool({
      id  : "view.reset_all",
      name: "Reset All Views",
      run: () => {
        for (const view of doc.views.values()) {
          view.zoom = "1";
        }
      },
    });
    app.registerTool(ResetAll as never);
    app.pressKey("=");
    app.useInstance("B");
    app.pressKey("=");
    app.useInstance("A");
    // run it through a key binding of the screen keymap
    const screen = keymap("screen2", [["F9", ResetAll]]);
    app.setScreenKeymap(screen as never);
    app.pressKey("F9");
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      trace: app.trace,
    });
    say(
      app.trace
        .map(
          (e) =>
            `${e.input} ${e.takenBy} ${e.command} ${e.instance} ${JSON.stringify(e.after.instances?.map((r) => [r.id, [...r.values.values()]]))}`
        )
        .join(" | ")
    );
    say(
      out
        .filter((f) => f.rule.includes("writes"))
        .map(line)
        .join(" | ")
    );
    expect(bad(out)).toEqual([]);
  });

  it("an invariant over an instance term that holds in A and fails in B", () => {
    const { app, doc } = split();
    const inv: Rule = {
      kind : "invariant",
      id   : "probe.no-grid-at-4",
      why  : "test",
      holds: or(not(eq(V.zoom, "4")), not(eq(V.grid, true))),
    } as Rule;
    app.pressKey("=");
    doc.views.get("B")!.zoom = "4";
    doc.views.get("B")!.grid = true;
    app.pressKey("=");
    const rules = { ...rulesFor(app.model, "desktop", houseRules) };
    const withInv = { ...rules, rules: [...rules.rules, inv] };
    const snap = check(app.model, withInv, { snapshot: app.snapshot() }).filter(
      (f) => f.rule === inv.id
    );
    const tr = check(app.model, withInv, { trace: app.trace }).filter((f) => f.rule === inv.id);
    say(snap.map(line).join("\n"));
    say(tr.map(line).join("\n"));
    expect(snap.some((f) => f.status === "violated" && f.instance === "instance B of canvas")).toBe(
      true
    );
    expect(tr.some((f) => f.status === "violated" && f.message.includes("instance B"))).toBe(true);
  });

  it("an instance opened and another closed mid-trace, honest", () => {
    const { app, doc, canvas } = split();
    app.pressKey("=");
    doc.views.set("C", { zoom: "1", grid: false });
    app.openInstance(canvas as never, "C");
    app.pressKey("=");
    app.pressKey("G");
    app.instances.delete("B");
    doc.views.delete("B");
    app.pressKey("=");
    app.useInstance("A");
    app.pressKey("0");
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      trace   : app.trace,
      snapshot: app.snapshot(),
    });
    say(
      out
        .filter((f) => f.tier !== "static" && f.status !== "observed")
        .map(line)
        .join("\n")
    );
    expect(bad(out)).toEqual([]);
  });

  it("closing the instance in use between inputs, honest", () => {
    const { app, doc } = split();
    app.pressKey("=");
    app.instances.delete("A");
    doc.views.delete("A");
    app.useInstance("B");
    app.pressKey("=");
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      trace: app.trace,
    });
    say(
      out
        .filter((f) => f.tier !== "static" && f.status !== "observed")
        .map(line)
        .join("\n")
    );
    expect(bad(out)).toEqual([]);
  });

  it("a tool that moves use to another instance is recorded as that instance's input", () => {
    const { app, doc } = split();
    // zooms the canvas in use, then puts the other canvas in use, as "zoom and switch" might
    const ZoomSwitch = tool({
      id    : "view.zoom_switch",
      name  : "Zoom and Switch",
      writes: [V.zoom],
      run: () => {
        const view = doc.views.get(app.activeInstance!)!;
        view.zoom = "2";
        app.useInstance(app.activeInstance === "A" ? "B" : "A");
      },
    });
    app.setScreenKeymap(keymap("screen2", [["W", ZoomSwitch]]) as never);
    app.pressKey("W");
    say(app.trace.map((e) => `${e.input} instance=${e.instance}`).join(" | "));
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), { trace: app.trace });
    say(bad(out).join(" | "));
    expect(bad(out)).toEqual([]);
  });
});

describe("review16: a key pressed outside an instanced editor that the fallback offers to it", () => {
  it("instance B of pane takes a key pressed in another editor while A is the instance in use", () => {
    const Flag = state("pane.flag", bool, { instanceOf: "pane" });
    const flags = new Map([
      ["A", false],
      ["B", true],
    ]);
    const act = tool({ id: "pane.act", name: "Act", writes: [], run: () => {} });
    const pane = new Probe<unknown>("pane", [keymap("pane", [["Y", act]], eq(Flag, true))], (ux) =>
      ux.instanceState(Flag, (id) => flags.get(id))
    );
    (pane as unknown as { scope: object }).scope = { ...pane.scope, instanced: true };
    const other = new Probe<unknown>("other", [], () => {});
    const app = appOf<unknown>({}, pane, other);
    app.setTryOtherEditors(true);
    app.openInstance(pane, "A").openInstance(pane, "B");
    app.useInstance("A");
    app.active = app.editors.find((e) => e.scope.id === "other");
    app.pressKey("Y");
    // the mock host offers only the instance in use; a host that offers every instance of pane,
    // as the fallback does, has B take the key
    const trace = app.trace.map((e) => ({
      ...e,
      takenBy: "keymap pane",
      command: "pane.act",
      ran    : true,
    }));
    const out = check(app.model, rulesFor(app.model, "desktop", houseRules), { trace });
    say(
      "OTHER-KEY",
      out
        .filter((f) => f.rule === "conformance.keys")
        .map(line)
        .join(" | ")
    );
    expect(out.filter((f) => f.rule === "conformance.keys").map((f) => f.status)).not.toContain(
      "violated"
    );
  });
});
