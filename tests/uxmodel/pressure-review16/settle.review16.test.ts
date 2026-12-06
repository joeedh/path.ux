// Review 16 probes: the settled mark and the trace's JSON form
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { traceFromJSON, traceToJSON, type TraceJSON } from "../../../scripts/uxmodel/json_trace";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { makeDiagramApp, S } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { Clipboard, Modal, Searchable } from "../../../scripts/uxmodel/mockapps/notes_protocols";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { session } from "../instances/session";
import { appOf, Probe } from "../probe";

// the reviewer's log of what each probe saw, kept as a no-op
const say = (...parts: unknown[]) => void parts;

const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;
const bad = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);

const code = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};

const Loaded = state("s.loaded", bool);
const Count = state("s.count", bool);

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
  const app = appOf(
    doc,
    new Probe(
      "pane",
      [
        keymap("pane", [
          ["L", Load],
          ["K", Look],
        ]),
      ],
      () => {}
    )
  );
  app.state(Loaded, () => doc.loaded).state(Count, () => doc.count);
  return { app: app as App<unknown>, doc };
}

const desk = (app: App<unknown>, extra: Rule[] = []) => {
  const r = rulesFor(app.model, "desktop", houseRules);
  return { ...r, rules: [...r.rules, ...extra] };
};

function readBack(app: App<unknown>, trace: readonly TraceEvent[]) {
  const schema = schemaFromJSON(
    JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON,
    code
  );
  const back = traceFromJSON(JSON.parse(JSON.stringify(traceToJSON(trace))) as TraceJSON, schema);
  return { schema, back };
}

