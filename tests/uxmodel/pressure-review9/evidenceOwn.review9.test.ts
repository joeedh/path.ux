// Review 9, item 3: a lookup by the very object the evidence is keyed by is the evidence's own,
// even where the model never names that term
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { type Rule } from "../../../scripts/uxmodel/model";
import { fact } from "../../../scripts/uxmodel/predicate";
import { enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const button = fact("r9e.button", enumOf("R9EButton", "left", "right"));
const twin = fact("r9e.button", enumOf("R9EButton", "left", "right"));
const show = (out: readonly Finding[]) =>
  out.filter((f) => f.rule === "c").map((f) => `${f.status}: ${f.message}`);

function leftRule(by: typeof button, reads?: boolean): Rule {
  return {
    kind: "custom",
    id  : "c",
    why : "",
    text: "every press is with the left button",
    ...(reads === true ? { reads: { terms: [by] } } : {}),
    check: (_model, evidence) =>
      (evidence.trace ?? [])
        .filter((e) => e.facts !== undefined)
        .map((e) => ({
          ok     : e.facts?.get(by) === "left",
          subject: e.input,
          message: "pressed with the left button",
          tier   : "trace" as const,
        })),
  };
}

function pressed() {
  const app = appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.surface("v", {
        facts   : () => new Map([[button, "left"]]),
        machines: [[machine("k", "idle", [row("idle", "press", "idle")]), {}]],
      });
    })
  );
  app.pointer("a/surface:v", "press");
  return app;
}

describe("review 9 item 3: a fact no guard reads", () => {
  it.each([false, true])("is the evidence's own, reads declared: %s", (reads) => {
    const app = pressed();
    const out = check(app.model, rulesFor(app.model, "t", [leftRule(button, reads)]), {
      trace: app.trace,
    });
    expect(show(out)).toEqual(["observed: pressed with the left button"]);
  });

  it("is foreign when looked up by a second object at its path", () => {
    const app = pressed();
    const out = check(app.model, rulesFor(app.model, "t", [leftRule(twin)]), { trace: app.trace });
    expect(show(out)).toEqual([
      "unverified: pressed with the left button; the rule looked up r9e.button by a term object that is not the model's own",
    ]);
  });
});
