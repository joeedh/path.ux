// A machine of an instanced scope holds the input of one instance, named on that instance's record
import { describe, expect, it } from "vitest";

import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { findings, jsonProblems, newlyViolated, roundTrip } from "./forms";

const PICK = "canvas.pick";

/** The split app with a shape, after the inputs `drive` gives it. */
function split(drive: (made: ReturnType<typeof makeSplitApp>) => void) {
  const made = makeSplitApp();
  made.doc.add("rect", "a");
  drive(made);
  return made.app as App<unknown>;
}

/** The state with `owners` on the instance records, and `top` as the state's own owner. */
const owned = (state: TraceState, owners: Record<string, string>, top?: string): TraceState => ({
  ...state,
  owner    : top,
  instances: state.instances!.map((r) => ({ ...r, owner: owners[r.id] })),
});

/** A Delete pressed in B, as the honest host records it, with the owners given before it. */
function deleteInB(owners: Record<string, string>, takenBy?: string, top?: string) {
  const app = split(({ app }) => {
    app.useInstance("B");
    app.pressKey("Delete");
  });
  const key = app.trace.at(-1)!;
  expect(key.instance).toBe("B");
  const event: TraceEvent = {
    ...key,
    ...(takenBy === undefined ? {} : { takenBy, command: undefined, ran: false }),
    before: owned(key.before, owners, top),
    after : owned(key.after, owners, top),
  };
  return { app, plain: findings(app, app.trace), found: findings(app, [event]), event };
}

const keys = (found: ReturnType<typeof findings>) =>
  found.filter((f) => f.rule === "conformance.keys").map((f) => `${f.status}: ${f.message}`);

describe("the owner of each instance", () => {
  it("is what the mock host writes, on the record of the instance in use", () => {
    const app = split(({ app, canvas }) => app.pointer(canvas.view, "press", { shape: "s1" }));
    const after = app.trace.at(-1)!.after;
    expect(after.owner).toBeUndefined();
    expect(after.instances!.map((r) => [r.id, r.owner])).toEqual([
      ["A", PICK],
      ["B", undefined],
    ]);
    expect(roundTrip(app.model, app.trace).at(-1)!.after.instances![0].owner).toBe(PICK);
  });

  it("lets B's keymap take a key while a gesture is open in A", () => {
    const { found } = deleteInB({ A: PICK });
    expect(found.filter((f) => f.status === "violated")).toEqual([]);
    expect(keys(found)[0]).toMatch(/^observed/);
  });

  it("gives B's key to B's machine when gestures are open in both", () => {
    expect(keys(deleteInB({ A: PICK, B: PICK }, `machine ${PICK}`).found)[0]).toMatch(/^observed/);
    expect(keys(deleteInB({ A: PICK, B: PICK }).found)[0]).toBe(
      `violated: input 0 (key Delete): the model says machine ${PICK} takes it, and keymap canvas did`
    );
  });

  it("catches a host that leaves A's owner set after A's gesture ended", () => {
    const app = split(({ app, canvas }) => {
      app.pointer(canvas.view, "press", { shape: "s1" });
      app.pointer(canvas.view, "release", {});
      app.pressKey("Delete");
    });
    const trace = app.trace.map((e, i) =>
      i === 2 ? { ...e, before: owned(e.before, { A: PICK }) } : e
    );
    expect(newlyViolated(findings(app, app.trace), findings(app, trace))).toEqual([
      `conformance.keys violated key dispatch: input 2 (key Delete): the model says machine ${PICK} takes it, and keymap canvas did`,
    ]);
  });

  it("is a doubt when the state names an instanced machine on itself over two instances", () => {
    const { found } = deleteInB({}, undefined, PICK);
    expect(found.filter((f) => f.status === "violated")).toEqual([]);
    expect(keys(found).join(" ")).toMatch(
      /names canvas\.pick as the machine holding the input, which belongs to an instanced scope, and lists 2 instances/
    );
  });

  it("is checked in JSON: a machine the model declares", () => {
    const { app, event } = deleteInB({ A: PICK });
    const json = traceToJSON([event], { inline: true });
    const recordOwner = (owner: string) => ({
      ...json,
      events: [
        {
          ...json.events[0],
          before: {
            ...(json.events[0].before as object),
            instances: (
              json.events[0].before as unknown as { instances: Record<string, unknown>[] }
            ).instances.map((r) => (r.id === "A" ? { ...r, owner } : r)),
          },
        },
      ],
    });
    expect(jsonProblems(app.model, recordOwner(PICK))).toEqual([]);
    for (const bad of ["ghost"]) {
      expect(jsonProblems(app.model, recordOwner(bad)), bad).toHaveLength(1);
    }
  });
});