describe("review16: settled mark", () => {
  it("(a) an input marked settled by its own work, while an earlier load still runs", () => {
    const { app } = loadApp();
    app.pressKey("L");
    app.pressKey("K");
    app.pressKey("K");
    // the host reads "settled" as "this input's own work finished": input 1 settled, and the
    // load lands during input 2
    const [l, k1, k2] = app.trace;
    const landed = new Map([...k2!.after.values].map(([t, v]) => [t, t === Loaded ? true : v]));
    const trace: TraceEvent[] = [
      l!,
      { ...k1!, settled: undefined, waitingOn: undefined },
      { ...k2!, settled: undefined, waitingOn: undefined, after: { ...k2!.after, values: landed } },
    ];
    const out = check(app.model, desk(app), { trace });
    say("(a)", bad(out).join(" | "));
    // corrected: settled means nothing any input started was still running, so this host, which
    // marks inputs 1 and 2 settled while the load runs, is dishonest, and the checker reads the
    // load landing in input 2 as what it was told: a write of Look's
    expect(bad(out)).toEqual([
      "conformance.writes violated commands: input 2 (key K): s.look changed s.loaded, which it does not declare",
      "command-writes:s.look violated s.look: input 2 (key K): s.look changed s.loaded, which it does not declare",
    ]);
  });

  it("every input unsettled: what is still observed", () => {
    const { app: made, doc } = makeDiagramApp();
    const app = made as App<unknown>;
    doc.add("rect", "a");
    session(app, 5, 120);
    const trace = app.trace.map((e): TraceEvent => ({
      ...e,
      settled  : false,
      waitingOn: [{ kind: "flush" }],
    }));
    const out = check(app.model, desk(app), { trace });
    say(
      "ALL-UNSETTLED observed:",
      out
        .filter((f) => f.tier === "trace" && f.status === "observed")
        .map(line)
        .join(" | ")
    );
    say("ALL-UNSETTLED violated:", bad(out).join(" | "));
    const live = check(app.model, desk(app), { trace: app.trace });
    say("LIVE violated:", bad(live).join(" | "));
  });

  it("an unsettled input with an empty waitingOn, in memory and through JSON", () => {
    const { app } = loadApp();
    app.pressKey("L");
    app.settle();
    app.pressKey("K");
    const trace = app.trace.map((e, i) => (i === 0 ? { ...e, waitingOn: [] } : e));
    const out = check(app.model, desk(app), { trace });
    say("EMPTY-WAIT", out.filter((f) => f.message.includes("does not name")).length);
    let error = "";
    try {
      readBack(app, trace);
    } catch (e) {
      error = String(e);
    }
    say("EMPTY-WAIT json:", error);
    // a trace held in memory that the checker reads, and whose own JSON form it refuses
    expect(error).toBe("");
  });

  it("a custom rule reading the after-state of an unsettled input", () => {
    const { app } = loadApp();
    app.pressKey("L");
    app.settle();
    const custom = {
      kind : "custom",
      id   : "s.custom-load",
      why  : "test",
      check: (_model: unknown, evidence: { trace?: readonly TraceEvent[] }) =>
        (evidence.trace ?? [])
          .filter((e) => e.command === "s.load")
          .map((e) => ({
            ok     : e.after.values.get(Loaded) === true,
            subject: "s.load",
            message: "loaded after load",
            tier   : "trace" as const,
          })),
    } as unknown as Rule;
    const out = check(app.model, desk(app, [custom]), { trace: app.trace });
    say(
      "CUSTOM",
      out
        .filter((f) => f.rule === "s.custom-load")
        .map(line)
        .join(" | ")
    );
    expect(out.filter((f) => f.rule === "s.custom-load").map((f) => f.status)).not.toContain(
      "violated"
    );
  });

  it("a stray write made by an input that also had not settled is never reported", () => {
    const doc = { loaded: false, count: false };
    const Load = tool({
      id          : "s.load",
      name        : "Load",
      writes      : [Loaded],
      asynchronous: true,
      run         : (ctx: typeof doc) => void (ctx.loaded = true),
    });
    // flips count at once and declares no write of it, then starts the load
    const Both = tool({
      id    : "s.both",
      name  : "Both",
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
            ["B", Both],
          ]),
        ],
        () => {}
      )
    ) as App<unknown>;
    app.state(Loaded, () => doc.loaded).state(Count, () => doc.count);
    app.pressKey("L");
    app.pressKey("B");
    app.settle();
    app.pressKey("L");
    app.settle();
    const out = check(app.model, desk(app), { trace: app.trace });
    say(
      "STRAY",
      out
        .filter((f) => f.rule.includes("writes"))
        .map(line)
        .join(" | ")
    );
    expect(
      out.filter((f) => f.rule === "command-writes:s.both").map((f) => f.status)
    ).not.toContain("observed");
  });
});

