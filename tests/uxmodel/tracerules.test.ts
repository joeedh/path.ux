import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../scripts/uxmodel/check";
import { rulesText } from "../../scripts/uxmodel/emit";
import {
  DeclaredWrites,
  Mode,
  QuietPressTrace,
  QuietRefusal,
  RestoringRows,
} from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { tool } from "../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../scripts/uxmodel/model";
import { eq, fact, not, state, type Term } from "../../scripts/uxmodel/predicate";
import { toTouch, transformText } from "../../scripts/uxmodel/transform";
import { bool, enumOf, num } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";

const noop = () => {};
const target = fact("t.target", enumOf("TTarget", "empty", "item"));
const facts = (event: { on?: string }) =>
  new Map<Term, unknown>([[target, event.on === undefined ? "empty" : "item"]]);

describe("T1: the three hard-coded trace checks as rule records", () => {
  const armed = state("t1.armed", bool);
  const hidden = state("t1.hidden", bool);

  function dragApp(forget: (doc: { armed: boolean }) => void) {
    const doc = { armed: false };
    const Drag = machine("t1.drag", "idle", [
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
          machines: [[Drag, { arm: () => void (doc.armed = true), forget: () => forget(doc) }]],
        });
      })
    );
    return { app, view: () => view };
  }

  it("reports a press that changes state, and a cancel that leaves it changed", () => {
    const { app, view } = dragApp(noop);
    app.pointer(view(), "press", {});
    app.pressKey("Escape");

    const findings = run(app, [QuietPressTrace, RestoringRows], { trace: true });
    expect(listed(findings, "violated")).toEqual([
      "trace.quiet-press: t1.armed changed",
      "trace.restoring-rows: t1.drag: t1.armed changed since before input 0 (pointer press a/surface:view)",
      // the checker's own report of the same fault, which now reads the same rule record
      "conformance.machines: input 1 (key Escape): t1.drag cancelled without restoring t1.armed",
    ]);
  });

  it("observes a cancel that puts state back", () => {
    const { app, view } = dragApp((doc) => void (doc.armed = false));
    app.pointer(view(), "press", {});
    app.pressKey("Escape");

    const findings = run(app, [RestoringRows], { trace: true });
    expect(listed(findings, "observed")).toContain(
      "trace.restoring-rows: held at each of 1 matching input(s)"
    );
    expect(listed(findings, "violated")).toEqual([]);
  });

  it("does not compare a restoring row with a gesture that already ended", () => {
    const { app, view } = dragApp(noop);
    app.pointer(view(), "press", {});
    app.pointer(view(), "release", {});
    // nothing was recorded on leaving the start state since the last return to it
    expect(statusOf(run(app, [RestoringRows], { trace: true }), "trace.restoring-rows")).toEqual([
      "unverified",
    ]);
  });

  it("reports a command that writes outside its list", () => {
    const doc = { armed: false, hidden: false };
    const Sneaky = tool({
      id    : "t1.sneaky",
      name  : "Sneaky",
      writes: [armed],
      run: (ctx: typeof doc) => {
        ctx.armed = true;
        ctx.hidden = true;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(armed, () => doc.armed);
        ux.state(hidden, () => doc.hidden);
        ux.toolbar().tool(Sneaky);
      })
    );
    app.click("a/cmd:t1.sneaky");

    const traceOnly = (findings: ReturnType<typeof run>) =>
      listed(findings, "violated").filter((line) => line.startsWith("trace."));
    expect(traceOnly(run(app, [DeclaredWrites, QuietRefusal], { trace: true }))).toEqual([
      "trace.declared-writes: t1.sneaky: t1.hidden changed",
    ]);

    // the mock host never runs a refused command, so the refused input is written by hand
    const refused = [{ ...app.trace[0], ran: false, refusal: "Never." }];
    const rules = rulesFor(app.model, "test", [QuietRefusal]);
    expect(traceOnly(check(app.model, rules, { trace: refused }))).toEqual([
      "trace.quiet-refusal: t1.armed, t1.hidden changed",
    ]);
  });

  it("decides nothing without a trace", () => {
    const { app } = dragApp(noop);
    const findings = run(app, [QuietPressTrace]);
    expect(listed(findings, "unverified")).toContain(
      "trace.quiet-press: a rule over recorded inputs is tested only when a trace is supplied"
    );
  });
});

