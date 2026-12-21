import { describe, expect, test } from "vitest";

import { type MeasuredControl } from "../../paint/uxmodel/touch_measure";
import {
  canvasPickSlop,
  chromeFollowsOwner,
  helpEverywhere,
  namesNotClipped,
  pressRestoresOnCancel,
  reachedAtCentre,
  selectAllSamePlace,
  targetSpacing,
  type TouchSide,
} from "../../playwright/paint/uxmodel_rules_touch_custom";
import { Selection } from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { Model, scope, type Rule, type Via } from "../../scripts/uxmodel/model";

// each rule that only touch asks, on controls and models written by hand

type CustomRule = Extract<Rule, { kind: "custom" }>;

/** A control the page measured, which takes a press unless told otherwise. */
function control(
  id: string,
  box: MeasuredControl["box"],
  more: Partial<MeasuredControl> = {}
): MeasuredControl {
  return {
    id,
    box,
    seen       : box,
    inside     : [],
    scrolledOut: false,
    reached    : true,
    help       : [],
    cut        : [],
    ...more,
  };
}

const side = (given: Partial<TouchSide>): TouchSide => ({
  controls: [],
  shapes  : [],
  chrome  : {},
  closings: [],
  ...given,
});

/** The rule's results that do not hold, as `subject: message`. */
function faults(rule: CustomRule, model = new Model()): string[] {
  return rule
    .check(model, {})
    .filter((result) => !result.ok)
    .map((result) => `${result.subject}: ${result.message}`);
}

describe("touch.target-spacing", () => {
  const spacing = (...controls: MeasuredControl[]) => faults(targetSpacing(side({ controls }), 44));

  test("large controls may touch", () => {
    expect(spacing(control("a", [0, 0, 44, 44]), control("b", [44, 0, 44, 44]))).toEqual([]);
  });

  test("a small control needs a circle to itself", () => {
    // the centre of a is 10 px from its own edge and from b
    expect(spacing(control("a", [0, 0, 20, 44]), control("b", [20, 0, 44, 44]))).toEqual([
      "a: is under 44 px, and b is 10 px from its centre",
    ]);
    expect(spacing(control("a", [0, 0, 20, 44]), control("b", [33, 0, 44, 44]))).toEqual([]);
  });

  test("two small controls need their circles apart", () => {
    // b's box is 23 px from a's centre, and their centres are 33 px apart
    expect(spacing(control("a", [0, 0, 20, 20]), control("b", [33, 0, 20, 20]))).toEqual([
      "a: is under 44 px, and so is b, whose centre is 33 px away",
      "b: is under 44 px, and so is a, whose centre is 33 px away",
    ]);
    expect(spacing(control("a", [0, 0, 20, 20]), control("b", [44, 0, 20, 20]))).toEqual([]);
  });

  test("controls overlap only where one holds the other", () => {
    const row = control("row", [0, 0, 300, 44]);
    expect(spacing(row, control("eye", [0, 0, 44, 44], { inside: ["row"] }))).toEqual([]);
    expect(spacing(row, control("eye", [0, 0, 44, 44]))).toEqual([
      "row: overlaps eye by 44 px",
      "eye: overlaps row by 44 px",
    ]);
  });

  test("only the part a scroller lets through can overlap", () => {
    const bar = control("bar", [0, 40, 100, 44]);
    const under = control("row", [0, 0, 100, 44], { seen: [0, 0, 100, 40] });
    expect(spacing(bar, under)).toEqual([]);
  });

  test("a popup may lie over what is outside it", () => {
    const model = new Model();
    model.addScope(scope("canvas", "Canvas"));
    model.addScope(scope("picker", "Picker", "popup", "canvas"));
    const controls = [control("canvas/x", [0, 0, 90, 90]), control("picker/y", [0, 0, 44, 44])];
    expect(faults(targetSpacing(side({ controls }), 44), model)).toEqual([]);
  });

  test("a part scrolled into view is asked too", () => {
    const crowded = [control("a", [0, 0, 20, 44]), control("b", [20, 0, 44, 44])];
    expect(faults(targetSpacing(side({ scrolled: [crowded] }), 44))).toEqual([
      "a: is under 44 px, and b is 10 px from its centre",
    ]);
  });

  test("a control that takes no press crowds nothing", () => {
    const hidden = control("b", [0, 0, 44, 44], { reached: false });
    expect(spacing(control("a", [0, 0, 44, 44]), hidden)).toEqual([]);
  });
});

