import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../scripts/uxmodel/check";
import { machine, row } from "../../scripts/uxmodel/machine";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { num, setOf, str } from "../../scripts/uxmodel/types";
import { appOf, Probe } from "./probe";

const size = state("t.size", num);
const layers = state("t.layers", num);
const things = state("t.things", setOf(str));

const WRITES = [
  "conformance.declared-change",
  "conformance.writes",
  "command-writes",
  "handler-writes",
];

function make() {
  const ctx = { size: 1, layers: 1, things: new Set(["a"]) };
  const WithWrites = tool({ id: "t.with", name: "With", writes: [size], run: () => {} });
  const NoWrites = tool({ id: "t.without", name: "Without", run: () => {} });
  const app = appOf(
    ctx,
    new Probe<typeof ctx>("ed", [keymap("ed", [["G", WithWrites]])], (ux) => {
      ux.state(size, () => ctx.size)
        .state(layers, () => ctx.layers)
        .state(things, () => ctx.things);
      ux.toolbar().tool(WithWrites).tool(NoWrites);
    })
  );
  const model = app.model;
  for (const word of ["control", "field"]) {
    model.addNode({ scope: "ed", key: `${word}:writes`, roles: [], writes: [size] });
    model.addNode({ scope: "ed", key: `${word}:empty`, roles: [], writes: [] });
    model.addNode({ scope: "ed", key: `${word}:none`, roles: [] });
  }
  model.addFamily({ scope: "ed", pattern: "item:Thing/*", roles: [], members: things });
  model.addMachine(
    machine(
      "t.drag",
      "idle",
      [
        row("idle", "press", "held", { does: "arm" }),
        row("held", "release", "idle", { does: "drop" }),
        row("held", "move", "held"),
        row("idle", "key:Y", "idle", { command: "t.with" }),
      ],
      undefined,
      { arm: [size] }
    )
  );
  app.click("ed/cmd:t.with");
  const base = app.trace[0];
  const findings = (fields: Partial<TraceEvent>, changes: [Term, unknown][]) => {
    const event: TraceEvent = {
      ...base,
      input  : "click ed/x",
      command: undefined,
      ran    : false,
      ...fields,
      before: base.after,
      after : { ...base.after, values: new Map([...base.after.values, ...changes]) },
    };
    return check(model, rulesFor(model, "test", []), { trace: [base, event] })
      .filter((f) => WRITES.some((id) => f.rule.startsWith(id)))
      .filter((f) => f.status !== "observed" || f.rule === "conformance.declared-change")
      .filter((f) => !f.message.includes("input 0 (click"))
      .map((f) => `${f.status}: ${f.message}`);
  };
  return { findings };
}

const step = (row: number, from: string, on: string, to: string) => ({
  machine: "t.drag",
  from,
  on,
  row,
  to,
});

const CASES: [string, Partial<TraceEvent>][] = [
  ["command with writes", { command: "t.with", ran: true, takenBy: "control ed/cmd:t.with" }],
  [
    "command without writes",
    { command: "t.without", ran: true, takenBy: "control ed/cmd:t.without" },
  ],
  ["control with writes", { takenBy: "control ed/control:writes" }],
  ["control with writes []", { takenBy: "control ed/control:empty" }],
  ["control with no writes", { takenBy: "control ed/control:none" }],
  ["control the model lacks", { takenBy: "control ed/control:ghost" }],
  ["family member", { takenBy: "control ed/item:Thing/a" }],
  ["field with writes", { takenBy: "field ed/field:writes" }],
  ["field with writes []", { takenBy: "field ed/field:empty" }],
  ["field with no writes", { takenBy: "field ed/field:none" }],
  [
    "machine row with handler writes",
    { takenBy: "machine t.drag", ran: true, step: step(0, "idle", "press", "held") },
  ],
  [
    "machine handler with no writes",
    { takenBy: "machine t.drag", ran: true, step: step(1, "held", "release", "idle") },
  ],
  [
    "machine row with no handler",
    { takenBy: "machine t.drag", ran: true, step: step(2, "held", "move", "held") },
  ],
  [
    "machine row naming an unrecorded command",
    { takenBy: "machine t.drag", ran: true, step: step(3, "idle", "key:Y", "idle") },
  ],
  ["machine, unnamed row", { takenBy: "machine t.drag", ran: true }],
  ["machine, no row matched", { takenBy: "machine t.drag", ran: false }],
  ["keymap that ran", { takenBy: "keymap ed", ran: true }],
  ["keymap that did not run", { takenBy: "keymap ed", ran: false }],
  ["nothing", { takenBy: "nothing" }],
  ["focus", { takenBy: "focus" }],
  ["opener", { takenBy: "opener ed/control:none" }],
  ["raw", { takenBy: "raw window keydown" }],
  ["unknown", { takenBy: "unknown the listeners do not say" }],
  [
    "other",
    {
      input  : "other gesture t.drag 1",
      takenBy: "machine t.drag",
      ran    : true,
      step   : step(0, "idle", "press", "held"),
    },
  ],
];

const CHANGES: [string, [Term, unknown][]][] = [
  ["inside", [[size, 2]]],
  ["outside", [[layers, 2]]],
  ["none", []],
];