describe("review16: trace JSON", () => {
  const fresh = () => {
    const { app } = loadApp();
    app.pressKey("L");
    app.settle();
    app.pressKey("K");
    const { schema } = readBack(app, app.trace);
    return {
      app,
      schema,
      json: JSON.parse(JSON.stringify(traceToJSON(app.trace, { inline: true }))) as Record<
        string,
        unknown
      > & {
        events: Record<string, unknown>[];
      },
    };
  };
  const spoils: Record<string, (j: { events: Record<string, unknown>[] }) => void> = {
    "events not a list"             : (j) => ((j as Record<string, unknown>).events = 3),
    "event is a number": (j) => (j.events[0] = 7 as unknown as Record<string, unknown>),
    "before missing"                : (j) => delete j.events[0]!.before,
    "values not a list": (j) => ((j.events[0]!.before as Record<string, unknown>).values = {}),
    "enabled not a list": (j) => ((j.events[0]!.after as Record<string, unknown>).enabled = 1),
    "instance a number"             : (j) => (j.events[0]!.instance = 4),
    "settled a string"              : (j) => (j.events[1]!.settled = "yes"),
    "waitingOn not a list"          : (j) => (j.events[0]!.waitingOn = "tool"),
    "step row a float": (j) =>
      (j.events[0]!.step = { machine: "m", from: "a", on: "x", row: 0.5, to: "b" }),
    "notified not a list"           : (j) => (j.events[0]!.notified = "s.loaded"),
    "instances not a list": (j) => ((j.events[0]!.after as Record<string, unknown>).instances = 1),
    "instance record without values": (j) =>
      ((j.events[0]!.after as Record<string, unknown>).instances = [{ id: "A", scope: "pane" }]),
    "present entry with a bad id": (j) =>
      ((j.events[0]!.after as Record<string, unknown>).present = [{ id: 5, present: true }]),
    "facts not pairs"               : (j) => (j.events[0]!.facts = [[1, 2, 3]]),
    "deeply nested value": (j) => {
      let v: unknown = true;
      for (let i = 0; i < 20000; i++) {
        v = { list: [v] };
      }
      (j.events[0]!.after as { values: unknown[] }).values = [["s.loaded", v]];
    },
    "pending not a list": (j) => ((j.events[0]!.after as Record<string, unknown>).pending = "x"),
    "node of unknown scope": (j) =>
      ((j.events[0]!.after as Record<string, unknown>).present = [
        { id: { scope: "nowhere", kind: "cmd", subject: "s.load" }, present: true },
      ]),
  };
  for (const [name, spoil] of Object.entries(spoils)) {
    it(`one error, no crash: ${name}`, () => {
      const { schema, json } = fresh();
      spoil(json);
      let error: unknown;
      try {
        traceFromJSON(json as unknown as TraceJSON, schema);
      } catch (e) {
        error = e;
      }
      say(
        `JSON ${name}:`,
        error instanceof Error
          ? `${error.constructor.name}: ${error.message.slice(0, 200)}`
          : "NO ERROR"
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/malformed|expected uxmodel/);
    });
  }

  it("read-back equality for odd values: NaN, number and text refs, ordered sets", () => {
    const { app: made, doc } = makeDiagramApp();
    const app = made as App<unknown>;
    doc.add("rect", "a");
    doc.add("rect", "b");
    app.pressKey("ctrl+A");
    app.pressKey("Escape");
    // a ref held as a number and as text, a selection in another order, and NaN in a set
    const odd = (values: ReadonlyMap<unknown, unknown>, i: number) =>
      new Map(
        [...values].map(([t, v]) => [
          t,
          t === S.selection
            ? new Set(i === 0 ? [2, "s1"] : ["s1", 2])
            : t === S.shapes
              ? new Set(["s1", "s2", NaN])
              : v,
        ])
      );
    const trace = app.trace.map(
      (e, i): TraceEvent =>
        ({
          ...e,
          before: { ...e.before, values: odd(e.before.values, i) },
          after : { ...e.after, values: odd(e.after.values, i + 1) },
        }) as TraceEvent
    );
    const live = check(app.model, desk(app), { trace });
    const { schema, back } = readBack(app, trace);
    const read = check(schema.model, rulesFor(schema.model, "desktop", houseRules), {
      trace: back,
    });
    const strip = (fs: readonly Finding[]) => fs.map(line);
    say(
      "ODD live-vs-read differ:",
      strip(live)
        .filter((l, i) => strip(read)[i] !== l)
        .join(" | ")
    );
    expect(strip(read)).toEqual(strip(live));
  });

  it("read-back equality for the split app with an input naming no instance", () => {
    const { app: made } = makeSplitApp({ honest: false });
    const app = made as App<unknown>;
    session(app, 9, 80);
    const trace = app.trace.map(({ instance: _, ...e }, i) => (i % 3 === 0 ? e : app.trace[i]!));
    const live = check(app.model, desk(app), { trace, snapshot: app.snapshot() });
    const { schema, back } = readBack(app, trace);
    const read = check(schema.model, rulesFor(schema.model, "desktop", houseRules), {
      trace: back,
    });
    const liveT = check(app.model, desk(app), { trace });
    expect(read.map(line)).toEqual(liveT.map(line));
    void live;
  });
});
