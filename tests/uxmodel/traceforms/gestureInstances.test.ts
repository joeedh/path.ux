// exclusive-gesture is decided for each instance's copy of a machine
import { describe, expect, it } from "vitest";

import { S } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { findings, line } from "./forms";

const PICK = "canvas.pick";

const owned = (state: TraceState, owners: Record<string, string>): TraceState => ({
  ...state,
  instances: state.instances!.map((r) => ({ ...r, owner: owners[r.id] })),
});

/** A's pick pressed on a shape, then a second pointer pressing the same shape in B. */
function twoPointers() {
  const made = makeSplitApp();
  made.doc.add("rect", "a");
  made.app.pointer(made.canvas.view, "press", { shape: "s1" });
  const app = made.app as App<unknown>;
  const pressA = app.trace.at(-1)!;
  const held = owned(pressA.after, { A: PICK, B: PICK });
  const pressB: TraceEvent = {
    ...pressA,
    instance: "B",
    step    : { ...pressA.step!, from: "idle", to: "pressed" },
    before  : owned(pressA.after, { A: PICK }),
    after   : held,
  };
  const releaseB = (command?: string): TraceEvent => ({
    ...pressB,
    input : pressB.input.replace("press", "release"),
    step  : { ...pressB.step!, from: "pressed", on: "release", row: 6, to: "idle" },
    before: held,
    after: {
      ...owned(pressA.after, { A: PICK }),
      values: new Map([
        ...pressA.after.values,
        ...(command === undefined ? [] : [[S.hasClipboard, true] as const]),
      ]),
    },
    ...(command === undefined ? {} : { command, ran: true }),
  });
  return { app, pressA, pressB, releaseB };
}

const gesture = (app: App<unknown>, trace: readonly TraceEvent[]) =>
  findings(app, trace)
    .filter((f) => f.rule === `exclusive-gesture:${PICK}`)
    .map(line);

describe("a gesture in each of two instances", () => {
  it("is honest: a press in B that steps only B's copy and changes nothing A sees", () => {
    const { app, pressA, pressB, releaseB } = twoPointers();
    expect(gesture(app, [pressA, pressB, releaseB()])).toEqual([
      `exclusive-gesture:${PICK} observed ${PICK}: 2 recorded gesture(s), and none of the 2 input(s) taken by anything else during them changed declared state`,
    ]);
  });

  it("is broken by B's release committing a command that writes shared state while A is held", () => {
    const { app, pressA, pressB, releaseB } = twoPointers();
    expect(gesture(app, [pressA, pressB, releaseB("diagram.copy")])).toEqual([
      `exclusive-gesture:${PICK} violated ${PICK}: input 2 (pointer release canvas/surface:view): machine ${PICK} took it, and the last step of ${PICK} in A before it (input 0) ended in pressed; it ran diagram.copy, which writes doc.hasClipboard, and doc.hasClipboard changed`,
    ]);
  });
});

describe("a change between two inputs during A's gesture", () => {
  /** A's press, then an input in `next` whose state before has `zoom` of `owner` changed. */
  function drifted(owner: string, next: string) {
    const made = makeSplitApp();
    made.doc.add("rect", "a");
    made.app.pointer(made.canvas.view, "press", { shape: "s1" });
    const app = made.app as App<unknown>;
    const pressA = app.trace.at(-1)!;
    const moved: TraceState = {
      ...pressA.after,
      instances: pressA.after.instances!.map((r) =>
        r.id === owner ? { ...r, values: new Map([...r.values, [V.zoom, "4"] as const]) } : r
      ),
    };
    const key: TraceEvent = {
      ...pressA,
      input   : "key Q",
      instance: next,
      takenBy : "nothing",
      step    : undefined,
      command : undefined,
      ran     : false,
      before  : moved,
      after   : moved,
    };
    return gesture(app, [pressA, key]).filter((l) => l.includes("before this input"));
  }

  it("is charged to A's copy where A's own zoom changed, whichever instance comes next", () => {
    // read as the next input sees the state: A's own zoom is plain in A, and marked in B
    expect(drifted("A", "A")).toEqual([
      `exclusive-gesture:${PICK} unverified ${PICK}: input 1 (key Q): view.zoom changed after input 0 (pointer press canvas/surface:view) and before this input, and the last step of ${PICK} in A before it (input 0) ended in pressed; the trace does not say what made the change`,
    ]);
    expect(drifted("A", "B")).toEqual([
      `exclusive-gesture:${PICK} unverified ${PICK}: input 1 (key Q): view.zoom@A changed after input 0 (pointer press canvas/surface:view) and before this input, and the last step of ${PICK} in A before it (input 0) ended in pressed; the trace does not say what made the change`,
    ]);
  });

  it("is not charged to A's copy where B's zoom changed, whichever instance comes next", () => {
    expect(drifted("B", "A")).toEqual([]);
    expect(drifted("B", "B")).toEqual([]);
  });
});
