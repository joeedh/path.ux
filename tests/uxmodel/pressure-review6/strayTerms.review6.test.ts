// Review 6, finding 2: two term objects at one path are flagged wherever each of them appears,
// whichever of them the model happens to list first
import { describe, expect, it } from "vitest";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, fact, type Term } from "../../../scripts/uxmodel/predicate";
import { enumOf } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "../probe";

const Target = enumOf("R6Target", "empty", "item");

function appWith(rowTerm: Term, ruleTerm: Term) {
  const Press = machine("r6.press", "idle", [
    row("idle", "press", "idle", { when: eq(rowTerm, "item") }),
  ]);
  return appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.surface<object>("view", { facts: () => new Map(), machines: [[Press, {}]] });
      ux.guarantee({
        kind  : "press-covered",
        id    : "covered",
        why   : "A press on an item is taken.",
        within: eq(ruleTerm, "item"),
      });
    })
  );
}

describe("review 6: a guarantee naming another term at a machine fact's path", () => {
  it("withdraws the result rather than reporting a gap", () => {
    const target1 = fact("probe.target", Target);
    const target2 = fact("probe.target", Target);
    const findings = run(appWith(target1, target2), [] as Rule[]);
    expect(statusOf(findings, "covered")).toEqual(["unverified"]);
    expect(listed(findings, "violated")).toEqual([
      "well-formed: two different terms share the path probe.target",
    ]);
  });

  it("proves the same guarantee when both name one term", () => {
    const target = fact("probe.target", Target);
    expect(statusOf(run(appWith(target, target), []), "covered")).toEqual(["proved"]);
  });
});
