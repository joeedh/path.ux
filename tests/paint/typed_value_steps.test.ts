import { describe, expect, test } from "vitest";

import { Model } from "../../scripts/uxmodel/model";
import { state } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { num } from "../../scripts/uxmodel/types";
import { typedValueSteps } from "../../playwright/paint/uxmodel_rules_custom";

// paint.typed-value-steps (U25) on traces copied from sessions recorded on the app by
// typed_value_steps.spec.ts: their inputs, takers, focus and steps, with the field names kept

const cur = state("toolstack.cur", num);
const model = new Model();
model.addTerm(cur);
const rule = typedValueSteps(model);

const X1 = "paint_properties/prop:doc.shapes[n].x1";
const Y1 = "paint_properties/prop:doc.shapes[n].y1";
const CANVAS = "paint_canvas/surface:view";
const RELEASE = "unknown a key's release is no input of the model, and nothing says what heard it";
const OUTSIDE = "unknown the tool started outside the dispatch of any input, by widget";

/** One recorded input: its spelling, taker, the head's move, and the focus before and after. */
function input(
  name: string,
  takenBy: string,
  steps: [number, number],
  focus: [string | undefined, string | undefined],
  command?: string
): TraceEvent {
  const at = (value: number, field: string | undefined) => ({
    values : new Map([[cur, value]]),
    enabled: new Map<string, boolean>(),
    ...(field === undefined ? {} : { focus: field }),
  });
  return {
    input: name,
    takenBy,
    ran: command !== undefined,
    ...(command === undefined ? {} : { command }),
    notified: [],
    before  : at(steps[0], focus[0]),
    after   : at(steps[1], focus[1]),
  };
}

/** The opening of every recorded session: a click into x1, then select-all and "33". */
function typed33(field = X1, head = 1): TraceEvent[] {
  const into: [string | undefined, string | undefined] = [field, field];
  return [
    input(`edit ${field}`, `control ${field}`, [head, head], [undefined, field]),
    input("key ctrl+Control", `field ${field}`, [head, head], into),
    input("key ctrl+A", `field ${field}`, [head, head], into),
    input("other keyup ctrl+A", RELEASE, [head, head], into),
    input("other keyup Control", RELEASE, [head, head], into),
    input("key Key3", `field ${field}`, [head, head], into),
    input("other keyup Key3", RELEASE, [head, head], into),
    input("key Key3", `field ${field}`, [head, head], into),
    input("other keyup Key3", RELEASE, [head, head], into),
  ];
}

/** A click on the canvas in shape mode, which selects and takes the focus from `field`. */
function canvasClick(field: string, head: number): TraceEvent[] {
  return [
    input(`pointer move ${CANVAS}`, "unknown no machine", [head, head], [field, field]),
    input(`pointer down ${CANVAS}`, "machine canvas.shape", [head, head], [field, field]),
    input(
      `pointer up ${CANVAS}`,
      "machine canvas.shape",
      [head, head],
      [field, undefined],
      "shape.select"
    ),
  ];
}

const results = (trace: TraceEvent[]) =>
  rule.check(model, { trace }).map((r) => [r.subject, r.ok, r.undecided, r.message]);

const ok = (field: string, first: number, steps: number) => [
  `${field} from input ${first}`,
  true,
  false,
  `typing one value left ${steps} undo steps`,
];