describe("touch.reached-at-centre", () => {
  const model = new Model();
  model.addScope(scope("bar", "Bar", "header"));
  model.addScope(scope("sheet", "Sheet", "popup", "bar"));
  const reached = (more: Partial<MeasuredControl>, id = "bar/x") =>
    faults(reachedAtCentre(side({ controls: [control(id, [0, 0, 44, 44], more)] })), model);

  test("a control covered by another bar is a fault", () => {
    expect(reached({})).toEqual([]);
    expect(reached({ reached: false, under: "bar" })).toEqual([
      "bar/x: a press at its centre lands in bar",
    ]);
  });

  test("a popup may cover the controls outside it, and not its own", () => {
    expect(reached({ reached: false, under: "sheet" })).toEqual([]);
    expect(reached({ reached: false, under: "sheet" }, "sheet/y")).toEqual([
      "sheet/y: a press at its centre lands in sheet",
    ]);
  });

  test("a control scrolled out of view is not asked for", () => {
    expect(reached({ reached: false, scrolledOut: true })).toEqual([]);
  });
});

test("touch.names-not-clipped reports the text and the room it lacks", () => {
  const controls = [
    control("a", [0, 0, 44, 44]),
    control("b", [0, 0, 44, 44], { cut: [{ text: "Radius", needs: 40, has: 18 }] }),
  ];
  expect(faults(namesNotClipped(side({ controls })))).toEqual([
    'b: "Radius" needs 40 px and has 18 px',
  ]);
});

test("touch.help-everywhere asks at the centre and on the text", () => {
  const controls = [
    control("a", [0, 0, 44, 44], {
      help: [
        { at: "centre", text: "Undo" },
        { at: "text", text: "Undo" },
      ],
    }),
    control("b", [0, 0, 44, 44], {
      help: [
        { at: "centre", text: "Undo" },
        { at: "text", text: "" },
      ],
    }),
    control("c", [0, 0, 44, 44], { reached: false }),
  ];
  expect(faults(helpEverywhere(side({ controls })))).toEqual([
    "b: the help picker finds nothing at its text",
  ]);
});

test("touch.chrome-follows-owner compares a state with the one before the sheet opened", () => {
  const chrome = {
    canvas: { before: { borders: 4 }, open: { borders: 5 }, after: { borders: 5 } },
    sheet : { open: { borders: 1 } },
  } as unknown as TouchSide["chrome"];
  const rule = (after: string) =>
    chromeFollowsOwner(side({ chrome, closings: [["before", after]] }));
  expect(faults(rule("after"))).toEqual([
    'canvas: after: drew borders:4 in "before" and draws borders:5',
  ]);
  expect(faults(rule("before"))).toEqual([]);
});

test("touch.canvas-pick-slop asks a finger's width of every shape", () => {
  const shapes = [
    { shape: 1, run: 12 },
    { shape: 2, run: 43.75 },
  ];
  expect(faults(canvasPickSlop(side({ shapes }), 44))).toEqual([
    "shape 1: takes a press across 12 px, and 44 px are asked",
  ]);
});

/** Two editors that claim a selection, with Select All and Select None in `places`. */
function selecting(places: readonly string[], via: Via = "menu"): Model {
  const model = new Model();
  model.addScope(scope("bar", "Bar", "header"));
  for (const id of ["canvas", "layers"]) {
    model.addScope(scope(id, id, "editor"));
    model.addScope(scope(`${id}.more`, "More", "popup", id));
    model.implement({
      protocol: Selection,
      scope   : id,
      args    : {},
      state   : {},
      actions : { selectAll: `${id}.all`, selectNone: `${id}.none` },
    });
    for (const command of [`${id}.all`, `${id}.none`]) {
      for (const place of places) {
        model.addRoute({ command, via, scope: place.replace("*", id) });
      }
    }
  }
  return model;
}

describe("touch.select-all-same-place", () => {
  test("one bar serves both editors", () => {
    expect(faults(selectAllSamePlace, selecting(["bar", "*.more"]))).toEqual([]);
  });

  test("a popup of each editor's own is no shared place, nor is a hotkey", () => {
    const want = ["selectAll", "selectNone"].map(
      (action) => `Selection.${action}: no one place serves canvas and layers`
    );
    expect(faults(selectAllSamePlace, selecting(["*.more"]))).toEqual(want);
    expect(faults(selectAllSamePlace, selecting(["bar"], "hotkey"))).toEqual(want);
  });
});

describe("touch.press-restores-on-cancel", () => {
  const drag = (cancel: ReturnType<typeof row>[]) => {
    const model = new Model();
    model.addMachine(
      machine("drag", "idle", [
        row("idle", "press", "armed"),
        row("armed", "move", "moving"),
        row("armed", "release", "idle"),
        row("moving", "release", "idle"),
        ...cancel,
      ])
    );
    return faults(pressRestoresOnCancel, model);
  };

  test("every state a press leads to restores on cancel", () => {
    expect(
      drag([
        row("armed", "cancel", "idle", { restores: true }),
        row("moving", "cancel", "idle", { restores: true }),
      ])
    ).toEqual([]);
  });

  test("a state with no way back, or one that keeps the change, is a fault", () => {
    expect(drag([row("armed", "cancel", "idle")])).toEqual([
      "drag: armed: has a cancel row that does not restore",
      "drag: moving: has no row on cancel",
    ]);
  });
});
