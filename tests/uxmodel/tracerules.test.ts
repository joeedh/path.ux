import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../scripts/uxmodel/check";
import { rulesText, schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { schemaProblems } from "../../scripts/uxmodel/json_check";
import {
  DeclaredWrites,
  Mode,
  QuietPressTrace,
  QuietRefusal,
  RestoringRows,
} from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { makeSplitApp, V } from "../../scripts/uxmodel/mockapps/diagram_split";
import { tool, type App } from "../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../scripts/uxmodel/model";
import { always, eq, fact, not, state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { eventPatternText } from "../../scripts/uxmodel/trace_rules";
import { toTouch, transformText } from "../../scripts/uxmodel/transform";
import { bool, enumOf, num } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";
import { code } from "./traceforms/forms";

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
      "conformance.machines: input 1 (key Escape): t1.drag cancelled, and t1.armed is not as before input 0 (pointer press a/surface:view), the last step of that copy from idle",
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

  it("does not judge a restoring row when the trace missed the start of its gesture", () => {
    const { app, view } = dragApp(noop);
    app.pointer(view(), "press", {});
    app.pressKey("Escape");
    // a recording that began in the middle of the gesture holds the cancel and not the press
    const rules = rulesFor(app.model, "test", [RestoringRows]);
    const findings = check(app.model, rules, { trace: app.trace.slice(1) });
    expect(
      listed(findings, "unverified").filter((line) => line.startsWith("trace.restoring-rows"))
    ).toEqual([
      "trace.restoring-rows: no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with",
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
      'trace.quiet-refusal: t1.sneaky refused it ("Never."), and t1.armed, t1.hidden changed',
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
    const shapeSlot: Rule = {
      kind : "trace",
      id   : "t2.shape-slot",
      why  : "test",
      at   : { before: not(eq(mode, "shape")), after: eq(mode, "shape") },
      keeps: { terms: [active] },
      since: {
        event: { before: eq(mode, "shape"), after: not(eq(mode, "shape")) },
        state: "before",
      },
    };
    expect(listed(run(app, [shapeSlot], { trace: true }), "unverified")).toContain(
      "t2.shape-slot: no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with"
    );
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
        "rule trace.declared-writes: for each command, keep all state but derived state and what the input's command declares it writes across an input that reaches that command",
        "rule trace.quiet-refusal: keep all state across an input that a command refuses or nothing takes",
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

describe("T5: faults a review found in the evaluator", () => {
  const x = state("t5.x", bool);
  const y = state("t5.y", bool);

  function app5(...clicks: string[]) {
    const doc = { x: false };
    const Set = tool({
      id    : "t5.set",
      name  : "Set",
      writes: [x],
      run   : (ctx: typeof doc) => void (ctx.x = true),
    });
    const Idle = tool({ id: "t5.idle", name: "Idle", writes: [], run: noop });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(x, () => doc.x);
        ux.toolbar().tool(Set).tool(Idle);
      })
    );
    for (const name of clicks) {
      app.click(`a/cmd:t5.${name}`);
    }
    return app;
  }
  const of = (app: ReturnType<typeof app5>, rule: Rule) =>
    run(app, [rule], { trace: true })
      .filter((finding) => finding.rule === rule.id)
      .map((finding) => `${finding.status}: ${finding.message}`);

  it("checks a rule that names its command once, whatever `each` says", () => {
    const rule: Rule = {
      kind : "trace",
      id   : "t5.once",
      why  : "test",
      each : "command",
      at   : { command: "t5.set" },
      keeps: { terms: [x] },
    };
    expect(of(app5("set"), rule)).toEqual(["violated: t5.set: t5.x changed"]);
  });

  it("checks a rule that names its machine once, whatever `each` says", () => {
    const doc = { x: false };
    const One = machine("t5.one", "idle", [
      row("idle", "press", "held", { does: "arm" }),
      row("held", "release", "idle"),
    ]);
    const Two = machine("t5.two", "idle", [
      row("idle", "press", "held"),
      row("held", "release", "idle"),
    ]);
    let first = "";
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(x, () => doc.x);
        first = ux.surface<{ on?: string }>("one", {
          facts,
          machines: [[One, { arm: () => void (doc.x = true) }]],
        });
        ux.surface<{ on?: string }>("two", { facts, machines: [[Two, {}]] });
      })
    );
    app.pointer(first, "press", {});
    const rule: Rule = {
      kind : "trace",
      id   : "t5.one-press",
      why  : "test",
      each : "machine",
      at   : { step: { machine: "t5.one", on: "press" } },
      keeps: { all: true },
    };
    const findings = run(app, [rule], { trace: true }).filter((f) => f.rule === rule.id);
    expect(findings.map((f) => `${f.status}: ${f.message}`)).toEqual([
      "violated: t5.one: t5.x changed",
    ]);
  });

  it("does not compare an input with a mark taken after that same input", () => {
    const rule: Rule = {
      kind : "trace",
      id   : "t5.after-mark",
      why  : "test",
      at   : { command: "t5.set" },
      keeps: { terms: [x] },
      since: { event: {}, state: "after" },
    };
    expect(of(app5("set"), rule)).toEqual([
      "unverified: no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with",
    ]);
    expect(of(app5("idle", "set"), rule)).toEqual([
      "violated: t5.x changed since after input 0 (click a/cmd:t5.idle)",
    ]);
  });

  it("is not observed on what it ensures alone while what it keeps was never compared", () => {
    const rule: Rule = {
      kind   : "trace",
      id     : "t5.half",
      why    : "test",
      at     : { command: "t5.set" },
      keeps  : { terms: [x] },
      since  : { event: { command: "t5.idle" }, state: "before" },
      ensures: always,
    };
    expect(of(app5("set"), rule)).toEqual([
      "unverified: no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with",
    ]);
  });

  it("is not observed for a term the trace holds no value for", () => {
    const rule: Rule = {
      kind : "trace",
      id   : "t5.unbound",
      why  : "test",
      at   : { command: "t5.set" },
      keeps: { terms: [y] },
    };
    expect(of(app5("set"), rule)).toEqual([
      "unverified: no recorded input was compared, so the trace does not test it; the trace records no value for t5.y",
    ]);
  });

  it("prints whether the input ran, since the evaluator tests it", () => {
    expect(
      [
        { step: { on: "press" }, ran: false },
        { command: "X" },
        { command: "X", ran: true },
        { command: "X", ran: false },
        { ran: true },
        { step: { on: "press" }, command: "X", ran: false },
      ].map(eventPatternText)
    ).toEqual([
      "a press step that runs nothing",
      "an input that reaches X",
      "an input that runs X",
      "an input that X refuses",
      "an input that runs something",
      "a press step that X refuses",
    ]);
  });
});

