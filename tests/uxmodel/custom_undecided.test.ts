import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../scripts/uxmodel/check";
import { Model, type Rule } from "../../scripts/uxmodel/model";

// a custom rule that cannot tell from its evidence says so, and the finding is unverified

function rule(ok: boolean, undecided?: boolean): Rule {
  return {
    kind : "custom",
    id   : "told",
    why  : "The rule reads the trace.",
    text : "the trace tells",
    reads: { terms: [] },
    check: () => [
      {
        ok,
        ...(undecided === undefined ? {} : { undecided }),
        subject: "s",
        message: "m",
        tier: "trace",
      },
    ],
  };
}

const statusOf = (r: Rule) => {
  const model = new Model();
  return check(model, rulesFor(model, "test", [r]), { trace: [] }).map((f) => f.status);
};

describe("a custom result's undecided flag", () => {
  it("makes a passing result unverified", () => {
    expect(statusOf(rule(true, true))).toEqual(["unverified"]);
  });

  it("makes a failing result unverified too", () => {
    expect(statusOf(rule(false, true))).toEqual(["unverified"]);
  });

  it("leaves a result without it decided", () => {
    expect([statusOf(rule(true)), statusOf(rule(false, false))]).toEqual([
      ["observed"],
      ["violated"],
    ]);
  });
});
