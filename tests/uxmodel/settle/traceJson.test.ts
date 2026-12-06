// Step 4.5, part 3: a trace's JSON form, read back with the same findings
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SchemaJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { traceFromJSON, traceToJSON, type TraceJSON } from "../../../scripts/uxmodel/json_trace";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { makeTouchDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram_touch";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../../scripts/uxmodel/mockapps/notes";
import { Clipboard, Modal, Searchable } from "../../../scripts/uxmodel/mockapps/notes_protocols";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { session } from "../instances/session";
import { appOf, Probe } from "../probe";

const code = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};

// an app whose load finishes later, so that its trace marks an input that had not settled
function loadApp(): App<unknown> {
  const Loaded = state("s.loaded", bool);
  const doc = { loaded: false };
  const Load = tool({
    id          : "s.load",
    name        : "Load",
    writes      : [Loaded],
    asynchronous: true,
    run         : (ctx: typeof doc) => void (ctx.loaded = true),
  });
  const app = appOf(doc, new Probe("pane", [keymap("pane", [["L", Load]])], () => {}));
  app.state(Loaded, () => doc.loaded);
  app.pressKey("L");
  app.pressKey("L");
  app.settle();
  app.pressKey("A");
  return app as App<unknown>;
}

const apps: Record<string, () => App<unknown>> = {
  diagram: () => makeDiagramApp().app as App<unknown>,
  notes  : () => makeNotesApp().app as App<unknown>,
  touch  : () => makeTouchDiagramApp().app as App<unknown>,
  split  : () => makeSplitApp().app as App<unknown>,
  unsplit: () => makeSplitApp({ honest: false }).app as App<unknown>,
};

function readBack(app: App<unknown>) {
  const schema = schemaFromJSON(
    JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON,
    code
  );
  const trace = traceFromJSON(
    JSON.parse(JSON.stringify(traceToJSON(app.trace))) as TraceJSON,
    schema
  );
  const snapshot = snapshotFromJSON(
    JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))) as SnapshotJSON,
    schema
  );
  return { schema, trace, snapshot };
}

function same(app: App<unknown>) {
  const { schema, trace, snapshot } = readBack(app);
  const expected = check(app.model, rulesFor(app.model, "desktop", houseRules), {
    trace   : app.trace,
    snapshot: app.snapshot(),
  });
  const read = check(schema.model, rulesFor(schema.model, "desktop", houseRules), {
    trace,
    snapshot,
  });
  expect(expected.some((f) => f.tier === "trace")).toBe(true);
  expect(read).toEqual(expected);
  return expected;
}

describe("the JSON form of a trace", () => {
  for (const [name, make] of Object.entries(apps)) {
    for (const seed of [3, 17, 41]) {
      it(`reads back a session of the ${name} app with the same findings, seed ${seed}`, () => {
        const app = make();
        session(app, seed, 60);
        same(app);
      });
    }
  }

  it("reads back a trace that marks an input that had not settled", () => {
    const app = loadApp();
    const json = traceToJSON(app.trace);
    expect(json.events.map((e) => e.settled)).toEqual([false, false, true]);
    expect(json.events[0]!.waitingOn).toEqual([{ kind: "tool", command: "s.load" }]);
    const out = same(app);
    expect(out.some((f) => f.message.includes("the tool s.load, which was still running"))).toBe(
      true
    );
  });

  it("reads back pending answers, instances and the instance of each input", () => {
    const app = makeSplitApp().app as App<unknown>;
    app.pressKey("=");
    const json = JSON.parse(JSON.stringify(traceToJSON(app.trace, { inline: true }))) as TraceJSON;
    const loose = json as unknown as {
      events: { before: { enabled: [string, boolean][]; pending?: string[] } }[];
    };
    const before = loose.events[0]!.before;
    before.enabled = before.enabled.filter(([id]) => id !== "diagram.paste");
    before.pending = ["diagram.paste"];
    const { schema } = readBack(app);
    const [event] = traceFromJSON(json, schema);
    expect(event!.instance).toBe("A");
    expect([...event!.before.pending!]).toEqual(["diagram.paste"]);
    expect(event!.after.instances?.map((s) => s.id)).toEqual(["A", "B"]);
    expect(traceToJSON([event!], { inline: true })).toEqual({ ...json, events: [json.events[0]] });
  });
});