describe("T2: a slot that a mode remembers", () => {
  const ModeType = enumOf("T2Mode", "paint", "shape");
  const ToolType = enumOf("T2Tool", "brush", "eraser", "rect", "ellipse");
  const mode = state("t2.mode", ModeType);
  const active = state("t2.tool", ToolType);

  interface Doc {
    mode: string;
    tool: string;
    remembered: Record<string, string>;
  }

  function modeApp(remembers: boolean, build: (ux: Parameters<Probe<Doc>["build"]>[0]) => void) {
    const doc: Doc = { mode: "paint", tool: "brush", remembered: { shape: "rect" } };
    const enter = (to: string, first: string) =>
      tool({
        id    : `t2.enter-${to}`,
        name  : to,
        writes: [mode, active],
        run: (ctx: Doc) => {
          ctx.remembered[ctx.mode] = ctx.tool;
          ctx.mode = to;
          ctx.tool = remembers ? (ctx.remembered[to] ?? first) : first;
        },
      });
    const pick = (name: string) =>
      tool({
        id: `t2.pick-${name}`,
        name,
        writes: [active],
        run   : (ctx: Doc) => void (ctx.tool = name),
      });
    const app = appOf(
      doc,
      new Probe<Doc>("a", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.state(active, () => doc.tool);
        ux.toolbar()
          .tool(enter("paint", "brush"))
          .tool(enter("shape", "rect"))
          .tool(pick("eraser"))
          .tool(pick("ellipse"));
        build(ux);
      })
    );
    return app;
  }

  // the rule as a literal record: no helper, no protocol and no code of the checker's
  const paintSlot: Rule = {
    kind : "trace",
    id   : "t2.slot-restored",
    why  : "test",
    at   : { before: not(eq(mode, "paint")), after: eq(mode, "paint") },
    keeps: { terms: [active] },
    since: { event: { before: eq(mode, "paint"), after: not(eq(mode, "paint")) }, state: "before" },
  };

  function roundTrip(app: ReturnType<typeof modeApp>) {
    app.click("a/cmd:t2.pick-eraser");
    app.click("a/cmd:t2.enter-shape");
    app.click("a/cmd:t2.pick-ellipse");
    app.click("a/cmd:t2.enter-paint");
  }

  it("observes an app that brings the tool back", () => {
    const app = modeApp(true, noop);
    roundTrip(app);
    expect(listed(run(app, [paintSlot], { trace: true }), "observed")).toContain(
      "t2.slot-restored: held at each of 1 matching input(s)"
    );
  });

  it("reports an app that forgets the tool", () => {
    const app = modeApp(false, noop);
    roundTrip(app);
    expect(listed(run(app, [paintSlot], { trace: true }), "violated")).toEqual([
      "t2.slot-restored: t2.tool changed since before input 1 (click a/cmd:t2.enter-shape)",
    ]);
  });

  it("says nothing about the first time a mode is entered", () => {
    const app = modeApp(false, noop);
    app.click("a/cmd:t2.enter-shape");
    expect(statusOf(run(app, [paintSlot], { trace: true }), "t2.slot-restored")).toEqual([
      "unverified",
    ]);
  });

  it("comes from a protocol claim, one rule for each mode", () => {
    const claim = (ux: Parameters<Probe<Doc>["build"]>[0]) =>
      void ux.implement(Mode, {
        types  : { mode: ModeType, slot: ToolType },
        state  : { mode, slot: active },
        actions: {},
      });
    const forgetful = modeApp(false, claim);
    roundTrip(forgetful);
    const findings = run(forgetful, [], { trace: true });
    expect(listed(findings, "violated")).toEqual([
      "Mode.slot-restored.paint@a: t2.tool changed since before input 1 (click a/cmd:t2.enter-shape)",
    ]);
    expect(statusOf(findings, "Mode.slot-restored.shape@a")).toEqual(["unverified"]);

    const good = modeApp(true, claim);
    roundTrip(good);
    good.click("a/cmd:t2.enter-shape");
    const kept = run(good, [], { trace: true });
    expect(statusOf(kept, "Mode.slot-restored.paint@a")).toEqual(["observed"]);
    expect(statusOf(kept, "Mode.slot-restored.shape@a")).toEqual(["observed"]);
  });

  it("prints each rule as one sentence", () => {
    const app = modeApp(true, noop);
    const text = rulesText(
      rulesFor(app.model, "t2", [
        QuietPressTrace,
        RestoringRows,
        DeclaredWrites,
        QuietRefusal,
        paintSlot,
      ])
    );
    expect(text.split("\n").filter((line) => line.includes("keep "))).toMatchInlineSnapshot(`
      [
        "rule trace.quiet-press: keep all state across a press step",
        "rule trace.restoring-rows: for each machine, keep all state at a restoring step of that machine as it was before the last step of that machine from start to away, until a step of that machine to start",
        "rule trace.declared-writes: for each command, keep all state but derived state and what the input's command declares it writes across an input that runs that command",
        "rule trace.quiet-refusal: keep all state across an input that runs nothing",
        "rule t2.slot-restored: keep t2.tool at an input from [not t2.mode = paint] to [t2.mode = paint] as it was before the last input from [t2.mode = paint] to [not t2.mode = paint]",
      ]
    `);
  });

  it("is kept by the move to touch, with a note when it names an event touch lacks", () => {
    const app = modeApp(true, noop);
    const escape: Rule = {
      kind : "trace",
      id   : "t2.escape-quiet",
      why  : "test",
      at   : { step: { on: "key:Escape" } },
      keeps: { terms: [mode] },
    };
    const { rules, log } = toTouch(rulesFor(app.model, "t2", [paintSlot, escape]), {
      minTarget     : 44,
      maxToolButtons: 6,
    });
    expect(rules.rules.filter((rule) => rule.kind === "trace").map((rule) => rule.id)).toEqual([
      "t2.slot-restored",
      "t2.escape-quiet",
    ]);
    const lines = transformText(log).split("\n");
    expect(lines.filter((line) => line.includes("t2."))).toMatchInlineSnapshot(`
      [
        "  t2.slot-restored: names no event that touch input lacks",
        "  t2.escape-quiet: speaks about key:Escape, which touch input does not send, so no trace can test it",
      ]
    `);
  });
});

