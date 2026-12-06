// A waiver whose finding the evidence withdraws is used, not stale
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../scripts/uxmodel/check";
import { makeDiagramApp } from "../../scripts/uxmodel/mockapps/diagram";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { type App } from "../../scripts/uxmodel/mockhost/host";
import { type TraceEvent } from "../../scripts/uxmodel/trace";

describe("a waived finding the evidence withdraws", () => {
  it("leaves its waiver used, so no stale-waiver violation appears", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect", "a");
    doc.select(["s1"]);
    app.pressKey("R");
    app.pressKey("Escape");
    const unknown = app as App<unknown>;
    const rules = rulesFor(unknown.model, "desktop", houseRules);
    const last = app.trace.at(-1)!.after;
    // a Delete the model says keymap canvas takes, recorded as taken by nothing
    const dead: TraceEvent = {
      input   : "key Delete",
      scope   : "canvas",
      takenBy : "nothing",
      ran     : false,
      before  : last,
      after   : last,
      notified: [],
    };
    const plain = check(unknown.model, rules, { trace: app.trace });
    const found = check(unknown.model, rules, { trace: [...app.trace, dead] });
    const subject = (fs: typeof found) =>
      fs
        .filter(
          (f) => f.rule === "house.every-command-is-visible" && f.subject === "diagram.place_shape"
        )
        .map((f) => f.status);
    expect(subject(plain)).toEqual(["waived"]);
    expect(found.some((f) => f.rule === "conformance.keys" && f.status === "violated")).toBe(true);
    // the waived finding is withdrawn, and its waiver is not reported stale
    expect(subject(found)).toEqual(["unverified"]);
  });
});