describe("a trace's malformed JSON form", () => {
  // the parsed form, open to change
  interface Loose {
    events: Record<string, unknown>[];
  }
  const app = loadApp();
  const { schema } = readBack(app);
  const fresh = () => JSON.parse(JSON.stringify(traceToJSON(app.trace, { inline: true }))) as Loose;
  const cases: Record<string, [(json: Loose) => void, string]> = {
    "an input that does not say whether it settled": [
      (json) => delete json.events[2]!.settled,
      "events[2].settled: expected whether the input had settled",
    ],
    "an unsettled input with no list of what it waited on": [
      (json) => delete json.events[0]!.waitingOn,
      "events[0].waitingOn: expected a list of what the input that had not settled was waiting on",
    ],
    "a settled input that names what it waited on": [
      (json) => (json.events[2]!.waitingOn = [{ kind: "flush" }]),
      "events[2].waitingOn: names what a settled input waited on",
    ],
    "a wait on an undeclared tool": [
      (json) => (json.events[0]!.waitingOn = [{ kind: "tool", command: "nope" }]),
      'events[0].waitingOn[0]: names "nope"',
    ],
    "a wait of no known kind": [
      (json) => (json.events[0]!.waitingOn = [{ kind: "nap" }]),
      "events[0].waitingOn[0]: expected one of",
    ],
    "a pending command whose answer is recorded": [
      (json) => ((json.events[0]!.before as Record<string, unknown>).pending = ["s.load"]),
      "lists s.load as pending, and the state records its answer",
    ],
    "an undeclared path in a state": [
      (json) => ((json.events[0]!.after as { values: unknown[] }).values = [["s.nope", true]]),
      "records s.nope, which the model does not declare",
    ],
    "an input that names an instance no state lists": [
      (json) => (json.events[0]!.instance = "Z"),
      "names the instance Z, which neither of its states lists",
    ],
    "a step of an undeclared machine": [
      (json) => (json.events[0]!.step = { machine: "m", from: "a", on: "press", row: 0, to: "a" }),
      "names the machine m, which the model does not declare",
    ],
  };
  for (const [name, [spoil, why]] of Object.entries(cases)) {
    it(`refuses ${name}`, () => {
      const json = fresh();
      spoil(json);
      expect(() => traceFromJSON(json as unknown as TraceJSON, schema)).toThrow(why);
    });
  }

  it("refuses a form of another kind", () => {
    expect(() => traceFromJSON({} as TraceJSON, schema)).toThrow("expected uxmodel.trace");
  });

  it("refuses a value of an instance's term outside the instance", () => {
    const split = makeSplitApp().app as App<unknown>;
    split.pressKey("=");
    const read = readBack(split).schema;
    const json = JSON.parse(JSON.stringify(traceToJSON(split.trace, { inline: true }))) as Loose;
    (json.events[0]!.after as { values: unknown[] }).values.push(["view.zoom", "1"]);
    expect(() => traceFromJSON(json as unknown as TraceJSON, read)).toThrow(
      "belongs to an instance of canvas"
    );
  });
});

describe("a trace's JSON form: review 16", () => {
  it("reads back an unsettled input whose host did not say what it waited on", () => {
    const app = loadApp();
    const trace = app.trace.map((event) =>
      event.settled === false ? { ...event, waitingOn: undefined } : event
    );
    const json = traceToJSON(trace, { inline: true });
    expect(json.events[0]!.waitingOn).toEqual([]);
    const { schema } = readBack(app);
    const back = traceFromJSON(JSON.parse(JSON.stringify(json)) as TraceJSON, schema);
    expect(back[0]!.settled).toBe(false);
    const out = check(schema.model, rulesFor(schema.model, "desktop", houseRules), {
      trace: back,
    });
    expect(out.some((f) => f.message.includes("something the trace does not name"))).toBe(true);
  });

  it("refuses a value nested past the stated depth with one formatted error", () => {
    const app = loadApp();
    const { schema } = readBack(app);
    let value: unknown = true;
    for (let i = 0; i < 20000; i++) {
      value = { list: [value] };
    }
    const json = JSON.parse(JSON.stringify(traceToJSON(app.trace, { inline: true }))) as {
      events: { after: { values: unknown[] } }[];
    };
    json.events[0]!.after.values = [["s.loaded", value]];
    expect(() => traceFromJSON(json as unknown as TraceJSON, schema)).toThrow(
      "the value nests deeper than 1000 levels"
    );
  });
});
