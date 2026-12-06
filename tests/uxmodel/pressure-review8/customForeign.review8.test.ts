// Review 8, item 5: a custom rule's lookups are watched on every model, read from JSON or not
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { type Rule } from "../../../scripts/uxmodel/model";
import { state, type Term } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const flag = state("r8c.flag", bool);
const twin = state("r8c.flag", bool);
const show = (out: readonly Finding[]) =>
  out.filter((f) => f.rule === "c").map((f) => `${f.status}: ${f.message}`);

function flagRule(by: Term): Rule {
  return {
    kind : "custom",
    id   : "c",
    why  : "",
    text : "the flag is set",
    check: (_model, evidence) => [
      {
        ok     : evidence.snapshot?.values.get(by) === true,
        subject: by.path,
        message: "the flag is set",
        tier   : "snapshot",
      },
    ],
  };
}

const app = appOf(
  null,
  new Probe<null>("a", [], (ux) => {
    ux.state(flag, () => true);
  })
);

describe("review 8 item 5: a lookup by a term the in-memory model does not own", () => {
  it("leaves the rule unverified", () => {
    const out = check(app.model, rulesFor(app.model, "t", [flagRule(twin)]), {
      snapshot: app.snapshot(),
    });
    expect(show(out)).toEqual([
      "unverified: the flag is set; the rule looked up r8c.flag by a term object that is not the model's own",
    ]);
  });

  it("keeps the result of a rule that looks up only the model's own terms", () => {
    const out = check(app.model, rulesFor(app.model, "t", [flagRule(flag)]), {
      snapshot: app.snapshot(),
    });
    expect(show(out)).toEqual(["observed: the flag is set"]);
  });
});