describe("T3: what holds after an input", () => {
  const message = state("t3.message", enumOf("T3Message", "none", "refused"));

  // a held-out finding of the paint app's UX review: a refusal stays in the status line
  const fresh: Rule = {
    kind   : "trace",
    id     : "t3.fresh-status",
    why    : "test",
    at     : { command: "t3.go", ran: true },
    ensures: eq(message, "none"),
  };

  function statusApp(clears: boolean) {
    const doc = { message: "none" };
    // stands in for a refused command writing its reason to the status line
    const Fail = tool({
      id    : "t3.fail",
      name  : "Fail",
      writes: [message],
      run   : (ctx: typeof doc) => void (ctx.message = "refused"),
    });
    const Go = tool({
      id    : "t3.go",
      name  : "Go",
      writes: [message],
      run: (ctx: typeof doc) => {
        if (clears) {
          ctx.message = "none";
        }
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(message, () => doc.message);
        ux.toolbar().tool(Fail).tool(Go);
      })
    );
    app.click("a/cmd:t3.fail");
    app.click("a/cmd:t3.go");
    return app;
  }

  it("reports a message that outlives the refusal it reported", () => {
    const findings = run(statusApp(false), [fresh], { trace: true });
    expect(listed(findings, "violated")).toEqual([
      "t3.fresh-status: t3.message = none does not hold after it",
    ]);
  });

  it("observes an app that clears the message", () => {
    const app = statusApp(true);
    expect(statusOf(run(app, [fresh], { trace: true }), "t3.fresh-status")).toEqual(["observed"]);
    expect(rulesText(rulesFor(app.model, "t3", [fresh])).split("\n")).toContain(
      "rule t3.fresh-status: ensure [t3.message = none] after an input that runs t3.go"
    );
  });
});

describe("T4: a finding the form was not designed from", () => {
  const selected = state("t4.selected", bool);
  const depth = state("t4.undo-depth", num);

  // from the paint app's UX review: a selection click leaves an undo step
  const quietSelect: Rule = {
    kind : "trace",
    id   : "t4.select-leaves-no-step",
    why  : "test",
    at   : { command: "t4.select" },
    keeps: { terms: [depth] },
  };

  function undoApp(selectIsAStep: boolean) {
    const doc = { selected: false, depth: 0 };
    const Select = tool({
      id    : "t4.select",
      name  : "Select",
      writes: [selected, depth],
      run: (ctx: typeof doc) => {
        ctx.selected = true;
        ctx.depth += selectIsAStep ? 1 : 0;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(selected, () => doc.selected);
        ux.state(depth, () => doc.depth);
        ux.toolbar().tool(Select);
      })
    );
    app.click("a/cmd:t4.select");
    return app;
  }

  it("reports a selection that adds an undo step, and observes one that does not", () => {
    expect(listed(run(undoApp(true), [quietSelect], { trace: true }), "violated")).toEqual([
      "t4.select-leaves-no-step: t4.undo-depth changed",
    ]);
    expect(
      statusOf(run(undoApp(false), [quietSelect], { trace: true }), "t4.select-leaves-no-step")
    ).toEqual(["observed"]);
  });
});
