// Review 9, item 7: one fault is reported once, however often the second declaration recurs
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { appOf, listed, Probe } from "../probe";

describe("review 9 item 7: a tool registered again under a taken id", () => {
  it("is one problem and one finding", () => {
    const A = tool({ id: "r9o.x", name: "A", run: () => {} });
    const B = tool({ id: "r9o.x", name: "B", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>(
        "a",
        [
          keymap("a.k", [
            ["X", B],
            ["Y", B],
          ]),
        ],
        (ux) => {
          ux.toolbar().tool(A);
        }
      )
    );
    const problem =
      'two different commands share the id r9o.x: name is "A" in the first and "B" in the second, and the first is kept';
    expect(app.model.problems).toEqual([problem]);
    const out = check(app.model, rulesFor(app.model, "t", []));
    expect(listed(out, "violated")).toEqual([`well-formed: ${problem}`]);
  });
});
