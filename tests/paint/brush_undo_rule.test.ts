import { describe, expect, test } from "vitest";

import { Model } from "../../scripts/uxmodel/model";
import { state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { bool, num, str } from "../../scripts/uxmodel/types";
import { brushSettingsUndoAlike } from "../../playwright/paint/uxmodel_rules_custom";
import { panelMayJoinSteps } from "../../playwright/paint/uxmodel_rules_touch_custom";

// paint.brush-settings-undo-alike (U27, F19): a change of the brush's settings leaves an undo
// step exactly when "Undo brush changes" was on, judged by state

const cur = state("toolstack.cur", num);
const dropped = state("toolstack.dropped", num);
const on = state("settings.brushUndo", bool);
const active = state("tools.activeBrush", num);
const radius = state("tools.brush.radius", num);
const fields = ["name", "type", "spacing", "strength", "colorText", "falloffText"].map((f) =>
  state(`tools.brush.${f}`, str)
);
const model = new Model();
for (const term of [cur, dropped, on, active, radius, ...fields]) {
  model.addTerm(term);
}
const rule = brushSettingsUndoAlike(model);

const RADIUS = "edit paint_properties/prop:tools.brushes[n].radius";
const MOVE = "pointer move paint_canvas/surface:view";

type Values = { cur?: number; on?: boolean; active?: number; radius?: number; dropped?: number };

/** One recorded input, from the values before it to those after. */
function input(name: string, from: Values, to: Values, extra: Partial<TraceEvent> = {}) {
  const at = (v: Values) => {
    const values = new Map<Term, unknown>([
      [on, v.on ?? false],
      [active, v.active ?? 1],
      [radius, v.radius ?? 12],
      [dropped, v.dropped ?? 0],
    ]);
    if (v.cur !== undefined) {
      values.set(cur, v.cur);
    }
    return { values, enabled: new Map<string, boolean>() };
  };
  const event: TraceEvent = {
    input   : name,
    takenBy : "control x",
    ran     : false,
    notified: [],
    before  : at(from),
    after   : at(to),
    ...extra,
  };
  return event;
}

const results = (trace: TraceEvent[]) =>
  rule.check(model, { trace }).map((r) => [r.ok, r.undecided === true, r.message]);

describe("paint.brush-settings-undo-alike", () => {
  test("a change is a step exactly when the switch was on", () => {
    expect(
      results([
        input(RADIUS, { cur: 0 }, { cur: 0, radius: 20 }),
        input(MOVE, { cur: 0, radius: 20 }, { cur: 0, on: true, radius: 20 }),
        input(RADIUS, { cur: 0, on: true, radius: 20 }, { cur: 1, on: true, radius: 30 }),
      ])
    ).toEqual([
      [true, false, "radius changed with Undo brush changes off, and no undo step was left"],
      [true, false, "radius changed with Undo brush changes on, and 1 undo step was left"],
    ]);
  });

  test("a step with the switch off, and none with it on, are violated", () => {
    expect(
      results([
        input(RADIUS, { cur: 0 }, { cur: 1, radius: 20 }),
        input(MOVE, { cur: 1, radius: 20 }, { cur: 1, on: true, radius: 20 }),
        input(RADIUS, { cur: 1, on: true, radius: 20 }, { cur: 1, on: true, radius: 30 }),
      ]).map(([ok]) => ok)
    ).toEqual([false, false]);
  });

  test("an edit goes on through its control's next inputs and tools started outside any", () => {
    expect(
      results([
        input(RADIUS, { cur: 0, on: true }, { cur: 0, on: true }, { settled: false }),
        input("other tool curve1d.transform_bspline", { cur: 0, on: true }, { cur: 1, on: true }),
        input(RADIUS, { cur: 1, on: true }, { cur: 1, on: true, radius: 20 }),
      ])
    ).toEqual([
      [true, false, "radius changed with Undo brush changes on, and 1 undo step was left"],
    ]);
  });

  test("an undo or another command is not judged", () => {
    expect(
      results([
        input("other tool an undo or redo", { cur: 1 }, { cur: 0, radius: 20 }),
        input("key ctrl+Z", { cur: 1, radius: 20 }, { cur: 0 }, { command: "app.undo()" }),
        input("click x", { cur: 0 }, { cur: 1, radius: 20 }, { command: "brush.add()" }),
      ])
    ).toEqual([]);
  });

  test("brush.step_radius is judged as an edit is", () => {
    expect(
      results([
        input("key ]", { cur: 0 }, { cur: 1, radius: 20 }, { command: "brush.step_radius(dir=1)" }),
      ]).map(([ok]) => ok)
    ).toEqual([false]);
  });

  test("a change that has not settled, or with no toolstack.cur, is undecided and named", () => {
    expect(
      results([
        input(RADIUS, { cur: 0 }, { cur: 0, radius: 20 }, { settled: false }),
        input("key A", { cur: 0, radius: 20 }, { radius: 20 }),
        input(RADIUS, { radius: 20 }, { radius: 30 }),
      ])
    ).toEqual([
      [true, true, "radius changed at an input that had not settled"],
      [true, true, "radius changed, and the trace holds no toolstack.cur to compare"],
    ]);
  });

  test("a change in the gap between two inputs is undecided, and names the gap and the field", () => {
    expect(
      results([
        input(MOVE, { cur: 0 }, { cur: 0 }),
        input("key A", { cur: 0, radius: 20 }, { cur: 0, radius: 20 }),
      ])
    ).toEqual([[true, true, "radius changed in the gap before this input, outside any input"]]);
    expect(
      rule.check(model, {
        trace: [input(MOVE, {}, {}), input("key A", { radius: 20 }, { radius: 20 })],
      })[0].subject
    ).toBe("before input 1 (key A)");
  });

  test("a run that ends in a tool started outside any input is undecided, with the reason", () => {
    const tool = "other tool curve1d.transform_bspline";
    expect(
      results([
        input(RADIUS, { cur: 0, on: true }, { cur: 0, on: true }),
        input(tool, { cur: 0, on: true }, { cur: 0, on: true, radius: 20 }),
      ])
    ).toEqual([
      [
        true,
        true,
        `radius changed in a run that ends in ${tool}, which can leave its step after the state was read`,
      ],
    ]);
  });

  test("a change as another brush is chosen is undecided, with the reason", () => {
    expect(results([input("click list", { cur: 0 }, { cur: 0, radius: 30, active: 2 })])).toEqual([
      [true, true, "radius changed as another brush was chosen, so the change may be the choice's"],
    ]);
  });

  test("a step that the memory limit balanced by dropping an old one is still a step", () => {
    expect(
      results([input(RADIUS, { cur: 9, on: true }, { cur: 9, on: true, radius: 20, dropped: 1 })])
    ).toEqual([
      [true, false, "radius changed with Undo brush changes on, and 1 undo step was left"],
    ]);
  });
});

describe("the same rule on touch, where a slider's panel has a text box outside the model", () => {
  const BOX = "unknown the screen kept the key from the keymaps for a text input";
  const SEEN = "unknown paint_properties.on_keydown saw the key and did not prevent it";
  const was = { cur: 1, on: true, radius: 12 };
  const typed = { ...was, radius: 40 };
  const touch = (...trace: TraceEvent[]) =>
    panelMayJoinSteps(rule)
      .check(model, { trace })
      .map((r) => [r.ok, r.undecided === true]);

  test("a key into that box may have joined a step, and so may the Return after it", () => {
    expect(touch(input("key Key4", was, typed, { takenBy: BOX }))).toEqual([[true, true]]);
    expect(
      touch(
        input("key Key4", was, was, { takenBy: BOX }),
        input("other keyup Key4", was, was, { takenBy: "unknown a key's release" }),
        input("key Return", was, typed, { takenBy: SEEN })
      )
    ).toEqual([[true, true]]);
  });

  test("any other key has to leave its step", () => {
    expect(touch(input("key ]", was, typed, { takenBy: SEEN }))).toEqual([[false, false]]);
    expect(
      touch(
        input("key V", was, was, { takenBy: SEEN }),
        input("key Return", was, typed, { takenBy: SEEN })
      )
    ).toEqual([[false, false]]);
  });
});
