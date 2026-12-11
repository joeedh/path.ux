// A control on a read-only property only shows it, so the adapter declares that it writes nothing
import { describe, expect, test } from "vitest";

import { buildModel } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { check } from "../../scripts/uxmodel/check";
import { type Rule } from "../../scripts/uxmodel/model";
import { type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../scripts/uxmodel/trace";
import { appRead, goodDeclarations } from "./fixture";

const KEEPS: Rule = {
  kind : "trace",
  id   : "keeps",
  why  : "An input changes only what it declares.",
  at   : {},
  keeps: { all: true, exceptWrites: true },
};

describe("a change at a control that only shows a read-only term", () => {
  test("is violated under keeps with exceptWrites and under conformance.declared-change", () => {
    const { model, terms } = buildModel(appRead(), goodDeclarations(), new DeclarationCheck());
    const height = terms.get("doc.height")!;
    const state = (changed: number): TraceState => ({
      values: new Map<Term, unknown>([...terms.values()].map((term) => [term, 1])).set(
        height,
        changed
      ),
      enabled: new Map(),
    });
    const event: TraceEvent = {
      input   : "edit properties/prop:doc.width",
      takenBy : "control properties/prop:doc.width",
      ran     : true,
      notified: [],
      before  : state(1),
      after   : state(2),
    };
    const findings = check(model, { name: "test", rules: [KEEPS] }, { trace: [event] })
      .filter((f) => f.rule === "keeps" || f.rule === "conformance.declared-change")
      .map((f) => `${f.status}: ${f.rule}: ${f.message}`);
    expect(findings).toEqual([
      "violated: keeps: doc.height changed",
      "violated: conformance.declared-change: input 0 (edit properties/prop:doc.width): doc.height changed, and the control writes nothing",
    ]);
  });
});
