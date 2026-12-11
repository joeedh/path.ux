// Step 4.5, question 36: a trace that marks the inputs whose work had not finished
import { describe, expect, it } from "vitest";
import { type Finding } from "../../../scripts/uxmodel/check";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, or, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

const Loaded = state("s.loaded", bool);
const Count = state("s.count", bool);

// a load that finishes later, and a key that writes nothing
function loadApp() {
  const doc = { loaded: false, count: false };
  const Load = tool({
    id          : "s.load",
    name        : "Load",
    writes      : [Loaded],
    asynchronous: true,
    run         : (ctx: typeof doc) => void (ctx.loaded = true),
  });
  const Look = tool({ id: "s.look", name: "Look", writes: [], run: () => {} });
  // declares no writes, and flips the count
  const Sneak = tool({
    id    : "s.sneak",
    name  : "Sneak",
    writes: [],
    run   : (ctx: typeof doc) => void (ctx.count = !ctx.count),
  });
  const app = appOf(
    doc,
    new Probe(
      "pane",
      [
        keymap("pane", [
          ["L", Load],
          ["K", Look],
          ["S", Sneak],
        ]),
      ],
      () => {}
    )
  );
  app.state(Loaded, () => doc.loaded).state(Count, () => doc.count);
  return { app, doc };
}

const loads: Rule = {
  kind   : "trace",
  id     : "s.load-loads",
  why    : "test",
  at     : { command: "s.load", ran: true },
  ensures: eq(Loaded, true),
};

const rules = [...houseRules, loads];

const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;
const violated = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);
const strip = (trace: readonly TraceEvent[]) =>
  trace.map(({ settled: _, waitingOn: __, ...event }) => event);

function session() {
  const { app } = loadApp();
  app.pressKey("L");
  app.settle();
  app.pressKey("K");
  return app;
}

describe("settling: the mock host marks an input whose tool finishes later", () => {
  it("records the wait on the input and on none after it settles", () => {
    const app = session();
    expect(app.trace.map((e) => e.settled)).toEqual([false, undefined]);
    expect(app.trace[0]!.waitingOn).toEqual([{ kind: "tool", command: "s.load" }]);
  });

  // the declared-change line below is the J82 fault, pinned in j82_late_write.test.ts: s.load is
  // declared to finish later, so a fix of J82 makes it unverified and changes this test too
  it("blames an honest app for its own load when the trace does not mark the wait", () => {
    const app = session();
    const out = run({ ...app, trace: strip(app.trace) } as typeof app, rules, { trace: true });
    expect(violated(out)).toEqual([
      "s.load-loads violated input 0 (key L): s.loaded = true does not hold after it",
      "conformance.declared-change violated state: before input 1 (key K): s.loaded changed outside any input",
    ]);
  });

  it("leaves the after-state of the unsettled input unverified, naming the tool", () => {
    const app = session();
    const out = run(app, rules, { trace: true });
    expect(violated(out)).toEqual([]);
    const waits = out.filter((f) => f.status === "unverified" && f.message.includes("s.load"));
    expect(waits.map((f) => f.rule).sort()).toEqual([
      "conformance.declared-change",
      "conformance.writes",
      "conformance.writes",
      "s.load-loads",
    ]);
    // the next input's before is read for dispatch, and the change across it is not attributed
    expect(
      waits.filter((f) => f.message.includes("the input before it, input 0 (key L),"))
    ).toHaveLength(2);
    expect(waits.every((f) => f.message.includes("the tool s.load, which was still running"))).toBe(
      true
    );
  });

  it("still reads the inputs after the gap", () => {
    const app = session();
    app.pressKey("S");
    const out = run(app, rules, { trace: true });
    expect(violated(out)).toEqual([
      "conformance.writes violated commands: input 2 (key S): s.sneak changed s.count, which it does not declare",
      "command-writes:s.sneak violated s.sneak: input 2 (key S): s.sneak changed s.count, which it does not declare",
    ]);
    expect(out.find((f) => f.rule === "conformance.keys")?.status).toBe("observed");
  });

  it("does not attribute the change across the input after an unsettled one", () => {
    const { app } = loadApp();
    app.pressKey("L");
    // the load lands during the next input, which the trace cannot tell from its own work
    app.pressKey("K");
    app.settle();
    const doc = app.ctx as { loaded: boolean };
    expect(doc.loaded).toBe(true);
    const out = run(app, rules, { trace: true });
    expect(violated(out)).toEqual([]);
    // the load is still running at the second input, so that input has not settled either
    expect(app.trace.map((e) => e.settled)).toEqual([false, false]);
    const across = out.filter((f) => f.message.includes("input 1 (key K) had not settled"));
    expect(across.length).toBeGreaterThan(0);
  });
});