const EXPECTED: Record<string, Record<string, string[]>> = {
  "command with writes": {
    "inside" : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed outside what t.with declares, which conformance.writes and command-writes:t.with judge, so this check does not count the input",
      "violated: input 1 (click ed/x): t.with changed t.layers, which it does not declare",
      "violated: input 1 (click ed/x): t.with changed t.layers, which it does not declare",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "command without writes": {
    "inside": [
      "observed: no state changed undeclared in each of 1 recorded input(s)",
      "unverified: declares no writes, so what it changed in 1 recorded input(s) was not checked",
    ],
    "outside": [
      "observed: no state changed undeclared in each of 1 recorded input(s)",
      "unverified: declares no writes, so what it changed in 1 recorded input(s) was not checked",
    ],
    "none": [
      "observed: no state changed undeclared in each of 1 recorded input(s)",
      "unverified: declares no writes, so what it changed in 1 recorded input(s) was not checked",
    ],
  },
  "control with writes": {
    "inside" : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
    "outside": [
      "violated: input 1 (click ed/x): t.layers changed, and the control writes only t.size",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "control with writes []": {
    "inside" : ["violated: input 1 (click ed/x): t.size changed, and the control writes nothing"],
    "outside": ["violated: input 1 (click ed/x): t.layers changed, and the control writes nothing"],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "control with no writes": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the control ed/control:none declares no writes, so nothing says what it may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the control ed/control:none declares no writes, so nothing says what it may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "control the model lacks": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the model has no node ed/control:ghost, so nothing says what it may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the model has no node ed/control:ghost, so nothing says what it may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "family member": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the control ed/item:Thing/a is a member of the family ed/item:Thing/*, and a family declares no writes, so nothing says what it may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the control ed/item:Thing/a is a member of the family ed/item:Thing/*, and a family declares no writes, so nothing says what it may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "field with writes": {
    "inside" : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
    "outside": [
      "violated: input 1 (click ed/x): t.layers changed, and the field writes only t.size",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "field with writes []": {
    "inside" : ["violated: input 1 (click ed/x): t.size changed, and the field writes nothing"],
    "outside": ["violated: input 1 (click ed/x): t.layers changed, and the field writes nothing"],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "field with no writes": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the field ed/field:none declares no writes, so nothing says what it may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the field ed/field:none declares no writes, so nothing says what it may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "machine row with handler writes": {
    "inside" : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed outside what the handler arm of t.drag declares, which handler-writes:t.drag.arm judges, so this check does not count the input",
      "violated: input 1 (click ed/x): the handler arm of t.drag changed t.layers, which it does not declare",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "machine handler with no writes": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the handler drop of t.drag declares no writes",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the handler drop of t.drag declares no writes",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "machine row with no handler": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and row 2 of t.drag has no handler",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and row 2 of t.drag has no handler",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "machine row naming an unrecorded command": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and row 3 of t.drag names the command t.with, which the input does not record",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and row 3 of t.drag names the command t.with, which the input does not record",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "machine, unnamed row": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the trace does not name the row of t.drag that ran",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the trace does not name the row of t.drag that ran",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "machine, no row matched": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and no row of t.drag matched the input",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and no row of t.drag matched the input",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "keymap that ran": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and nothing of the model declares what keymap ed may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and nothing of the model declares what keymap ed may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "keymap that did not run": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and nothing of the model declares what keymap ed may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and nothing of the model declares what keymap ed may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "nothing": {
    "inside" : ["violated: input 1 (click ed/x): t.size changed though nothing declared took it"],
    "outside": ["violated: input 1 (click ed/x): t.layers changed though nothing declared took it"],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "focus": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and nothing of the model declares what focus may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and nothing of the model declares what focus may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "opener": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and nothing of the model declares what opener ed/control:none may change",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and nothing of the model declares what opener ed/control:none may change",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "raw": {
    "inside" : ["unverified: input 1 (click ed/x): t.size changed in code the model cannot read"],
    "outside": ["unverified: input 1 (click ed/x): t.layers changed in code the model cannot read"],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "unknown": {
    "inside": [
      "unverified: input 1 (click ed/x): t.size changed, and the trace does not say what took it: the listeners do not say",
    ],
    "outside": [
      "unverified: input 1 (click ed/x): t.layers changed, and the trace does not say what took it: the listeners do not say",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
  "other": {
    "inside": [
      "unverified: input 1 (other gesture t.drag 1): t.size changed in an input the language has no word for, so no declaration of the model could have covered it",
    ],
    "outside": [
      "unverified: input 1 (other gesture t.drag 1): t.layers changed in an input the language has no word for, so no declaration of the model could have covered it",
      "unverified: input 1 (other gesture t.drag 1): t.layers changed outside what the handler arm of t.drag declares, which handler-writes:t.drag.arm judges, so this check does not count the input",
      "violated: input 1 (other gesture t.drag 1): the handler arm of t.drag changed t.layers, which it does not declare",
    ],
    "none"   : ["observed: no state changed undeclared in each of 1 recorded input(s)"],
  },
};

describe("conformance.declared-change and the writes checks, for each taker", () => {
  for (const [name, fields] of CASES) {
    for (const [change, values] of CHANGES) {
      it(`${name}, change ${change}`, () => {
        expect(make().findings(fields, values)).toEqual(EXPECTED[name][change]);
      });
    }
  }
});
