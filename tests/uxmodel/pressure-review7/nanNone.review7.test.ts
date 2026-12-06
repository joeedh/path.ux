// Review 7, item 6: NaN as a none value or a constant compares equal to itself everywhere
import { describe, expect, it } from "vitest";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { and, eq, evalPred, isEmpty, not, state } from "../../../scripts/uxmodel/predicate";
import { satisfiable } from "../../../scripts/uxmodel/solve";
import { num } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const n = state("r7n.nan", num, { none: Number.NaN });
const plain = state("r7n.plain", num);

describe("review 7 item 6: NaN", () => {
  it("is read back as a none value that the reader shares with code", () => {
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(n, () => 1);
      })
    );
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model)));
    expect(schemaFromJSON(json, { protocols: [], terms: [n] }).terms.get(n.path)).toBe(n);
  });

  it("reads as unset when it is a term's none value", () => {
    expect(evalPred(isEmpty(n), () => Number.NaN)).toBe(true);
    expect(evalPred(eq(n, Number.NaN), () => undefined)).toBe(true);
    expect(satisfiable(and(eq(n, Number.NaN), not(isEmpty(n)))).status).toBe("no");
  });

  it("equals itself as a constant, in the evaluator and the solver", () => {
    expect(evalPred(eq(plain, Number.NaN), () => Number.NaN)).toBe(true);
    expect(satisfiable(eq(plain, Number.NaN)).status).toBe("yes");
  });
});