describe("settling: states read one at a time", () => {
  // an invariant and a precondition, both broken in the state after the unsettled input only
  const same: Rule = {
    kind : "invariant",
    id   : "s.same",
    why  : "test",
    holds: or(eq(Count, false), eq(Loaded, true)),
  };
  function spoiled(mark: boolean): TraceEvent[] {
    const app = session();
    const [first, ...rest] = app.trace;
    const after = {
      ...first!.after,
      values : new Map([...first!.after.values, [Count, true]]),
      enabled: new Map([...first!.after.enabled, ["s.use", true]]),
    };
    const event = { ...first!, after };
    return [mark ? event : strip([event])[0]!, ...rest];
  }
  function useApp() {
    const made = loadApp();
    made.app.registerTool(
      tool({ id: "s.use", name: "Use", writes: [], requires: eq(Loaded, true), run: () => {} })
    );
    return made.app;
  }

  for (const mark of [false, true]) {
    it(`${mark ? "doubts" : "blames"} what breaks in the state after an input ${mark ? "marked" : "not marked"} unsettled`, () => {
      const app = useApp();
      const out = run({ ...app, trace: spoiled(mark) } as typeof app, [...rules, same], {
        trace: true,
      });
      const about = out.filter((f) => f.rule === "s.same" || f.rule === "conformance.requires");
      // marked, the invariant is not tested after the input nor before the next
      expect(about.map((f) => `${f.rule} ${f.status}`)).toEqual(
        mark
          ? ["s.same unverified", "s.same unverified", "conformance.requires unverified"]
          : ["s.same violated", "conformance.requires violated"]
      );
      if (mark) {
        const unnamed = about.filter((f) => !f.message.includes("input 0 (key L)"));
        expect(unnamed.map((f) => f.message)).toEqual([]);
      }
    });
  }
});

describe("settling: rules written as code", () => {
  // a rule that judges the state after the load, as code
  const custom = (accounts: boolean): Rule => ({
    kind : "custom",
    id   : "s.custom-load",
    why  : "test",
    text : "the load has loaded after it",
    reads: { terms: [Loaded] },
    ...(accounts ? { accountsForUnsettled: true } : {}),
    check: (_model, evidence) =>
      (evidence.trace ?? [])
        .filter((event) => event.command === "s.load")
        .map((event) => ({
          ok     : event.after.values.get(Loaded) === true,
          subject: "s.load",
          message: "loaded after the load",
          tier   : "trace" as const,
        })),
  });

  for (const accounts of [false, true]) {
    it(`${accounts ? "keeps" : "doubts"} a result of a rule that ${accounts ? "declares" : "does not declare"} it accounts for unsettled inputs`, () => {
      const app = session();
      const out = run(app, [custom(accounts)], { trace: true }).filter(
        (f) => f.rule === "s.custom-load"
      );
      expect(out.map((f) => f.status)).toEqual([accounts ? "violated" : "unverified"]);
      if (!accounts) {
        expect(out[0]!.message).toContain("does not declare `accountsForUnsettled`");
      }
    });
  }
});

describe("settling: what a rule written as code read", () => {
  // a rule that reads one side of one input, given by index
  const reading = (side: "before" | "after" | "none", index: number): Rule => ({
    kind : "custom",
    id   : `s.reads-${side}-${index}`,
    why  : "test",
    text : "reads one state",
    reads: { terms: [Loaded] },
    check: (_model, evidence) => {
      const event = evidence.trace?.[index];
      const value = side === "none" || event === undefined ? true : event[side].values.get(Loaded);
      return [
        { ok: value !== "x", subject: "s.load", message: "read", tier: "trace" as const },
        { ok: false, subject: "s.load", message: "from the model", tier: "static" as const },
      ];
    },
  });

  it("doubts only the results of a call that read a state still moving", () => {
    const app = session();
    const statuses = (rule: Rule) =>
      run(app, [rule], { trace: true })
        .filter((f) => f.rule === rule.id)
        .map((f) => f.status);
    // input 0 had not settled, so its after and the before of input 1 were moving
    expect(statuses(reading("after", 0))).toEqual(["unverified", "violated"]);
    expect(statuses(reading("before", 1))).toEqual(["unverified", "violated"]);
    expect(statuses(reading("before", 0))).toEqual(["observed", "violated"]);
    expect(statuses(reading("none", 0))).toEqual(["observed", "violated"]);
  });
});
