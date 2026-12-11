import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../scripts/uxmodel/check";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { state } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { num } from "../../scripts/uxmodel/types";
import { appOf, Probe } from "./probe";

// J89, a known fault of the checker. A value typed into a field is committed when the field
// loses the focus, and the press that takes the focus is another control's input. The commit's
// undo step is charged to that control, which does not write the undo stack. The app is honest.
// `paint.typed-value-steps` gives the step to the field that held the focus; declared-change does not

const active = state("t.active", num);
const radius = state("t.radius", num);
const cur = state("toolstack.cur", num);

const FIELD = "ed/prop:t.radius";
const LIST = "ed/list:t.items";

function make() {
  const ctx = { active: 1, radius: 12, cur: -1 };
  const Noop = tool({ id: "t.noop", name: "Noop", run: () => {} });
  const app = appOf(
    ctx,
    new Probe<typeof ctx>("ed", [keymap("ed", [["G", Noop]])], (ux) => {
      ux.state(active, () => ctx.active)
        .state(radius, () => ctx.radius)
        .state(cur, () => ctx.cur);
      ux.toolbar().tool(Noop);
    })
  );
  const model = app.model;
  model.addNode({ scope: "ed", key: "prop:t.radius", roles: [] });
  model.addNode({ scope: "ed", key: "list:t.items", roles: [], writes: [active] });
  app.click("ed/cmd:t.noop");
  return { model, base: app.trace[0] };
}

describe("KNOWN FAULT (J89): a blur's commit is charged to the press that took the focus", () => {
  it("reports violated on a list click whose input also holds the field's committed step", () => {
    const { model, base } = make();
    const at = (focus: string | undefined, values: [typeof cur, number][]) => ({
      ...base.after,
      values: new Map([...base.after.values, ...values]),
      ...(focus === undefined ? {} : { focus }),
    });
    // typing in the radius field, which writes nothing until it loses the focus
    const typed: TraceEvent = {
      ...base,
      input  : "key Digit7",
      takenBy: `field ${FIELD}`,
      command: undefined,
      ran    : false,
      before : at(FIELD, []),
      after  : at(FIELD, []),
    };
    // the click on the list takes the focus, and the field's commit pushes its step
    const click: TraceEvent = {
      ...base,
      input  : `edit ${LIST}`,
      takenBy: `control ${LIST}`,
      command: undefined,
      ran    : false,
      before : at(FIELD, []),
      after: at(undefined, [
        [radius, 77],
        [cur, 0],
        [active, 2],
      ]),
    };
    const lines = check(model, rulesFor(model, "test", []), { trace: [base, typed, click] })
      .filter((f) => f.rule === "conformance.declared-change" && f.status === "violated")
      .map((f) => f.message);
    // a fix flips this: the radius and the step are the field's, and the click wrote the active item
    expect(lines).toEqual([
      `input 2 (edit ${LIST}): t.radius, toolstack.cur changed, and the control writes only t.active`,
    ]);
  });
});
