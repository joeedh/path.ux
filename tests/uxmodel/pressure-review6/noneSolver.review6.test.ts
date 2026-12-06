// Review 6, finding 1: the solver and the evaluator read a term's value for none alike, on every
// type such a value can sit on
import { describe, expect, it } from "vitest";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, not, state } from "../../../scripts/uxmodel/predicate";
import { satisfiable } from "../../../scripts/uxmodel/solve";
import { kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, run } from "../probe";
import { searchNone } from "./searchNone";

const sel = state("doc.sel", setOf(ref(kind("R6Shape"))), { none: -1 });

describe("review 6: a set term with a value for none", () => {
  it("can be unset, as the host shows", () => {
    expect(satisfiable(eq(sel, -1)).status).toBe("yes");
    const doc = { sel: -1 as number | Set<number>, ran: [] as string[] };
    const First = tool({
      id  : "r6.first",
      name: "First",
      run : (d: typeof doc) => d.ran.push("first"),
    });
    const Second = tool({
      id  : "r6.second",
      name: "Second",
      run : (d: typeof doc) => d.ran.push("second"),
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>(
        "canvas",
        [keymap("withSel", [["X", First]], not(eq(sel, -1))), keymap("plain", [["X", Second]])],
        (ux) => {
          ux.state(sel, () => doc.sel);
        }
      )
    );
    const rules: Rule[] = [{ kind: "no-dead-bindings", id: "dead", why: "Keys are usable." }];
    expect(listed(run(app, rules), "violated")).toEqual([]);
    app.pressKey("X");
    expect(doc.ran).toEqual(["second"]);
  });

  it("agrees with the evaluator over a search of none terms of every type", () => {
    // the solver before this fix gave 46 wrong answers here, every one on a set term
    const report = searchNone(3000, 99);
    expect(report.wrong).toEqual([]);
    expect(report.generated - report.skipped).toBe(2736);
    expect(report.impliesUnknown).toBe(10);
    expect(report.satUnknown).toBe(0);
    expect(report.decidedByType).toEqual({
      bool       : 853,
      number     : 509,
      string     : 838,
      enumInside : 524,
      enumOutside: 504,
      variant    : 1210,
      ref        : 586,
      optional   : 539,
      set        : 1013,
      orderedSet : 1027,
    });
  }, 600_000);
});