describe("T6: an input the command refused", () => {
  const armed = state("t6.armed", bool);
  const hidden = state("t6.hidden", bool);
  const lastRefusal = state("t6.lastRefusal", enumOf("T6Reason", "", "no"));
  const hasRefusal = state("t6.hasRefusal", bool);

  /** A command `c` that declares `writes`, run once; each case rewrites its record as refused. */
  function refusingApp(writes: Term[] | undefined, refusalWrites: Term[] = [lastRefusal]) {
    const doc = { armed: false, hidden: false, lastRefusal: "" };
    const C = tool({ id: "t6.c", name: "C", writes, run: () => void (doc.armed = true) });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(armed, () => doc.armed);
        ux.state(hidden, () => doc.hidden);
        ux.state(lastRefusal, () => doc.lastRefusal);
        ux.toolbar().tool(C);
      })
    );
    app.derive(hasRefusal, not(eq(lastRefusal, "")));
    app.refusalWrites(refusalWrites);
    app.click("a/cmd:t6.c");
    const ran = app.trace[0];
    const before = ran.before;
    /** The input as refused, with `changes` across it. */
    const refused = (changes: [Term, unknown][]) => [
      {
        ...ran,
        ran    : false,
        refusal: "no",
        after  : { ...before, values: new Map([...before.values, ...changes]) },
      },
    ];
    return { app, ran, before, refused };
  }
  const violated = (app: ReturnType<typeof refusingApp>["app"], trace: unknown[], rules: Rule[]) =>
    listed(
      check(app.model, rulesFor(app.model, "test", rules), {
        trace: trace as typeof app.trace,
      }),
      "violated"
    );

  it("lets a refusal change what the model says a refusal writes", () => {
    const { app, refused } = refusingApp([]);
    // the app reports the refusal in a term, and a derived term follows it
    const trace = refused([
      [lastRefusal, "no"],
      [hasRefusal, true],
    ]);
    expect(violated(app, trace, [DeclaredWrites, QuietRefusal])).toEqual([]);
  });

  it("holds a refused input to the command's writes and the refusal writes", () => {
    const { app, refused } = refusingApp([armed]);
    expect(violated(app, refused([[hidden, true]]), [DeclaredWrites])).toEqual([
      'trace.declared-writes: t6.c refused it ("no"), and t6.hidden changed',
      `conformance.writes: input 0 (click a/cmd:t6.c): t6.c refused it ("no"), and t6.hidden changed, which neither t6.c's writes nor the model's refusal writes declare`,
      `command-writes:t6.c: input 0 (click a/cmd:t6.c): t6.c refused it ("no"), and t6.hidden changed, which neither t6.c's writes nor the model's refusal writes declare`,
    ]);
  });

  it("does not let a command's own writes change across its refusal", () => {
    const { app, refused } = refusingApp([armed]);
    expect(violated(app, refused([[armed, true]]), [QuietRefusal])).toEqual([
      'trace.quiet-refusal: t6.c refused it ("no"), and t6.armed changed',
    ]);
  });

  it("lists the refusal writes for nothing but a refused input", () => {
    const { app, ran, before } = refusingApp([armed]);
    const ranAndReported = {
      ...ran,
      after: {
        ...before,
        values: new Map<Term, unknown>([...before.values, [lastRefusal, "no"], [hasRefusal, true]]),
      },
    };
    expect(violated(app, [ranAndReported], [DeclaredWrites])).toEqual([
      "trace.declared-writes: t6.c: t6.lastRefusal changed",
      "conformance.writes: input 0 (click a/cmd:t6.c): t6.c changed t6.lastRefusal, which it does not declare",
      "command-writes:t6.c: input 0 (click a/cmd:t6.c): t6.c changed t6.lastRefusal, which it does not declare",
    ]);
  });

  it("leaves an input whose tool was still running a doubt", () => {
    const { app, ran, before } = refusingApp([armed]);
    const running = {
      ...ran,
      ran      : false,
      settled  : false,
      waitingOn: [{ kind: "tool" as const, command: "t6.c" }],
      after    : { ...before, values: new Map([...before.values, [lastRefusal, "no"] as const]) },
    };
    const found = check(app.model, rulesFor(app.model, "test", [QuietRefusal]), {
      trace: [running],
    });
    expect(listed(found, "violated").filter((l) => l.startsWith("trace.quiet"))).toEqual([]);
    expect(listed(found, "unverified").filter((l) => l.startsWith("trace.quiet"))).toEqual([
      "trace.quiet-refusal: not compared, because the tool t6.c was still running when the input was recorded, so whether it ran is not said",
    ]);
  });

  it("carries the list through the JSON form, and reports a term the model lacks", () => {
    const stray = state("t6.stray", bool);
    const { app } = refusingApp([armed], [lastRefusal, stray]);
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    expect(json.refusalWrites).toEqual(["t6.lastRefusal", "t6.stray"]);
    expect(schemaProblems(json as never)).toEqual([]);
    const read = schemaFromJSON(json, { protocols: [], terms: [] });
    expect(read.model.refusalWrites.map((term) => term.path)).toEqual(json.refusalWrites);
    expect(schemaText(read.model)).toContain("refusal writes t6.lastRefusal, t6.stray");
    for (const model of [app.model, read.model]) {
      expect(
        listed(check(model, rulesFor(model, "test", [])), "violated").filter((l) =>
          l.includes("refusal writes")
        )
      ).toEqual(["well-formed: the refusal writes name t6.stray, which the model does not have"]);
    }
    expect(schemaProblems({ ...json, refusalWrites: ["t6.none"] } as never).join(" ")).toMatch(
      /refusalWrites\[0\]/
    );
  });
});

