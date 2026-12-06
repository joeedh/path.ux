// Review 7, item 1: null, undefined and a term's none value are one "unset", for the evaluator,
// the canonical form, the type check and the solver alike
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, evalPred, isEmpty, state, validateTerm } from "../../../scripts/uxmodel/predicate";
import { implies } from "../../../scripts/uxmodel/solve";
import { canonical } from "../../../scripts/uxmodel/trace";
import { kind, optional, ref } from "../../../scripts/uxmodel/types";
import { appOf, Probe, statusOf } from "../probe";

const L = kind("R7L");
const active = state("r7.active", optional(ref(L)), { none: -1 });

describe("review 7 item 1: an optional term with a none value that the host holds as null", () => {
  it("reads null as the none value everywhere", () => {
    expect(validateTerm(active, null)).toBeUndefined();
    expect(evalPred(isEmpty(active), () => null)).toBe(true);
    expect(evalPred(eq(active, -1), () => null)).toBe(true);
    expect(canonical(active, null)).toBe(canonical(active, -1));
    expect(implies(isEmpty(active), eq(active, -1)).status).toBe("holds");
  });

  it("agrees with the host: a proof that the command is enabled, and an enabled command", () => {
    const doc = { active: null as string | number | null };
    const Clear = tool({ id: "r7.clear", name: "Clear", requires: eq(active, -1), run: () => {} });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(active, () => doc.active);
        ux.toolbar().tool(Clear);
      })
    );
    const rules: Rule[] = [
      {
        kind   : "enabled",
        id     : "clear-when-empty",
        why    : "x",
        command: "r7.clear",
        when   : isEmpty(active),
        expect : true,
      },
    ];
    expect(statusOf(check(app.model, rulesFor(app.model, "t", rules)), "clear-when-empty")).toEqual(
      ["proved"]
    );
    expect(app.snapshot().commands.get("r7.clear")?.enabled).toBe(true);
    const observed = check(app.model, rulesFor(app.model, "t", rules), {
      snapshot: app.snapshot(),
    });
    expect(statusOf(observed, "clear-when-empty")).toEqual(["proved"]);
  });
});