describe("paint.typed-value-steps", () => {
  test("(b) a drag on y1 with the focus kept on x1 is y1's step, not the typing's", () => {
    expect(
      results([
        ...typed33(),
        input(`edit ${Y1}`, `control ${Y1}`, [1, 2], [X1, X1]),
        input("key Return", "unknown paint_properties.on_keydown", [2, 3], [X1, undefined]),
      ])
    ).toEqual([ok(X1, 1, 1)]);
  });

  test("(d) a click into y1 carries x1's commit, placed by the focus it took", () => {
    expect(
      results([
        ...typed33(),
        input(`edit ${Y1}`, `control ${Y1}`, [1, 2], [X1, Y1]),
        input("key Key4", `field ${Y1}`, [2, 2], [Y1, Y1]),
        input("key Return", "unknown paint_properties.on_keydown", [2, 3], [Y1, undefined]),
      ])
    ).toEqual([ok(X1, 1, 1), ok(Y1, 10, 1)]);
  });

  test("(f) the blur's commit comes after the click, and its path places it", () => {
    expect(
      results([
        ...typed33(),
        ...canvasClick(X1, 1),
        input(
          "other tool app.prop_set",
          `${OUTSIDE} doc.shapes[3].x1`,
          [1, 2],
          [undefined, undefined]
        ),
      ])
    ).toEqual([ok(X1, 1, 1)]);
  });

  test("(j) two steps at a blur by a click on the canvas are reported", () => {
    expect(
      results([
        ...typed33(),
        ...canvasClick(X1, 1),
        input(
          "other tool app.prop_set",
          `${OUTSIDE} doc.shapes[3].x1`,
          [1, 3],
          [undefined, undefined]
        ),
      ])
    ).toEqual([[`${X1} from input 1`, false, false, "typing one value left 2 undo steps"]]);
  });

  test("(j) two steps at a blur by a click into y1 are reported", () => {
    expect(results([...typed33(), input(`edit ${Y1}`, `control ${Y1}`, [1, 3], [X1, Y1])])).toEqual(
      [[`${X1} from input 1`, false, false, "typing one value left 2 undo steps"]]
    );
  });

  test("(h) a step for each key, across a mouse move, is reported", () => {
    const into: [string, string] = [X1, X1];
    expect(
      results([
        ...typed33().slice(0, 5),
        input("key Key3", `field ${X1}`, [1, 2], into),
        input(`pointer move ${CANVAS}`, "unknown no machine", [2, 2], into),
        input("key Key4", `field ${X1}`, [2, 2], into),
        input("key Return", "unknown paint_canvas.on_keydown", [2, 3], [X1, undefined]),
      ])
    ).toEqual([[`${X1} from input 1`, false, false, "typing one value left 2 undo steps"]]);
  });

  test("a step under a key release with the focus in the field is the typing's", () => {
    const trace = typed33();
    trace[6] = input("other keyup Key3", RELEASE, [1, 2], [X1, X1]);
    trace[7] = input("key Key3", `field ${X1}`, [2, 3], [X1, X1]);
    trace[8] = input("other keyup Key3", RELEASE, [3, 3], [X1, X1]);
    expect(results(trace)).toEqual([
      [`${X1} from input 1`, false, false, "typing one value left 2 undo steps"],
    ]);
  });

  test("(c) and (g): each value ended by a key is a run of its own", () => {
    expect(
      results([
        ...typed33(),
        input("key Return", "unknown paint_properties.on_keydown", [1, 2], [X1, undefined]),
        ...typed33(X1, 2),
        input("key Tab", `field ${X1}`, [2, 3], [X1, undefined]),
      ])
    ).toEqual([ok(X1, 1, 1), ok(X1, 11, 1)]);
  });

  test("a blur's step a command may share is unverified, and names the input", () => {
    const click = canvasClick(X1, 1);
    click[2] = input(
      `pointer up ${CANVAS}`,
      "machine canvas.shape",
      [1, 2],
      [X1, undefined],
      "shape.select"
    );
    expect(results([...typed33(), ...click])).toEqual([
      [
        `${X1} from input 1`,
        true,
        true,
        `typing one value left 0 undo steps the trace places, and input 11 (pointer up ${CANVAS}) left one it does not place`,
      ],
    ]);
  });
  test("undo and redo by key after a blur's commit are the commands' steps", () => {
    const none: [undefined, undefined] = [undefined, undefined];
    expect(
      results([
        ...typed33(),
        ...canvasClick(X1, 1),
        input("other tool app.prop_set", `${OUTSIDE} doc.shapes[3].x1`, [1, 2], none),
        input("key ctrl+Z", "keymap screen.keymap", [2, 1], none, "app.undo()"),
        input("key ctrl+shift+Shift", "unknown paint_canvas.on_keydown", [1, 1], none),
        input("key ctrl+shift+Z", "keymap screen.keymap", [1, 2], none, "app.redo()"),
      ])
    ).toEqual([ok(X1, 1, 1)]);
  });

  test("a command by key straight after the commit is the command's step", () => {
    const none: [undefined, undefined] = [undefined, undefined];
    expect(
      results([
        ...typed33(),
        ...canvasClick(X1, 1),
        input("other tool app.prop_set", `${OUTSIDE} doc.shapes[3].x1`, [1, 2], none),
        input("key ctrl+shift+Shift", "unknown paint_canvas.on_keydown", [2, 2], none),
        input("key ctrl+shift+N", "keymap screen.keymap", [2, 3], none, "layer.add(type='RASTER')"),
      ])
    ).toEqual([ok(X1, 1, 1)]);
  });

  test("a step no input names, after the next key, is no longer the blur's to wait for", () => {
    const none: [undefined, undefined] = [undefined, undefined];
    expect(
      results([
        ...typed33(),
        ...canvasClick(X1, 1),
        input("other tool app.prop_set", `${OUTSIDE} doc.shapes[3].x1`, [1, 2], none),
        input("key ctrl+shift+Shift", "unknown paint_canvas.on_keydown", [2, 2], none),
        input("other tool an undo or redo", "unknown the tool started outside", [2, 3], none),
      ])
    ).toEqual([ok(X1, 1, 1)]);
  });
});
