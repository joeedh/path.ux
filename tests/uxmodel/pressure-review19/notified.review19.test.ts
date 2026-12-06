// Review 19 probes: what the mock host itself records for a watched instance term
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";

describe("review19: the reference host's own notification of an instance term", () => {
  it("an honest zoom, recorded by the mock host, is observed", () => {
    const { app, doc } = makeSplitApp();
    // the zoom tool tells the watchers of the term it wrote, through the host's only notify
    const view = doc.view.bind(doc);
    doc.view = () => {
      app.notify(V.zoom);
      return view();
    };
    const binding = app.model.bindings.get(V.zoom)!;
    app.model.bindings.set(V.zoom, { ...binding, watched: true });
    app.pressKey("=");
    const event = app.trace.at(-1)!;
    const found = check(app.model, rulesFor(app.model, "desktop", houseRules), {
      trace: app.trace,
    }).filter((f) => f.rule === "conformance.watched");
    expect(event.notified).toEqual(["view.zoom@A"]);
    expect(found.map((f) => f.status)).toEqual(["observed"]);
  });
});
