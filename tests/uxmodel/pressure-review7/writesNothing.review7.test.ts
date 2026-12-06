// Review 7, item 8: a bound control that writes no term says so in words
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaText } from "../../../scripts/uxmodel/emit";
import { state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

describe("review 7 item 8: writes: []", () => {
  it("is printed and reported as writing nothing", () => {
    const flag = state("r7w.flag", bool);
    const doc = { flag: false };
    let id = "";
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(flag, () => doc.flag);
        id = ux.bound("f", [], (v) => {
          doc.flag = v as boolean;
        });
      })
    );
    app.edit(id, true);
    expect(schemaText(app.model)).toContain(
      `node ${id} roles bound-control writes nothing size 24`
    );
    const out = check(app.model, rulesFor(app.model, "t", []), { trace: app.trace });
    expect(
      out.filter((f) => f.rule === "conformance.declared-change").map((f) => f.message)
    ).toEqual([`input 0 (edit ${id}): r7w.flag changed, and the control writes nothing`]);
  });
});