describe("T7: a rule that leaves out named terms", () => {
  const armed = state("t7.armed", bool);
  const hidden = state("t7.hidden", bool);
  const lastRefusal = state("t7.lastRefusal", enumOf("T7Reason", "", "no"));
  const hasRefusal = state("t7.hasRefusal", bool);

  /** A rule over inputs that run nothing, as `QuietRefusal` is, leaving out `except`. */
  const leaving = (except: readonly Term[]): Rule => ({
    kind : "trace",
    id   : "t7.quiet-but",
    why  : "test",
    at   : { ran: false },
    keeps: { all: true, except },
  });

  function refusingApp() {
    const doc = { armed: false, hidden: false, lastRefusal: "" };
    const C = tool({ id: "t7.c", name: "C", writes: [armed], run: () => void (doc.armed = true) });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(armed, () => doc.armed);
        ux.state(hidden, () => doc.hidden);
        ux.state(lastRefusal, () => doc.lastRefusal);
        ux.toolbar().tool(C);
      })
    );
    app.derive(hasRefusal, not(eq(lastRefusal, "")));
    app.click("a/cmd:t7.c");
    const ran = app.trace[0];
    const across = (changes: [Term, unknown][], refused = true) => [
      {
        ...ran,
        ...(refused ? { ran: false, refusal: "no" } : {}),
        after: { ...ran.before, values: new Map([...ran.before.values, ...changes]) },
      },
    ];
    return { app, across };
  }
  const found = (app: ReturnType<typeof refusingApp>["app"], trace: unknown[], rule: Rule) =>
    check(app.model, rulesFor(app.model, "test", [rule]), { trace: trace as typeof app.trace })
      .filter((f) => f.rule === rule.id)
      .map((f) => `${f.status}: ${f.message}`);

  it("leaves out the terms it names, and what is derived from them", () => {
    const { app, across } = refusingApp();
    const changes: [Term, unknown][] = [
      [lastRefusal, "no"],
      [hasRefusal, true],
    ];
    expect(found(app, across(changes), leaving([lastRefusal]))).toEqual([
      "observed: held at each of 1 matching input(s)",
    ]);
    expect(found(app, across(changes), leaving([]))).toEqual([
      'violated: t7.c refused it ("no"), and t7.lastRefusal, t7.hasRefusal changed',
    ]);
  });

  it("reports any other term that changes, and names that term only", () => {
    const { app, across } = refusingApp();
    const changes: [Term, unknown][] = [
      [lastRefusal, "no"],
      [hasRefusal, true],
      [hidden, true],
    ];
    expect(found(app, across(changes), leaving([lastRefusal]))).toEqual([
      'violated: t7.c refused it ("no"), and t7.hidden changed',
    ]);
  });

  it("works the same on a rule over inputs that ran", () => {
    const { app, across } = refusingApp();
    const rule: Rule = {
      kind : "trace",
      id   : "t7.ran-quietly",
      why  : "test",
      at   : { ran: true },
      keeps: { all: true, except: [armed] },
    };
    expect(found(app, across([[armed, true]], false), rule)).toEqual([
      "observed: held at each of 1 matching input(s)",
    ]);
    const both: [Term, unknown][] = [
      [armed, true],
      [hidden, true],
    ];
    expect(found(app, across(both, false), rule)).toEqual(["violated: t7.hidden changed"]);
    expect(rulesText(rulesFor(app.model, "t7", [rule])).split("\n")).toContain(
      "rule t7.ran-quietly: keep all state but t7.armed across an input that runs something"
    );
  });

  it("leaves out an instanced term in the input's own instance only", () => {
    const made = makeSplitApp();
    made.app.pressKey("=");
    const app = made.app as App<unknown>;
    const zoom = app.trace[0];
    expect(zoom.instance).toBe("A");
    const refused = { ...zoom, ran: false, refusal: "no" };
    const rule = leaving([V.zoom]);
    const of = (trace: TraceEvent[]) =>
      check(app.model, rulesFor(app.model, "test", [rule]), { trace })
        .filter((f) => f.rule === rule.id)
        .map((f) => `${f.status}: ${f.message}`);
    // A's own zoom changed across A's input
    expect(of([refused]).map((l) => l.split(":")[0])).toEqual(["observed"]);
    // B's copy of the zoom is still kept
    const otherCopy = {
      ...refused,
      after: {
        ...zoom.before,
        instances: zoom.before.instances!.map((r) =>
          r.id === "B" ? { ...r, values: new Map([...r.values, [V.zoom, "4"] as const]) } : r
        ),
      },
    };
    expect(of([otherCopy])).toEqual([
      `violated: ${zoom.command} refused it ("no"), and view.zoom@B changed`,
    ]);
  });

  it("is carried by the JSON form, and a term the model does not have is a model problem", () => {
    const { app } = refusingApp();
    app.model.guarantees.push(leaving([lastRefusal]));
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    const read = schemaFromJSON(json, code).model;
    const back = read.guarantees.at(-1);
    expect(back?.kind === "trace" && back.keeps).toEqual({
      all   : true,
      except: [read.terms.get("t7.lastRefusal")],
    });
    const stray = state("t7.nowhere", bool);
    const problems = check(app.model, rulesFor(app.model, "test", [leaving([stray])]), {})
      .filter((f) => f.rule === "well-formed" && f.status === "violated")
      .map((f) => f.message);
    expect(problems).toContain(
      "the rule t7.quiet-but leaves out t7.nowhere, which the model does not have"
    );
    const guarantees = json.guarantees as unknown as { keeps?: { except?: string[] } }[];
    guarantees.at(-1)!.keeps!.except = ["t7.nowhere"];
    expect(schemaProblems(json as never).join(" ")).toMatch(/keeps\.except\[0\]/);
  });
});
